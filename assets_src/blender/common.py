"""Shared Blender (bpy) helpers for the Cinderlight Run original assets.
Coordinates: every asset is authored in GAME space  (x = right, y = up, z = forward, metres, origin on the ground).
`P(x,y,z)` converts to Blender space (Z-up, forward = -Y) so that the glTF exporter (+Y up, -Z forward) writes the same numbers back out.
Run with:  /tmp/bpyenv/bin/python assets_src/blender/build_all.py   (PyPI `bpy` 5.x, headless)
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

OUT = os.path.join(os.path.dirname(__file__), '..', 'glb_raw')

_mats = {}

def P(x, y, z):
    return Vector((x, -z, y))

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    for c in list(bpy.data.collections): bpy.data.collections.remove(c)

def mat(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, emit=None, alpha=1.0, clearcoat=0.0):
    key = name
    if key in _mats and _mats[key].name in bpy.data.materials: return _mats[key]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (color[0], color[1], color[2], 1)
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if clearcoat and 'Coat Weight' in b.inputs: b.inputs['Coat Weight'].default_value = clearcoat
    if emit is not None:
        b.inputs['Emission Color'].default_value = (emit[0], emit[1], emit[2], 1); b.inputs['Emission Strength'].default_value = emit[3] if len(emit) > 3 else 1.0
    if alpha < 1.0:
        b.inputs['Alpha'].default_value = alpha
    _mats[key] = m; return m

def new_obj(name, verts, faces, material=None, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    if material: ob.data.materials.append(material)
    if smooth:
        for p in me.polygons: p.use_smooth = True
    return ob

def select_only(ob):
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob

def box(name, sx, sy, sz, cx, cy, cz, material=None, bevel=0.0, segs=None):
    """Axis-aligned box in game space, size (sx,sy,sz) centred at (cx,cy,cz)."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = P(cx + v.co.x * sx, cy + v.co.z * sy, cz + v.co.y * sz) if False else P(cx + v.co.x * sx, cy + v.co.z * sy, cz - v.co.y * sz)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    if material: ob.data.materials.append(material)
    if bevel > 0: add_bevel(ob, bevel, segs if segs else (2 if bevel >= 0.03 else 1))
    return ob

def cyl(name, r0, r1, h, cx, cy, cz, axis='y', seg=16, material=None, bevel=0.0, cap=True):
    """Cylinder/cone along game axis 'x'|'y'|'z' (centred), radii r0 (at -axis) and r1 (at +axis)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r0, radius2=r1, depth=h)
    # bmesh cone axis = +Z (Blender); map Blender-Z -> game axis
    for v in bm.verts:
        a, b, c = v.co.x, v.co.y, v.co.z   # a,b radial, c along
        if axis == 'y': g = (a, c, -b)
        elif axis == 'x': g = (c, a, b)
        else: g = (a, b, c)
        v.co = P(cx + g[0], cy + g[1], cz + g[2])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    if material: ob.data.materials.append(material)
    for p in me.polygons: p.use_smooth = True
    if bevel > 0: add_bevel(ob, bevel, 2)
    return ob

def add_bevel(ob, width, segs=2, angle=40):
    m = ob.modifiers.new('Bevel', 'BEVEL'); m.width = width; m.segments = segs; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(angle); m.harden_normals = True
    return m

def finalize(ob, bevel=None, subsurf=0, weighted=True, shade_angle=50):
    """Apply modifiers, weld, triangulate-friendly shading, weighted normals."""
    select_only(ob)
    if subsurf:
        s = ob.modifiers.new('Sub', 'SUBSURF'); s.levels = subsurf; s.render_levels = subsurf
    for m in list(ob.modifiers):
        try: bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e: print('modifier fail', ob.name, m.name, e)
    me = ob.data
    for p in me.polygons: p.use_smooth = True
    if weighted:
        w = ob.modifiers.new('WN', 'WEIGHTED_NORMAL'); w.keep_sharp = True; w.mode = 'FACE_AREA'; w.weight = 50
        try: bpy.ops.object.modifier_apply(modifier=w.name)
        except Exception as e: print('wn fail', e)
    return ob

def merge(objs, name):
    """Join objects (same material slot set is handled by Blender) into one mesh."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); ob = bpy.context.view_layer.objects.active; ob.name = name; ob.data.name = name; return ob

def uv_box(ob, scale=1.0):
    """Cube-projection UVs (good enough for tiling PBR detail); real unwraps are used where texture bakes matter."""
    select_only(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=1.0 / max(scale, 1e-4)); bpy.ops.object.mode_set(mode='OBJECT')

def uv_smart(ob):
    select_only(ob); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02); bpy.ops.object.mode_set(mode='OBJECT')

def bake_vertex_ao(objs, samples=14, dist=1.2, strength=0.85, name='AO'):
    """Vertex ambient occlusion by ray casting against all `objs` (cheap, deterministic) -> colour attribute `AO` (grey, 1 = open)."""
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new(); tris = []
    allv = []; allf = []; off = 0
    for ob in objs:
        me = ob.data; mw = ob.matrix_world
        for v in me.vertices: allv.append(mw @ v.co)
        for p in me.polygons:
            idx = list(p.vertices)
            for i in range(1, len(idx) - 1): allf.append((off + idx[0], off + idx[i], off + idx[i + 1]))
        off += len(me.vertices)
    tree = BVHTree.FromPolygons(allv, allf)
    import random; rnd = random.Random(7)
    dirs = []
    for i in range(samples):   # cosine-ish hemisphere set (fixed)
        u = (i + 0.5) / samples; ph = i * 2.399963; r = math.sqrt(u); dirs.append((r * math.cos(ph), r * math.sin(ph), math.sqrt(1 - u)))
    for ob in objs:
        me = ob.data; mw = ob.matrix_world; mn = mw.to_3x3()
        attr = me.color_attributes.get(name) or me.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
        nrm = [Vector((0, 0, 0)) for _ in me.vertices]
        me.calc_loop_triangles()
        for v in me.vertices: nrm[v.index] = (mn @ v.normal).normalized()
        for v in me.vertices:
            n = nrm[v.index]; wp = mw @ v.co + n * 0.004
            t = n.cross(Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))).normalized(); b = n.cross(t)
            occ = 0
            for d in dirs:
                dv = (t * d[0] + b * d[1] + n * d[2]).normalized()
                hit = tree.ray_cast(wp, dv, dist)
                if hit[0] is not None: occ += 1 - hit[3] / dist if hit[3] is not None else 1
            ao = 1.0 - strength * (occ / samples)
            attr.data[v.index].color = (ao, ao, ao, 1.0)
        me.color_attributes.active_color = attr
    return True

def export_glb(path, objs=None, extra_empties=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in (objs or bpy.context.scene.objects): o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=False, export_yup=True, export_texcoords=True, export_normals=True,
              export_materials='EXPORT', export_cameras=False, export_lights=False, export_animations=False, export_extras=False, export_vertex_color='ACTIVE', export_attributes=True)
    try: bpy.ops.export_scene.gltf(**kw)
    except TypeError:
        kw.pop('export_vertex_color', None); kw.pop('export_attributes', None); kw['export_active_vertex_color_when_no_material'] = True
        try: bpy.ops.export_scene.gltf(**kw)
        except TypeError: kw.pop('export_active_vertex_color_when_no_material', None); bpy.ops.export_scene.gltf(**kw)
    return os.path.getsize(path)

def stats(ob):
    me = ob.data; return len(me.vertices), len(me.polygons)
