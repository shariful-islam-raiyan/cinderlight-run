"""Original Cinderlight Run cars authored with Blender Python (bpy).
Hero sports car, family sedan and police cruiser share one parametric lofting pipeline:
  lofted superellipse body shell + greenhouse, boolean wheel arches, bevels, weighted normals, vertex AO, LOD0/LOD1.
Node contract (read by src/render/modelRegistry.ts + buildCar): see ASSETS.md.
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix, Quaternion
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from common import box as _box

def box(name, sx, sy, sz, cx, cy, cz, material=None, bevel=0.0, segs=None, rot=None):
    ob = _box(name, sx, sy, sz, cx, cy, cz, material, bevel=bevel, segs=segs)
    if rot and any(rot):
        pivot = P(cx, cy, cz)
        R = Matrix.Rotation(math.radians(rot[0]), 4, 'X') @ Matrix.Rotation(math.radians(-rot[2]), 4, 'Y') @ Matrix.Rotation(math.radians(rot[1]), 4, 'Z')
        ob.data.transform(Matrix.Translation(-pivot)); ob.data.transform(R); ob.data.transform(Matrix.Translation(pivot))
    return ob

SPEC = {
    'sports': dict(len=4.6, wid=2.0, bodyH=0.55, cabLen=1.8, cabH=0.5, cabZ=-0.2, axle=1.45, lift=0.22),
    'sedan':  dict(len=4.5, wid=1.85, bodyH=0.7, cabLen=2.3, cabH=0.62, cabZ=-0.2, axle=1.45, lift=0.3),
    'police': dict(len=4.6, wid=1.9, bodyH=0.72, cabLen=2.3, cabH=0.62, cabZ=-0.2, axle=1.45, lift=0.3),
    'coupe':  dict(len=4.3, wid=1.85, bodyH=0.62, cabLen=1.9, cabH=0.56, cabZ=-0.3, axle=1.35, lift=0.28),
    'van':    dict(len=5.0, wid=2.0, bodyH=1.0, cabLen=3.4, cabH=0.95, cabZ=-0.5, axle=1.6, lift=0.4, boxy=True, ws=1.1),
    'truck':  dict(len=7.0, wid=2.3, bodyH=0.9, cabLen=1.8, cabH=1.0, cabZ=2.2, axle=2.5, lift=0.5, boxy=True, axles=(2.5, -2.0, -3.1), ws=1.2),
    'armored': dict(len=6.2, wid=2.5, bodyH=1.3, cabLen=3.2, cabH=0.9, cabZ=-0.2, axle=2.2, lift=0.55, boxy=True, ws=1.2),
}
def wr_of(s): return WHEEL_R * s.get('ws', 1.0)   # wheel radius in metres (tyre GLB is 0.38 and the game scales it by `ws`)
def axles_of(s): return s.get('axles', (s['axle'], -s['axle']))
def seat_z_of(s): return s['cabZ'] + s['cabLen'] / 2 - 0.82 - 0.5 if s['cabLen'] > 2.6 else s['cabZ'] - 0.1   # mirrors seatZOf() in models.ts
WHEEL_R = 0.38

# ------------------------------------------------------------------ small math helpers
def interp(poly, z):
    if z <= poly[0][0]: return poly[0][1]
    if z >= poly[-1][0]: return poly[-1][1]
    for i in range(len(poly) - 1):
        a, b = poly[i], poly[i + 1]
        if a[0] <= z <= b[0]:
            t = (z - a[0]) / max(1e-6, b[0] - a[0]); return a[1] + (b[1] - a[1]) * t
    return poly[-1][1]

def blur(poly, sigma, lo, hi, n=240):
    """Gaussian-smoothed copy of a (z,y) polyline sampled over [lo,hi]; ends are pinned to the source values."""
    zs = [lo + (hi - lo) * i / n for i in range(n + 1)]; ys = [interp(poly, z) for z in zs]; out = []
    for i, z in enumerate(zs):
        acc = 0; wsum = 0
        for j, z2 in enumerate(zs):
            d = (z2 - z) / sigma
            if abs(d) > 3: continue
            w = math.exp(-0.5 * d * d); acc += ys[j] * w; wsum += w
        out.append((z, acc / wsum))
    return out

def sup(c, p): return math.copysign(abs(c) ** (2.0 / p), c)

def ring(W, yb, yt, n, pu=3.0, pl=6.0, taper=0.0, skew=0.0):
    pts = []; ym = (yb + yt) / 2; H = (yt - yb) / 2
    for i in range(n):
        th = 2 * math.pi * i / n; c = math.cos(th); s = math.sin(th)
        x = W * sup(c, pu if s >= 0 else pl); y = ym + H * sup(s, pu if s >= 0 else pl)
        if taper: x *= 1 - taper * ((y - yb) / max(1e-4, yt - yb))
        pts.append((x, y))
    return pts

def loft(name, stations, rings_xy, material_slots, classify=None, caps=True):
    """stations: list of z; rings_xy[i]: list of (x,y) (n points). Builds a closed quad loft in game space."""
    n = len(rings_xy[0]); bm = bmesh.new(); vs = []
    for z, r in zip(stations, rings_xy): vs.append([bm.verts.new(P(x, y, z)) for (x, y) in r])
    for i in range(len(stations) - 1):
        for j in range(n):
            a, b, c, d = vs[i][j], vs[i][(j + 1) % n], vs[i + 1][(j + 1) % n], vs[i + 1][j]
            try: bm.faces.new((a, b, c, d))
            except ValueError: pass
    if caps:
        try: bm.faces.new(vs[0])
        except ValueError: pass
        try: bm.faces.new(vs[-1])
        except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    for m in material_slots: ob.data.materials.append(m)
    for p in me.polygons: p.use_smooth = True
    if classify:
        mw = ob.matrix_world
        for p in me.polygons:
            c = p.center; gz = -c.y; gy = c.z; gx = c.x; nrm = p.normal
            p.material_index = classify(gx, gy, gz, Vector((nrm.x, nrm.z, -nrm.y)))
    return ob

def key_stations(lo, hi, step, keys, endR=(0.0, 0.0), endN=7):
    st = set()
    z = lo
    while z < hi - 1e-6: st.add(round(z, 4)); z += step
    st.add(round(hi, 4))
    for k in keys:
        if lo < k < hi: st.add(round(k, 4))
    for side, R in ((0, endR[0]), (1, endR[1])):
        if R <= 0: continue
        for t in range(endN + 1):
            d = R * (1 - math.cos(t / endN * math.pi / 2))
            st.add(round(lo + d if side == 0 else hi - d, 4))
    out = sorted(st); res = [out[0]]
    for z in out[1:]:
        if z - res[-1] > 0.012: res.append(z)
    return res

def ellipse_e(d, R):
    if R <= 0 or d >= R: return 1.0
    return max(0.03, math.sqrt(max(0.0, 1 - (1 - d / R) ** 2)))

def front_surface_z(hz, W, R, x):
    r = min(0.995, abs(x) / W); return hz - R * (1 - math.sqrt(1 - r * r))

# ------------------------------------------------------------------ materials
def car_materials():
    M = {}
    M['Paint'] = mat('Paint', (0.9, 0.9, 0.92), 0.28, 0.55, clearcoat=1.0)
    M['Accent'] = mat('Accent', (0.93, 0.95, 0.98), 0.32, 0.45, clearcoat=1.0)
    M['Glass'] = mat('Glass', (0.04, 0.06, 0.09), 0.04, 0.0, alpha=0.7)
    M['Trim'] = mat('Trim', (0.045, 0.047, 0.055), 0.55, 0.15)
    M['Chrome'] = mat('Chrome', (0.85, 0.87, 0.9), 0.12, 1.0)
    M['Interior'] = mat('Interior', (0.085, 0.09, 0.105), 0.85, 0.0)
    M['Seat'] = mat('Seat', (0.16, 0.14, 0.13), 0.62, 0.0)
    M['Rubber'] = mat('Rubber', (0.018, 0.018, 0.02), 0.9, 0.0)
    M['Rim'] = mat('Rim', (0.72, 0.75, 0.8), 0.22, 0.95)
    M['Brake'] = mat('Brake', (0.35, 0.37, 0.4), 0.45, 0.85)
    M['Caliper'] = mat('Caliper', (0.75, 0.05, 0.04), 0.4, 0.2)
    M['WheelWell'] = mat('WheelWell', (0.02, 0.02, 0.022), 0.95, 0.0)
    M['Light_Head'] = mat('Light_Head', (1.0, 0.96, 0.82), 0.1, 0.0, emit=(1.0, 0.96, 0.82, 2.0))
    M['Light_Tail'] = mat('Light_Tail', (0.9, 0.06, 0.04), 0.2, 0.0, emit=(1.0, 0.1, 0.05, 1.5))
    M['Light_Amber'] = mat('Light_Amber', (1.0, 0.55, 0.1), 0.3, 0.0, emit=(1.0, 0.5, 0.05, 0.8))
    M['Light_Bar_R'] = mat('Light_Bar_R', (1.0, 0.05, 0.05), 0.2, 0.0, emit=(1.0, 0.05, 0.05, 3.0))
    M['Light_Bar_B'] = mat('Light_Bar_B', (0.08, 0.25, 1.0), 0.2, 0.0, emit=(0.08, 0.25, 1.0, 3.0))
    return M

# ------------------------------------------------------------------ body
def build_body(kind, M):
    s = SPEC[kind]; L = s['len']; hz = L / 2; W0 = s['wid'] / 2 * 0.985; y0 = s['lift']; yb = y0 + s['bodyH']; yr = yb + s['cabH']
    cz0 = s['cabZ'] - s['cabLen'] / 2; cz1 = s['cabZ'] + s['cabLen'] / 2; az = s['axle']; objs = {}
    sporty = kind == 'sports'; boxy = bool(s.get('boxy'))
    # --- lower shell
    fc = 0.15 if sporty else 0.07   # fender crowns over the wheels (wheel tops sit at 0.76 m, so the sports shell needs raised haunches)
    if sporty: top = [(-hz, yb - 0.10), (-hz + 0.30, yb + 0.08), (-az - 0.35, yb + 0.10), (-az, yb + 0.12 + fc * 0.3), (-az + 0.55, yb + 0.07), (cz1 + 0.15, yb + 0.02), (az - 0.55, yb - 0.02), (az, yb + 0.06 + fc * 0.5), (az + 0.45, yb + 0.0), (hz - 0.5, yb - 0.1), (hz - 0.2, yb - 0.2), (hz, yb - 0.30)]
    else: top = [(-hz, yb - 0.10), (-hz + 0.28, yb + 0.05), (-az, yb + 0.05 + fc * 0.4), (cz0 + 0.1, yb + 0.05), (cz1 + 0.1, yb + 0.02), (az - 0.3, yb + 0.0), (az, yb + fc * 0.4), (hz - 0.5, yb - 0.04), (hz - 0.2, yb - 0.12), (hz, yb - 0.20)]
    if boxy: top = [(-hz, yb - 0.06), (-hz + 0.16, yb + 0.02), (hz - 0.45, yb + 0.02), (hz - 0.16, yb - 0.05), (hz, yb - 0.2)]
    topb = blur(top, 0.12 if not boxy else 0.08, -hz, hz)
    Rn, Rt = (0.42, 0.34) if sporty else ((0.26, 0.2) if boxy else (0.36, 0.30))
    axs = [a for a in axles_of(s)]
    keys = [k for a in axs for k in (a - 0.5, a, a + 0.5)] + [cz0, cz1]
    stations = key_stations(-hz, hz, 0.075 if not boxy else 0.09, [k for k in keys if -hz < k < hz], (Rt, Rn), 7)
    topf = lambda z: interp(topb, z)
    rings = []
    for z in stations:
        d = min(z + hz, hz - z); R = Rt if z < 0 else Rn; e = ellipse_e(d, R)
        bulge = 0.02 * sum(math.exp(-((z - a) / 0.55) ** 2) for a in axles_of(s)) * (1.5 if sporty else (0.4 if boxy else 1.0))
        plan = 1 - (0.075 if sporty else 0.05) * (max(0.0, z) / hz) ** 1.6 - (0.04 if sporty else 0.03) * (max(0.0, -z) / hz) ** 1.6
        waist = 1 - (0.025 if sporty else 0.012) * math.exp(-(z / 0.8) ** 2)
        W = W0 * (1 + bulge) * plan * waist * e
        yt = topf(z); H = yt - y0
        yb_ = y0 + 0.28 * (1 - e) * H * 1.6 if d < R else y0
        if z > hz - 0.6 and sporty: yb_ = max(yb_, y0 + 0.08 * ((z - (hz - 0.6)) / 0.6) ** 1.5)   # front splitter lip lifts toward the nose
        rings.append(ring(W, yb_, yt, 30, 4.2 if sporty else (6.0 if boxy else 3.2), 7.0))
    def cls_shell(x, y, z, n):
        if n.y < -0.45: return 2
        return 0
    shell = loft('Shell', stations, rings, [M['Paint'], M['WheelWell'], M['Trim']], cls_shell)
    # --- wheel arches (boolean)
    WR = wr_of(s); ARCH_R = WR + 0.075
    cut = []
    for sx in (-1, 1):
        for a in axles_of(s):
            cut.append(cyl('cut', ARCH_R, ARCH_R, 0.62, sx * (W0 - 0.15), WR, a, axis='x', seg=40))
    cutter = merge(cut, 'ArchCutter')
    select_only(shell)
    bm_mod = shell.modifiers.new('Arch', 'BOOLEAN'); bm_mod.operation = 'DIFFERENCE'; bm_mod.object = cutter; bm_mod.solver = 'EXACT'
    bpy.ops.object.modifier_apply(modifier=bm_mod.name)
    bpy.data.objects.remove(cutter, do_unlink=True)
    for p in shell.data.polygons:   # faces inside the arch cylinder = wheel well liner
        c = p.center; gx, gy, gz = c.x, c.z, -c.y
        for a in axles_of(s):
            if math.hypot(gy - WR, gz - a) < ARCH_R + 0.006 and abs(gx) < W0 + 0.05 and abs(gx) > W0 - 0.5:
                p.material_index = 1
    objs['shell'] = shell
    # --- greenhouse
    if sporty: cab = [(cz0 - 0.2, yb), (s['cabZ'] - 0.1, yr), (s['cabZ'] + 0.4, yr), (cz1 + 0.5, yb)]
    elif boxy: cab = [(cz0 - 0.02, yb), (cz0 + 0.12, yr), (cz1 - 0.5, yr), (cz1 + 0.1, yb)]
    else: cab = [(cz0 - 0.15, yb), (cz0 + 0.5, yr), (s['cabZ'] + 0.45, yr), (cz1 + 0.3, yb)]
    cabb = blur(cab, 0.085, cab[0][0], cab[-1][0])
    cs = key_stations(cab[0][0], cab[-1][0], 0.06, [cab[1][0], cab[2][0], cab[1][0] - 0.05, cab[2][0] + 0.05], (0, 0), 0)
    cabW = W0 * (0.93 if sporty else 0.9)
    crings = []
    for z in cs:
        yt = interp(cabb, z); yt = max(yt, yb + 0.005)
        t = (z - cab[0][0]) / (cab[-1][0] - cab[0][0]); wf = 0.9 + 0.1 * math.sin(math.pi * min(1, max(0, t))) ** 0.5
        crings.append(ring(cabW * wf, yb - 0.04, yt, 28, 2.6, 8.0, taper=0.22 if sporty else 0.2))
    rz0, rz1 = cab[1][0] - 0.02, cab[2][0] + 0.02
    zB = (s['cabZ'] + 0.45 - 1.05 * 0.0) if False else None
    cab_rm = dict(zip(cs, crings)); cs_sorted = sorted(cs)
    def wmax(z):
        zc = min(cs_sorted, key=lambda q: abs(q - z)); return max(abs(px) for px, py in cab_rm[zc])
    zBp = (0.62 - 1.05) if kind in ('sedan', 'police') else None
    gl_from = {'van': cz1 - 1.35, 'armored': 1e9}.get(kind, -1e9)   # van: only the cab has side glass; armoured: windscreen only (slit windows are details)
    def cls_cab(x, y, z, n):
        if n.y < -0.3: return 1
        if rz0 <= z <= rz1:
            if n.y > 0.42: return 0
            if z < gl_from: return 0
            if zBp is not None and abs(z - zBp) < 0.045: return 0
            return 2
        # windshield / rear glass: only the central arc is glass; corner + side facets are the A / C pillars
        if kind == 'van' and z < gl_from: return 0
        return 2 if abs(x) < 0.7 * wmax(z) else 0
    cabin = loft('Greenhouse', cs, crings, [M['Paint'], M['Interior'], M['Glass']], cls_cab)
    objs['cabin'] = cabin
    objs['meta'] = dict(hz=hz, W0=W0, y0=y0, yb=yb, yr=yr, cz0=cz0, cz1=cz1, az=az, Rn=Rn, cab=cab, cabW=cabW, topf=topf, cabf=lambda z: interp(cabb, z), rz0=rz0, rz1=rz1, stations=stations, cs=cs, rm_shell=dict(zip(stations, rings)), rm_cab=dict(zip(cs, crings)))
    return objs

# ------------------------------------------------------------------ generic helpers for details
def bx(M_, name, mat_, sx, sy, sz, cx, cy, cz, bevel=0.01, rot=(0, 0, 0)):
    ob = box(name, sx, sy, sz, cx, cy, cz, mat_, bevel=bevel, segs=2)
    if any(rot):
        select_only(ob); ob.rotation_mode = 'XYZ'
        # rotate about the object's own centre in GAME axes (x right, y up, z forward): convert to Blender (x, z->y)
        c = ob.location.copy(); pivot = P(cx, cy, cz)
        R = Matrix.Rotation(math.radians(rot[0]), 4, 'X') @ Matrix.Rotation(math.radians(-rot[2]), 4, 'Y') @ Matrix.Rotation(math.radians(rot[1]), 4, 'Z')
        ob.data.transform(Matrix.Translation(-pivot)); ob.data.transform(R); ob.data.transform(Matrix.Translation(pivot))
    return ob

def bar_between(name, mat_, p0, p1, th=0.07, depth=0.05, bevel=0.012):
    a = P(*p0); b = P(*p1); d = b - a; L = d.length; mid = (a + b) / 2
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    q = d.to_track_quat('Z', 'Y'); Mx = Matrix.Translation(mid) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((th, depth, L, 1))
    for v in bm.verts: v.co = Mx @ v.co
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); ob.data.materials.append(mat_)
    add_bevel(ob, bevel, 2); return ob

def patch(name, mat_, zs, ring_at, idx, offset=0.01, thick=0.04, bevel=0.006):
    """Surface strip following ring points `idx` (list of ints) of ring_at(z) for z in zs, pushed out by `offset`, solidified inward by `thick`."""
    bm = bmesh.new(); rows = []
    for z in zs:
        r = ring_at(z); n = len(r); row = []
        for i in idx:
            x0, y0 = r[i % n]; xa, ya = r[(i - 1) % n]; xb, yb_ = r[(i + 1) % n]
            tx, ty = xb - xa, yb_ - ya; l = math.hypot(tx, ty) or 1; nx, ny = ty / l, -tx / l   # outward for +x side when ring runs CCW
            row.append(bm.verts.new(P(x0 + nx * offset, y0 + ny * offset, z)))
        rows.append(row)
    for i in range(len(zs) - 1):
        for j in range(len(idx) - 1):
            try: bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
            except ValueError: pass
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); ob.data.materials.append(mat_)
    for p in me.polygons: p.use_smooth = True
    return ob

def solidify(ob, thick, offset=-1.0):
    select_only(ob); m = ob.modifiers.new('Sol', 'SOLIDIFY'); m.thickness = thick; m.offset = offset; m.use_even_offset = True
    bpy.ops.object.modifier_apply(modifier=m.name)

def lathe(name, mat_, prof, seg=36, axis_x=True, notch=None, cx=0, cy=0, cz=0, smooth=True, close=False):
    """Surface of revolution about the game X axis through (cx,cy,cz). prof = [(lateral_x, radius), ...]. notch(i_seg, j_prof) -> radius delta."""
    bm = bmesh.new(); rows = []
    for j, (lx, r) in enumerate(prof):
        row = []
        for i in range(seg):
            ph = 2 * math.pi * i / seg; rr = r + (notch(i, j) if notch else 0)
            row.append(bm.verts.new(P(cx + lx, cy + rr * math.cos(ph), cz + rr * math.sin(ph))))
        rows.append(row)
    for j in range(len(prof) - 1):
        for i in range(seg):
            try: bm.faces.new((rows[j][i], rows[j][(i + 1) % seg], rows[j + 1][(i + 1) % seg], rows[j + 1][i]))
            except ValueError: pass
    if close:
        for row in (rows[0], rows[-1]):
            try: bm.faces.new(row)
            except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); ob.data.materials.append(mat_)
    for p in me.polygons: p.use_smooth = smooth
    return ob

def set_origin(ob, game_pos):
    """Move the object's origin to game_pos without moving the geometry."""
    o = P(*game_pos); ob.data.transform(Matrix.Translation(-o)); ob.location = o

