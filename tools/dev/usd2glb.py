"""Extract named subtrees from a USDZ (Sketchfab) into merged-by-material GLBs.
Usage: usd2glb.py <file.usdz> <outdir> <ChildName>=<outname> [...]
Bakes world transforms, triangulates, embeds diffuse textures (resized <=512)."""
import sys, zipfile, io, json, struct, pathlib
from pxr import Usd, UsdGeom, UsdShade, Gf
from PIL import Image

src, outdir = sys.argv[1], pathlib.Path(sys.argv[2]); outdir.mkdir(parents=True, exist_ok=True)
wanted = dict(a.split('=') for a in sys.argv[3:])
zf = zipfile.ZipFile(src)
tex_cache = {}
def tex_bytes(name):
    if name in tex_cache: return tex_cache[name]
    cand = [n for n in zf.namelist() if n.endswith('/'+name) or n == name]
    if not cand: tex_cache[name] = None; return None
    im = Image.open(io.BytesIO(zf.read(cand[0]))).convert('RGB')
    im.thumbnail((512, 512))
    buf = io.BytesIO(); im.save(buf, 'JPEG', quality=82)
    tex_cache[name] = buf.getvalue(); return tex_cache[name]

st = Usd.Stage.Open(src)
target = None
for prim in st.Traverse():
    if prim.GetName() in ('RootNode', 'GLTF_SceneRootNode'): target = prim; break

def material_info(prim):
    """(texture_name|None, (r,g,b)) from bound UsdPreviewSurface."""
    binding = UsdShade.MaterialBindingAPI(prim).ComputeBoundMaterial()[0]
    if not binding: return (None, (0.8, 0.8, 0.8))
    for p in Usd.PrimRange(binding.GetPrim()):
        if p.IsA(UsdShade.Shader):
            sh = UsdShade.Shader(p)
            if sh.GetShaderId() == 'UsdPreviewSurface':
                inp = sh.GetInput('diffuseColor')
                if inp:
                    try:
                        srcs = inp.GetConnectedSources()
                        if srcs and srcs[0]:
                            tex_prim = srcs[0][0].source.GetPrim()
                            f = UsdShade.Shader(tex_prim).GetInput('file')
                            if f and f.Get(): return (pathlib.Path(str(f.Get().path)).name, (1, 1, 1))
                    except Exception:
                        pass
                    v = inp.Get()
                    if v: return (None, (float(v[0]), float(v[1]), float(v[2])))
    return (None, (0.8, 0.8, 0.8))