def empty(name, game_pos, parent=None):
    e = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(e); e.location = P(*game_pos)
    if parent: e.parent = parent
    return e

def apply_mods(ob):
    select_only(ob)
    for m in list(ob.modifiers):
        try: bpy.ops.object.modifier_apply(modifier=m.name)
        except Exception as e: print('modifier fail', ob.name, m.name, e)

def join_by(objs, name):
    objs = [o for o in objs if o is not None]
    for o in objs:
        if o.modifiers: apply_mods(o)
    return merge(objs, name)

# ------------------------------------------------------------------ wheels
def make_wheel(style, M, lod=0):
    """Tyre + rim around the origin, axle along game X, outer face toward +X. Returns (tire, rim)."""
    seg = 30 if lod == 0 else 12
    tp = [(-0.118, 0.228), (-0.146, 0.25), (-0.152, 0.285), (-0.146, 0.33), (-0.125, 0.366), (-0.105, 0.378),
          (-0.09, 0.38), (-0.082, 0.372), (-0.062, 0.372), (-0.054, 0.38), (-0.016, 0.38), (-0.008, 0.372), (0.008, 0.372), (0.016, 0.38),
          (0.054, 0.38), (0.062, 0.372), (0.082, 0.372), (0.09, 0.38), (0.105, 0.378), (0.125, 0.366), (0.146, 0.33), (0.152, 0.285), (0.146, 0.25), (0.118, 0.228)]
    if lod == 1: tp = [(-0.118, 0.228), (-0.15, 0.29), (-0.125, 0.366), (-0.09, 0.38), (0.09, 0.38), (0.125, 0.366), (0.15, 0.29), (0.118, 0.228)]
    def notch(i, j):
        if lod == 1: return 0
        lx, r = tp[j]; return -0.007 if (r >= 0.379 and i % 2 == 1) else 0
    tire = lathe('Tire', M['Rubber'], tp, seg, notch=notch, close=False)
    # inner closure of the tyre so it is watertight enough for AO / shadows
    rp = [(0.118, 0.228), (0.112, 0.222), (0.085, 0.215), (0.02, 0.2), (-0.1, 0.205), (-0.118, 0.228)]
    # rim: barrel + face + spokes (+ brake disc behind)
    parts = []
    barrel = lathe('Barrel', M['Rim'], [(0.128, 0.246), (0.122, 0.228), (0.1, 0.222), (-0.1, 0.222), (-0.12, 0.23)], seg, close=False); parts.append(barrel)
    if style == 'steel':
        face = lathe('Face', M['Rim'], [(0.08, 0.222), (0.095, 0.2), (0.108, 0.1), (0.118, 0.07), (0.12, 0.0)], seg, close=True); parts.append(face)
        for i in range(8):
            a = i / 8 * math.pi * 2
            parts.append(box('Slot', 0.01, 0.07, 0.02, 0.1, 0.15 * math.cos(a), 0.15 * math.sin(a), M['Trim']))
    else:
        nsp = 5 if style == 'alloy5' else 10
        ring_face = lathe('RimDisc', M['Rim'], [(0.1, 0.222), (0.108, 0.214), (0.112, 0.19)], seg, close=False); parts.append(ring_face)
        for i in range(nsp):
            a = i / nsp * math.pi * 2 + 0.31
            if style == 'alloy5':
                th0, th1 = 0.075, 0.05
            else:
                th0, th1 = 0.034, 0.024
            y0_, y1_ = 0.205, 0.058
            p0 = (0.098, y0_ * math.cos(a), y0_ * math.sin(a)); p1 = (0.118, y1_ * math.cos(a), y1_ * math.sin(a))
            bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
            d = P(*p1) - P(*p0); q = d.to_track_quat('Z', 'X'); mid = (P(*p0) + P(*p1)) / 2
            Mx = Matrix.Translation(mid) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((0.026, (th0 + th1) / 2, d.length * 1.02, 1))
            for v in bm.verts: v.co = Mx @ v.co
            me = bpy.data.meshes.new('Spoke'); bm.to_mesh(me); bm.free(); sp = bpy.data.objects.new('Spoke', me); bpy.context.collection.objects.link(sp); sp.data.materials.append(M['Rim'])
            add_bevel(sp, 0.007, 1); parts.append(sp)
        parts.append(cyl('Hub', 0.062, 0.058, 0.03, 0.118, 0, 0, axis='x', seg=24 if lod == 0 else 8, material=M['Rim']))
        if lod == 0:
            for i in range(0):
                a = i / 5 * math.pi * 2
                parts.append(cyl('Lug', 0.011, 0.011, 0.012, 0.128, 0.04 * math.cos(a), 0.04 * math.sin(a), axis='x', seg=6, material=M['Rim']))
    # dark disc + brake rotor behind the spokes
    parts.append(cyl('Rotor', 0.17, 0.17, 0.024, 0.055, 0, 0, axis='x', seg=36 if lod == 0 else 10, material=M['Brake'], bevel=0.003))
    parts.append(cyl('Dish', 0.215, 0.215, 0.01, 0.03, 0, 0, axis='x', seg=36 if lod == 0 else 10, material=M['Brake']))
    rim = join_by(parts, 'Rim')
    return tire, rim

# ------------------------------------------------------------------ full car assembly
def build_car(kind, M):
    s = SPEC[kind]; B = build_body(kind, M); m = B['meta']; L = s['len']; hz = m['hz']; W0 = m['W0']; y0 = m['y0']; yb = m['yb']; yr = m['yr']; az = m['az']
    sporty = kind == 'sports'; police = kind == 'police'; sedan = kind in ('sedan', 'police', 'coupe'); boxy = bool(s.get('boxy')); sz_ = seat_z_of(s)
    cz0, cz1, cabW = m['cz0'], m['cz1'], m['cabW']; cab = m['cab']
    static = [B['shell'], B['cabin']]
    # ---- door geometry ranges
    zH = (0.62 if not sporty else 0.55) if not (boxy or kind == 'coupe') else sz_ + (0.95 if kind == 'coupe' else 1.0); dl = 1.05 if sedan else (1.15 if kind == 'coupe' else 1.25); zR = zH - dl
    if boxy: dl = 1.1 if kind != 'truck' else 1.2; zR = zH - dl
    shell_zs = [z for z in sorted(m['rm_shell']) if zR - 1e-6 <= z <= zH + 1e-6]
    cab_zs = [z for z in sorted(m['rm_cab']) if zR - 1e-6 <= z <= zH + 1e-6]
    n_sh = len(next(iter(m['rm_shell'].values()))); n_cb = len(next(iter(m['rm_cab'].values())))
    lower_idx = list(range(-4, 5)); glass_idx = list(range(-1, 7))
    ring_sh = lambda z: m['rm_shell'][z]; ring_cb = lambda z: m['rm_cab'][z]
    doors = []
    for di, sx in enumerate((1, -1)):   # 0 = +X (driver), 1 = -X
        pieces = []
        def flip(ob):
            if sx < 0:
                ob.data.transform(Matrix.Diagonal((-1, 1, 1, 1))); ob.data.flip_normals() if hasattr(ob.data, 'flip_normals') else None
            return ob
        lp = patch('DoorLower', M['Accent'] if police else M['Paint'], shell_zs, ring_sh, lower_idx, offset=0.012); solidify(lp, 0.04, -1.0); add_bevel(lp, 0.008, 2); pieces.append(lp)
        gp = patch('DoorGlass', M['Glass'], cab_zs, ring_cb, glass_idx, offset=0.012); solidify(gp, 0.012, -1.0); pieces.append(gp)
        # window frame rails (paint) along top + beltline chrome strip
        bel = patch('Belt', M['Chrome'] if not police else M['Trim'], shell_zs, ring_sh, [4, 5], offset=0.016); solidify(bel, 0.01, -1.0); pieces.append(bel)
        # door handle
        hy = y0 + 0.5 * s['bodyH'] + 0.12; hzc = zR + 0.2
        xs = ring_sh(min(shell_zs, key=lambda z: abs(z - hzc)))[2][0]
        pieces.append(box('Handle', 0.03, 0.03, 0.17, xs + 0.012, hy, hzc, M['Chrome'] if not police else M['Trim'], bevel=0.008))
        for o in pieces:
            o.data.transform(Matrix.Diagonal((1, 1, 1, 1)))
        door = join_by(pieces, f'Door_{di}')
        if sx < 0:   # mirror to the -X side
            door.data.transform(Matrix.Diagonal((-1, 1, 1, 1)))
            bm = bmesh.new(); bm.from_mesh(door.data); bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(door.data); bm.free()
        set_origin(door, (sx * (xs + 0.012 + 0.0) if False else sx * (W0 * 0.93), 0.0, zH))
        doors.append(door)
    # ---- static body details (all in game coords)
    det = []
    mir_x = cabW * 0.97 + 0.02; mir_z = cab[-1][0] - 0.38 if not sporty else cab[-1][0] - 0.55; mir_y = yb + (0.13 if not boxy else 0.36)
    for sx in (-1, 1):
        # mirrors
        det.append(box('MirrorArm', 0.12, 0.03, 0.04, sx * (mir_x - 0.05), mir_y - 0.05, mir_z, M['Trim'], bevel=0.008))
        det.append(box('MirrorShell', 0.12, 0.11, 0.2, sx * (mir_x + 0.05), mir_y, mir_z - 0.02, M['Accent'] if police else M['Paint'], bevel=0.035))
        det.append(box('MirrorGlass', 0.012, 0.085, 0.15, sx * (mir_x + 0.05 + (-0.062) * 0), mir_y, mir_z - 0.045 * 0, M['Chrome'], bevel=0.003))
        # headlights (wrap-around lenses) + indicators
        for (hx, hyy, w_, h_, d_, ang, mt) in [((0.30 if sporty else 0.32) * s['wid'], yb - (0.385 if sporty else 0.30), 0.36 if sporty else 0.32, 0.085 if sporty else 0.12, 0.09, 0, M['Light_Head'])]:
            Rn = m['Rn']; zsurf = front_surface_z(hz, W0 * 0.93, Rn, hx)
            r = min(0.99, hx / (W0 * 0.93)); slope = Rn * r / math.sqrt(1 - r * r) / (W0 * 0.93)   # dz/dx magnitude
            yaw = math.degrees(math.atan(slope))
            det.append(box('Headlamp', w_, h_, d_, sx * hx, hyy, zsurf - 0.015, mt, bevel=0.02, rot=(0, sx * yaw, 0)))
            det.append(box('HeadBezel', w_ + 0.05, h_ + 0.04, d_ * 0.7, sx * hx, hyy, zsurf - 0.035, M['Trim'], bevel=0.015, rot=(0, sx * yaw, 0)))
        # tail lamps
        tx = 0.33 * s['wid']; tzs = -hz + 0.03
        det.append(box('TailLamp', 0.42 if not sporty else 0.5, 0.1 if sporty else 0.13, 0.07, sx * tx, yb - 0.17, -hz + 0.01, M['Light_Tail'], bevel=0.02))
        det.append(box('TailBezel', 0.46 if not sporty else 0.54, 0.13 if sporty else 0.16, 0.05, sx * tx, yb - 0.17, -hz + 0.035, M['Trim'], bevel=0.015))
        # exhaust tips
        det.append(cyl('Exhaust', 0.045, 0.045, 0.16, sx * 0.55 * (1 if sporty else 0.7), (y0 + 0.14) if not boxy else y0 + 0.02, -hz + 0.02, axis='z', seg=14, material=M['Chrome'], bevel=0.004))
        # side repeater / rocker trim
        det.append(box('Sill', 0.03, 0.07, 1.9 if sporty else 1.7, sx * (W0 * 0.985), y0 + 0.08, 0.0, M['Trim'], bevel=0.015))
        # brake calipers (visible through the spokes)
        for a in axles_of(s):
            det.append(box('Caliper', 0.05, 0.12, 0.22, sx * (W0 - 0.24), wr_of(s) + 0.13, a + (0.0), M['Caliper'], bevel=0.02))
    # front fascia: intake / grille / splitter
    if sporty:
        det.append(box('Intake', 1.25, 0.1, 0.06, 0, yb - 0.37, hz - 0.03, M['Trim'], bevel=0.02))
        det.append(box('Splitter', 1.2, 0.03, 0.12, 0, y0 + 0.07, hz - 0.03, M['Trim'], bevel=0.012))
        det.append(box('HoodVent', 0.5, 0.012, 0.35, 0, yb - 0.0 + 0.06, hz - 1.05, M['Trim'], bevel=0.005))
        det.append(box('Wing', 1.5, 0.03, 0.3, 0, yb + 0.25, -hz + 0.5, M['Trim'], bevel=0.015))
        for sx in (-1, 1):
            det.append(box('WingPost', 0.04, 0.17, 0.08, sx * 0.5, yb + 0.17, -hz + 0.52, M['Trim'], bevel=0.01))
            det.append(box('WingEnd', 0.02, 0.09, 0.34, sx * 0.75, yb + 0.26, -hz + 0.5, M['Trim'], bevel=0.008))
        det.append(box('Diffuser', 1.5, 0.06, 0.22, 0, y0 + 0.1, -hz + 0.05, M['Trim'], bevel=0.015))
    else:
        det.append(box('Grille', 0.95, 0.15 if not police else 0.17, 0.05, 0, yb - 0.21 if not police else yb - 0.20, hz - 0.015, M['Trim'], bevel=0.015))
        det.append(box('GrilleBar', 0.9, 0.018, 0.06, 0, yb - 0.21, hz - 0.012, M['Chrome'], bevel=0.004))
        det.append(box('LowerIntake', 1.0, 0.1, 0.05, 0, y0 + 0.14, hz - 0.03, M['Trim'], bevel=0.015))
        det.append(box('Bumper', 1.3, 0.1, 0.06, 0, y0 + 0.04, hz - 0.1, M['Trim'], bevel=0.02))
        det.append(box('RearBumperTrim', 1.3, 0.1, 0.06, 0, y0 + 0.06, -hz + 0.02, M['Trim'], bevel=0.02))
    if police:
        for sx in (-1, 1): det.append(box('GrilleLight', 0.12, 0.04, 0.05, sx * 0.3, yb - 0.215, hz + 0.002, M['Light_Bar_B'] if sx > 0 else M['Light_Bar_R'], bevel=0.008))
    # roof / hood / trunk shut-lines (thin dark strips following the surface) are drawn as slim trim slices
    def slice_strip(z, width, rm, ringn, idx, off=0.004, name='Gap'):
        zs = sorted(rm.keys()); zc = min(zs, key=lambda q: abs(q - z)); i = zs.index(zc); zz = zs[max(0, i - 0): min(len(zs), i + 2)]
        if len(zz) < 2: return None
        return patch(name, M['Trim'], zz, lambda q: rm[q], idx, offset=off)
    # hood and trunk gap lines across the top of the shell
    top_idx = list(range(5, 11))
    hz0 = cz1 + (0.3 if sedan else 0.5) + 0.04
    for z in ((hz0 + 0.0, cab[0][0] - 0.12) if not boxy else ()):
        o = slice_strip(z, 0.012, m['rm_shell'], n_sh, list(range(-5, 15)), off=0.003, name='Gap')
        if o is not None: det.append(o)
    # windshield wipers + antenna
    wz = cab[-1][0] - 0.05
    det.append(box('Wiper', 0.55, 0.012, 0.025, 0.22, yb + 0.045, wz + 0.11, M['Trim'], bevel=0.004))
    det.append(box('Wiper', 0.5, 0.012, 0.025, -0.28, yb + 0.045, wz + 0.11, M['Trim'], bevel=0.004))
    if not sporty: det.append(cyl('Antenna', 0.006, 0.004, 0.32, -0.55, yr + 0.15, cab[1][0] + 0.25, axis='y', seg=6, material=M['Trim']))
    if police:
        # light bar + spotlight
        base = box('BarBase', 1.25, 0.05, 0.36, 0, yr + 0.045, 0.0, M['Trim'], bevel=0.012); det.append(base)
        det.append(box('BarCap', 1.2, 0.09, 0.3, 0, yr + 0.11, 0.0, M['Trim'], bevel=0.04))
        det.append(box('Spot', 0.1, 0.07, 0.16, 0.7, yr + 0.08, 0.1, M['Chrome'], bevel=0.02))
        bar_a = box('Bar_A', 0.52, 0.1, 0.26, -0.3, yr + 0.115, 0.0, M['Light_Bar_R'], bevel=0.035); bar_b = box('Bar_B', 0.52, 0.1, 0.26, 0.3, yr + 0.115, 0.0, M['Light_Bar_B'], bevel=0.035)
    # ---- kind-specific bodywork
    wid = s['wid']
    if kind == 'van':
        det.append(box('CargoRibL', 0.02, 0.06, 2.6, -W0 * 0.995, yb - 0.5, cz0 + 1.0, M['Trim'], bevel=0.008)); det.append(box('CargoRibR', 0.02, 0.06, 2.6, W0 * 0.995, yb - 0.5, cz0 + 1.0, M['Trim'], bevel=0.008))
        det.append(box('RearDoorLine', 0.012, yr - y0 - 0.5, 0.02, 0, (yr + y0) / 2 + 0.1, -hz + 0.004, M['Trim']))
        det.append(box('RoofRack', 1.5, 0.05, 2.4, 0, yr + 0.05, cz0 + 1.2, M['Trim'], bevel=0.015))
        for sx in (-1, 1): det.append(box('SlideRail', 0.02, 0.03, 1.4, sx * W0 * 0.998, yb - 0.1, cz0 + 1.0, M['Trim']))
        det.append(box('Sliding', 0.012, 0.5, 0.012, W0 * 0.998, yb - 0.45, cz0 + 0.45, M['Trim']))
    if kind == 'truck':
        cz_back = cz0 - 0.18; cl = cz_back - (-hz + 0.04)
        det.append(box('Cargo', wid * 0.985, 1.6, cl, 0, yb + 0.8, (cz_back + (-hz + 0.04)) / 2, M['Accent'], bevel=0.05))
        for zz in [(-hz + 0.04) + cl * t for t in (0.2, 0.4, 0.6, 0.8)]:
            det.append(box('CargoRib', wid * 0.995, 1.5, 0.05, 0, yb + 0.8, zz, M['Trim'], bevel=0.012))
        det.append(box('CargoRoofRim', wid * 0.99, 0.04, cl + 0.02, 0, yb + 1.62, (cz_back + (-hz + 0.04)) / 2, M['Trim'], bevel=0.012))
        det.append(box('RearDoorSeam', 0.014, 1.5, 0.02, 0, yb + 0.8, -hz + 0.02, M['Trim']))
        for sx in (-1, 1):
            for yy in (yb + 0.4, yb + 1.2): det.append(box('RearHinge', 0.06, 0.12, 0.05, sx * wid * 0.495, yy, -hz + 0.02, M['Chrome'], bevel=0.01))
            det.append(box('RearLatch', 0.04, 0.5, 0.03, sx * 0.1, yb + 0.8, -hz + 0.035, M['Chrome'], bevel=0.008))
            for a in axles_of(s)[1:]: det.append(box('MudFlap', 0.02, 0.36, 0.26, sx * (W0 - 0.05), y0 + 0.02, a - 0.62, M['Trim'], bevel=0.004))
        det.append(box('RearBumperBar', wid * 0.95, 0.16, 0.14, 0, y0 + 0.02, -hz + 0.02, M['Trim'], bevel=0.03))
        det.append(box('FuelTank', 0.4, 0.4, 1.0, W0 * 0.98, y0 + 0.0, cz0 - 0.6, M['Chrome'], bevel=0.04))
        det.append(box('CabVisor', cabW * 1.0, 0.04, 0.3, 0, yr - 0.2, cz1 - 0.1, M['Trim'], bevel=0.015))
        for sx in (-1, 1): det.append(box('Marker', 0.12, 0.05, 0.03, sx * 0.35 * wid, yr + 0.02, cz1 - 0.2, M['Light_Tail'] if False else M['Light_Head'], bevel=0.01))
        det.append(cyl('ExhaustStack', 0.07, 0.07, 1.5, W0 - 0.05, yb + 0.75, cz0 - 0.1, axis='y', seg=14, material=M['Chrome'], bevel=0.004))
    if kind == 'armored':
        for sx in (-1, 1):
            for k_, zz in enumerate((cz0 + 0.6, cz0 + 1.7, cz0 + 2.7)):
                det.append(box('SlitFrame', 0.05, 0.16, 0.5, sx * (W0 * 0.985), yb + 0.58, zz, M['Trim'], bevel=0.01))
                det.append(box('Slit', 0.02, 0.07, 0.4, sx * (W0 * 0.995 + 0.012), yb + 0.58, zz, M['Glass'], bevel=0.004))
            for k_, zz in enumerate((cz0 + 0.25, cz0 + 1.15, cz0 + 2.2, cz0 + 3.0)):
                det.append(box('ArmorPlate', 0.05, 1.0, 0.6, sx * (W0 * 0.998), yb - 0.35, zz, M['Trim'], bevel=0.02))
                for yy in (yb - 0.75, yb - 0.0):
                    for dzz in (-0.22, 0.22): det.append(cyl('Rivet', 0.022, 0.022, 0.03, sx * (W0 * 0.998 + 0.03), yy, zz + dzz, axis='x', seg=8, material=M['Chrome'], bevel=0.0))
            det.append(box('SkirtPlate', 0.06, 0.28, 4.4, sx * (W0 * 0.998), y0 + 0.06, 0.0, M['Trim'], bevel=0.02))
        det.append(box('BullBar', wid * 0.82, 0.2, 0.14, 0, y0 + 0.28, hz + 0.02, M['Trim'], bevel=0.03))
        for sx in (-1, 1): det.append(box('BullPost', 0.1, 0.6, 0.12, sx * wid * 0.37, y0 + 0.5, hz - 0.01, M['Trim'], bevel=0.02))
        det.append(cyl('RoofHatch', 0.42, 0.42, 0.1, 0, yr + 0.04, cz0 + 1.1, axis='y', seg=20, material=M['Trim'], bevel=0.015))
        det.append(box('HatchRing', 0.92, 0.04, 0.92, 0, yr + 0.02, cz0 + 1.1, M['Trim'], bevel=0.02))
        det.append(box('RoofBeacon', 0.3, 0.12, 0.22, 0.9, yr + 0.06, cz1 - 0.6, M['Trim'], bevel=0.03))
        det.append(box('RearArmor', wid * 0.9, 1.3, 0.08, 0, yb - 0.4, -hz + 0.03, M['Trim'], bevel=0.03))
        det.append(box('FrontLowerPlate', wid * 0.9, 0.5, 0.1, 0, y0 + 0.15, hz - 0.03, M['Trim'], bevel=0.03))
    # cabin floor (hides the shell's painted top under the glass) + interior
    floor = box('Floor', cabW * 1.45, 0.012, cab[-1][0] - cab[0][0] - 0.5, 0, yb + 0.035, (cab[-1][0] + cab[0][0]) / 2, M['Interior'], bevel=0.003); det.append(floor)
    seatZ = sz_
    sbh = 0.34 if sporty else 0.44
    for sx in (-1, 1):
        det.append(box('SeatBase', 0.44, 0.13, 0.5, sx * 0.42, yb + 0.12, seatZ, M['Seat'], bevel=0.05))
        det.append(box('SeatBack', 0.44, sbh, 0.12, sx * 0.42, yb + 0.12 + sbh / 2, seatZ - 0.24, M['Seat'], bevel=0.05, rot=(-12, 0, 0)))
        if not sporty: det.append(box('Headrest', 0.2, 0.13, 0.09, sx * 0.42, yb + 0.12 + sbh + 0.03, seatZ - 0.285, M['Seat'], bevel=0.04))
    det.append(box('Console', 0.2, 0.14, 0.7, 0, yb + 0.11, seatZ + 0.05, M['Interior'], bevel=0.03))
    if not sporty and not boxy:
        det.append(box('RearBench', 1.0, 0.14, 0.5, 0, yb + 0.12, cz0 + 0.55, M['Seat'], bevel=0.05))
        det.append(box('RearBack', 1.0, 0.4, 0.1, 0, yb + 0.12 + 0.2, cz0 + 0.3, M['Seat'], bevel=0.05, rot=(-10, 0, 0)))
    dz = cab[-1][0] - (0.66 if sporty else 0.6)
    if boxy: dz = (s['cabZ'] + s['cabLen'] / 2 - 0.82) + 0.52
    det.append(box('Dash', cabW * 1.45, 0.12 if sporty else 0.15, 0.34, 0, yb + (0.1 if sporty else 0.12), dz, M['Interior'], bevel=0.04))
    det.append(box('Binnacle', 0.4, 0.07, 0.16, 0.42, yb + (0.19 if sporty else 0.23), dz - 0.06, M['Interior'], bevel=0.03))
    det.append(box('Screen', 0.26, 0.1, 0.02, -0.02, yb + (0.2 if sporty else 0.25), dz - 0.12, M['Trim'], bevel=0.008, rot=(-20, 0, 0)))
    det.append(box('Column', 0.09, 0.09, 0.3, 0.42, yb + 0.25, dz - 0.28, M['Interior'], bevel=0.02, rot=(-24, 0, 0)))
    det.append(box('PedalL', 0.07, 0.01, 0.06, 0.36, yb + 0.1, dz - 0.35, M['Trim'], bevel=0.003))
    det.append(box('PedalR', 0.07, 0.01, 0.06, 0.5, yb + 0.1, dz - 0.35, M['Trim'], bevel=0.003))
    # steering wheel (separate object: the game rotates it)
    sw_obj = steering_wheel(M)
    return dict(B=B, doors=doors, det=det, steer=sw_obj, bars=([bar_a, bar_b] if police else []), meta=m, spec=s, kind=kind, zH=zH, zR=zR)