for child in target.GetChildren():
    if child.GetName() not in wanted: continue
    outname = wanted[child.GetName()]
    # group geometry by material key
    groups = {}  # key -> dict(pos=[],nor=[],uv=[],idx=[])
    bb = UsdGeom.BBoxCache(Usd.TimeCode.Default(), ['default', 'render']).ComputeWorldBound(child)
    r = bb.ComputeAlignedRange(); mn = r.GetMin()
    origin = (float(mn[0] + r.GetMax()[0]) / 2, float(mn[1]), float(mn[2] + r.GetMax()[2]) / 2)
    for prim in Usd.PrimRange(child):
        if not prim.IsA(UsdGeom.Mesh): continue
        mesh = UsdGeom.Mesh(prim)
        pts = mesh.GetPointsAttr().Get() or []
        counts = mesh.GetFaceVertexCountsAttr().Get() or []
        idxs = mesh.GetFaceVertexIndicesAttr().Get() or []
        if not pts or not counts: continue
        xf = UsdGeom.XformCache().GetLocalToWorldTransform(prim)
        # normal matrix (upper 3x3, renormalised per-vertex; uniform-ish scales in these assets)
        nmat = xf.ExtractRotationMatrix()
        normals = mesh.GetNormalsAttr().Get()
        ninterp = mesh.GetNormalsInterpolation()
        stpv = UsdGeom.PrimvarsAPI(prim).GetPrimvar('st')
        uvs = stpv.Get() if stpv else None
        uvinterp = stpv.GetInterpolation() if stpv else None
        key = material_info(prim)
        g = groups.setdefault(key, dict(pos=[], nor=[], uv=[], idx=[]))
        base = len(g['pos']) // 3
        # expand per face-vertex (handles faceVarying uv/normals uniformly)
        fv = 0; out_i = base
        for c in counts:
            face = []
            for k in range(c):
                vi = idxs[fv]
                p = xf.Transform(Gf.Vec3d(*pts[vi]))
                g['pos'] += [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]]
                if normals:
                    ni = fv if ninterp == 'faceVarying' else vi
                    n = nmat * Gf.Vec3d(*normals[ni]); ln = n.GetLength() or 1
                    g['nor'] += [n[0] / ln, n[1] / ln, n[2] / ln]
                else:
                    g['nor'] += [0, 1, 0]
                if uvs:
                    ui = fv if uvinterp == 'faceVarying' else vi
                    g['uv'] += [float(uvs[ui][0]), 1.0 - float(uvs[ui][1])]
                else:
                    g['uv'] += [0, 0]
                face.append(out_i); out_i += 1; fv += 1
            for k in range(1, c - 1):
                g['idx'] += [face[0], face[k], face[k + 1]]
    # build GLB
    bin_parts = []; views = []; accessors = []; _off=[0]
    def add_view(data, target_):
        pad = (4 - _off[0] % 4) % 4
        if pad: bin_parts.append(b'\0' * pad); _off[0] += pad
        views.append(dict(buffer=0, byteOffset=_off[0], byteLength=len(data), target=target_))
        bin_parts.append(data); _off[0] += len(data)
        return len(views) - 1
    def add_acc(view, ctype, count, typ, mn_=None, mx_=None):
        a = dict(bufferView=view, componentType=ctype, count=count, type=typ)
        if mn_ is not None: a['min'] = mn_; a['max'] = mx_
        accessors.append(a); return len(accessors) - 1
    images = []; textures = []; materials = []; prims = []
    for (texname, color), g in groups.items():
        pos = g['pos']; n = len(pos) // 3
        if n == 0: continue
        pv = add_view(struct.pack(f'<{len(pos)}f', *pos), 34962)
        mn_ = [min(pos[i::3]) for i in range(3)]; mx_ = [max(pos[i::3]) for i in range(3)]
        pa = add_acc(pv, 5126, n, 'VEC3', mn_, mx_)
        nv = add_view(struct.pack(f"<{len(g['nor'])}f", *g['nor']), 34962)
        na = add_acc(nv, 5126, n, 'VEC3')
        uv = add_view(struct.pack(f"<{len(g['uv'])}f", *g['uv']), 34962)
        ua = add_acc(uv, 5126, n, 'VEC2')
        iv = add_view(struct.pack(f"<{len(g['idx'])}I", *g['idx']), 34963)
        ia = add_acc(iv, 5125, len(g['idx']), 'SCALAR')
        mat = dict(name=texname or 'plain', pbrMetallicRoughness=dict(baseColorFactor=[color[0], color[1], color[2], 1], metallicFactor=0.0, roughnessFactor=0.85), doubleSided=True)
        tb = tex_bytes(texname) if texname else None
        if tb:
            tv = add_view(tb, None); views[tv].pop('target', None)
            images.append(dict(bufferView=tv, mimeType='image/jpeg', name=texname))
            textures.append(dict(source=len(images) - 1))
            mat['pbrMetallicRoughness']['baseColorTexture'] = dict(index=len(textures) - 1)
        materials.append(mat)
        prims.append(dict(attributes=dict(POSITION=pa, NORMAL=na, TEXCOORD_0=ua), indices=ia, material=len(materials) - 1))
    gltf = dict(asset=dict(version='2.0', generator='usd2glb (Cinderlight tools)'),
                scene=0, scenes=[dict(nodes=[0])], nodes=[dict(mesh=0, name=outname)],
                meshes=[dict(name=outname, primitives=prims)], materials=materials,
                textures=textures, images=images, accessors=accessors, bufferViews=views,
                buffers=[dict(byteLength=_off[0])])
    js = json.dumps(gltf).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
    binb = b''.join(bin_parts); binb += b'\0' * ((4 - len(binb) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(binb)
    out = outdir / f'{outname}.glb'
    with open(out, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(binb), 0x004E4942)); f.write(binb)
    tris = sum(len(g['idx']) // 3 for g in groups.values())
    print(outname, 'tris', tris, 'prims', len(prims), 'bytes', total)