def steering_wheel(M):
    """Wheel rim + 3 spokes + hub in the local XY plane (radius 0.15, flat bottom) around the origin; the game tilts/rotates it."""
    bm = bmesh.new()
    parts = []
    # rim as a torus-like swept ring built from a lathe about local Z, but authored in game space centred at 0 with axis = game Z
    seg = 28; R = 0.15; r = 0.021
    rows = []
    for i in range(seg):
        a = 2 * math.pi * i / seg; row = []
        for j in range(8):
            b = 2 * math.pi * j / 8
            rr = R + r * math.cos(b) * (0.9 if math.sin(a) < -0.9 else 1.0)
            row.append(bm.verts.new(P(rr * math.cos(a), rr * math.sin(a), r * math.sin(b))))
        rows.append(row)
    for i in range(seg):
        for j in range(8):
            try: bm.faces.new((rows[i][j], rows[i][(j + 1) % 8], rows[(i + 1) % seg][(j + 1) % 8], rows[(i + 1) % seg][j]))
            except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('SteerRim'); bm.to_mesh(me); bm.free()
    rim = bpy.data.objects.new('SteerRim', me); bpy.context.collection.objects.link(rim); rim.data.materials.append(M['Trim'])
    for p in me.polygons: p.use_smooth = True
    parts.append(rim)
    for a in (0, 2 * math.pi / 3 + 0.0, 4 * math.pi / 3):
        a2 = a + math.pi / 2
        parts.append(bar_between('Spoke', M['Trim'], (0, 0, 0), (0.14 * math.cos(a2), 0.14 * math.sin(a2), 0), th=0.03, depth=0.014, bevel=0.004))
    parts.append(cyl('SteerHub', 0.045, 0.045, 0.04, 0, 0, 0, axis='z', seg=14, material=M['Trim'], bevel=0.008))
    return join_by(parts, 'Steering')
