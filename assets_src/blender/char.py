"""Original character parts for the Cinderlight Run rig (realism pass).
Everything lives in the rig's bind-pose MODEL space (metres, +Z forward, +X = character's left, 1.8 m tall) and is named <bone>__<Role>.
The game tints every part by role (Skin, Shirt, Pants, Hair, Trim, ...). Every vertex also carries a bone mix (custom attributes
_bonea/_boneb/_bonew: two bone indices + weight of the second) so lofted limbs bend smoothly at elbow / knee / waist instead of being rigid capsules.

Parts:  head (skull, jaw, lids, brows, lips, eyes, ears, nose, teeth)  hair (short/long/bun)  neck  torso + sleeves + pants + shorts + outfit trims
        hands with 14 finger bones each (3 phalanges x 4 fingers + 2 thumb)   sneakers
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from car import box, set_origin, join_by
from props import tube, revolve_y

# bone order MUST match src/entities/models.ts (BONE_NAMES)
BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'shL', 'elL', 'shR', 'elR', 'thL', 'knL', 'thR', 'knR', 'handL', 'handR', 'anL', 'anR', 'lids', 'brows', 'jaw']
FING = (('i', 3), ('m', 3), ('r', 3), ('p', 3), ('t', 2))
for _H in 'RL':
    for _f, _n in FING:
        for _j in range(_n): BONES.append(f'{_f}{_H}{_j}')
BI = {n: i for i, n in enumerate(BONES)}
HAND0 = {'R': (-0.24, 0.9, 0.02), 'L': (0.24, 0.9, 0.02)}

def CM():
    M = {}
    for n, c, r in (('Skin', (0.8, 0.6, 0.5), 0.55), ('Hair', (0.1, 0.07, 0.05), 0.5), ('Shoe', (0.1, 0.1, 0.12), 0.6), ('Sole', (0.85, 0.85, 0.85), 0.7), ('Lace', (0.9, 0.9, 0.9), 0.7),
                    ('Eye', (0.96, 0.96, 0.96), 0.2), ('Iris', (0.05, 0.04, 0.04), 0.2), ('Brow', (0.08, 0.06, 0.05), 0.6), ('Lip', (0.5, 0.2, 0.2), 0.4), ('Trim', (0.1, 0.1, 0.12), 0.7),
                    ('Shirt', (0.5, 0.5, 0.5), 0.8), ('Pants', (0.2, 0.2, 0.25), 0.85), ('Mouth', (0.12, 0.03, 0.03), 0.6), ('Teeth', (0.92, 0.9, 0.84), 0.4)):
        M[n] = mat(n, c, r, 0.0)
    return M

# ------------------------------------------------------------------ helpers
def set_bones(ob, fn):
    """fn(game_x, game_y, game_z) -> (boneA, boneB, w)  (w = weight of boneB)"""
    me = ob.data
    for nm in ('_bonea', '_boneb', '_bonew'):
        if me.attributes.get(nm): me.attributes.remove(me.attributes.get(nm))
    A = me.attributes.new('_bonea', 'FLOAT', 'POINT'); Bb = me.attributes.new('_boneb', 'FLOAT', 'POINT'); W = me.attributes.new('_bonew', 'FLOAT', 'POINT')
    for v in me.vertices:
        a, b, w = fn(v.co.x, v.co.z, -v.co.y)
        A.data[v.index].value = BI[a]; Bb.data[v.index].value = BI[b]; W.data[v.index].value = w

def rigid(bone): return lambda x, y, z: (bone, bone, 0.0)
def sstep(a, b, y):
    t = max(0.0, min(1.0, (y - a) / (b - a))); return t * t * (3 - 2 * t)

def sphere(name, mat_, c, r, seg=12, rings=8):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * r[0], v.co.y * r[1], v.co.z * r[2]))   # r = (x, depth(game z), height(game y))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat_)
    for p in me.polygons: p.use_smooth = True
    ob.location = P(*c); return ob

def loft(name, mat_, secs, N=12, sx=1.0, smooth=True):
    """closed elliptical loft along game Y: secs = [(y, cx, cz, rx, rz)...] (x centre is mirrored by sx)"""
    bm = bmesh.new(); rings = []
    for (y, cx, cz, rx, rz) in secs:
        rings.append([bm.verts.new(P(sx * cx + rx * math.cos(2 * math.pi * i / N), y, cz + rz * math.sin(2 * math.pi * i / N))) for i in range(N)])
    for j in range(len(secs) - 1):
        for i in range(N): bm.faces.new((rings[j][i], rings[j][(i + 1) % N], rings[j + 1][(i + 1) % N], rings[j + 1][i]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat_)
    for p in me.polygons: p.use_smooth = smooth
    return ob

def grow(secs, d, dz=None): return [(y, cx, cz, rx + d, rz + (d if dz is None else dz)) for (y, cx, cz, rx, rz) in secs]
def cut(secs, y0, y1):
    """clip a section list to y in [y0,y1] (interpolating the end sections)"""
    ss = sorted(secs, key=lambda s: s[0]); out = []
    def at(y):
        for a, b in zip(ss[:-1], ss[1:]):
            if a[0] <= y <= b[0]:
                t = (y - a[0]) / max(1e-9, b[0] - a[0]); return tuple(a[k] + (b[k] - a[k]) * t for k in range(5))
        return ss[0] if y < ss[0][0] else ss[-1]
    out.append(at(y0)); out += [s for s in ss if y0 < s[0] < y1]; out.append(at(y1)); return out
def at_y(secs, y): return cut(secs, y, y + 1e-4)[0]

def ribbon(name, mat_, secs, theta, width, lift, y0, y1, step=0.05, sx=1.0, N=12):
    """thin raised strip following a loft surface (seams, zips, piping)"""
    bm = bmesh.new(); prev = None; y = y0
    while y <= y1 + 1e-6:
        (yy, cx, cz, rx, rz) = at_y(secs, min(y, y1))
        row = []
        for dth in (-width / 2, width / 2):
            a = theta + dth / max(rx, rz); row.append(bm.verts.new(P(sx * cx + (rx + lift) * math.cos(a), y, cz + (rz + lift) * math.sin(a))))
        if prev:
            try: bm.faces.new((prev[0], prev[1], row[1], row[0]))
            except ValueError: pass
        prev = row; y += step
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat_)
    for p in me.polygons: p.use_smooth = False
    return ob

# ------------------------------------------------------------------ section tables (y, cx, cz, rx, rz)
TORSO = [(0.935, 0, 0.0, 0.168, 0.108), (0.98, 0, 0, 0.165, 0.108), (1.04, 0, 0, 0.152, 0.102), (1.12, 0, 0, 0.143, 0.098), (1.2, 0, 0.004, 0.152, 0.104),
         (1.3, 0, 0.01, 0.172, 0.114), (1.4, 0, 0.006, 0.18, 0.108), (1.455, 0, 0, 0.168, 0.088), (1.49, 0, 0, 0.085, 0.066), (1.52, 0, 0, 0.052, 0.052)]
ARM = [(1.49, 0.2, 0, 0.05, 0.05), (1.46, 0.21, 0, 0.056, 0.053), (1.38, 0.22, 0, 0.049, 0.048), (1.3, 0.223, 0, 0.046, 0.045), (1.2, 0.228, 0, 0.041, 0.042), (1.17, 0.23, 0, 0.04, 0.041),
       (1.1, 0.235, 0, 0.038, 0.038), (1.0, 0.238, 0.004, 0.031, 0.034), (0.93, 0.24, 0.008, 0.026, 0.029)]
LEG = [(0.99, 0.1, 0, 0.09, 0.094), (0.92, 0.1, 0, 0.087, 0.092), (0.8, 0.1, 0.002, 0.08, 0.083), (0.66, 0.1, 0.004, 0.068, 0.07), (0.55, 0.1, 0.006, 0.053, 0.057),
       (0.5, 0.1, 0.008, 0.05, 0.053), (0.42, 0.1, 0.004, 0.048, 0.05), (0.3, 0.1, 0.0, 0.043, 0.047), (0.15, 0.1, 0.002, 0.035, 0.039), (0.06, 0.1, 0.006, 0.032, 0.036)]

def torso_bones(x, y, z):
    if y < 0.96: return ('hips', 'hips', 0.0)
    if y < 1.08: return ('hips', 'spine', sstep(0.96, 1.08, y))
    if y < 1.16: return ('spine', 'spine', 0.0)
    if y < 1.28: return ('spine', 'chest', sstep(1.16, 1.28, y))
    return ('chest', 'chest', 0.0)
def arm_bones(side):
    sh, el = ('shL', 'elL') if side > 0 else ('shR', 'elR')
    return lambda x, y, z: (sh, el, 1.0 - sstep(1.08, 1.27, y))
def leg_bones(side):
    th, kn = ('thL', 'knL') if side > 0 else ('thR', 'knR')
    return lambda x, y, z: (th, kn, 1.0 - sstep(0.44, 0.6, y))

# ------------------------------------------------------------------ head
def ell(name, mat_, c, rx, ry, rz, seg=12, rings=8):
    """ellipsoid with explicit game-space radii: rx lateral, ry HEIGHT, rz DEPTH (front-back)"""
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * rx, v.co.y * rz, v.co.z * ry))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat_)
    for p in me.polygons: p.use_smooth = True
    ob.location = P(*c); return ob

def _G(x, y, cx, cy, sx, sy): return math.exp(-0.5 * (((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2))

def face_features(px, py):
    """radial displacement (metres) of the skull surface at head-local (x lateral, y world height): sockets, brow, nose, cheeks, lips, chin"""
    a = abs(px); G = _G; d = 0.0
    d += -0.0092 * G(a, py, 0.036, 1.6815, 0.0145, 0.0122)                      # eye sockets
    d += 0.0068 * G(a, py, 0.034, 1.7085, 0.027, 0.0062)                        # brow ridge
    d += 0.0016 * G(a, py, 0.036, 1.668, 0.014, 0.004)                          # eye bags
    t = max(0.0, min(1.0, (1.698 - py) / (1.698 - 1.642)))                      # nose: root 0 .. tip 1
    win = 1.0 if 1.640 < py < 1.7 else 0.0
    d += win * (0.0022 + 0.0105 * t ** 1.7) * math.exp(-0.5 * (a / (0.0062 + 0.003 * t)) ** 2) * (0.6 + 0.4 * (1 - abs(t - 0.5) * 2) * 0)   # bridge
    d += 0.0105 * G(a, py, 0.0, 1.6408, 0.0092, 0.0075)                         # tip
    d += 0.0058 * G(a, py, 0.0105, 1.6388, 0.0058, 0.0046)                      # nostril wings
    d += -0.0035 * G(a, py, 0.0068, 1.6362, 0.0028, 0.0024)                     # nostrils
    d += -0.0016 * G(a, py, 0.0, 1.6328, 0.0042, 0.0042)                        # philtrum
    d += 0.0052 * G(a, py, 0.052, 1.653, 0.017, 0.014)                          # cheekbones
    d += -0.0035 * G(a, py, 0.05, 1.628, 0.017, 0.013)                          # cheek hollow
    d += -0.0036 * G(a, py, 0.0, 1.6245, 0.0245, 0.0011) * G(a, py, 0.0, 1.6245, 0.02, 1.0)   # mouth line
    d += 0.0085 * G(a, py, 0.0, 1.5865, 0.0175, 0.0145)                         # chin
    d += -0.003 * G(a, py, 0.0, 1.6045, 0.016, 0.0038)                          # chin groove
    d += 0.0032 * G(a, py, 0.0, 1.738, 0.04, 0.018)                             # forehead
    return d

def _span(lo, hi, step): 
    n = max(1, int(round((hi - lo) / step))); return [lo + (hi - lo) * i / n for i in range(n + 1)]

def head_mesh(M):
    """sculpted skull: ellipsoid + landmark displacement fields on a grid that is dense over the face (3 mm) and coarse at the back"""
    sx, sy, sz = 0.092, 0.112, 0.102; cy = 1.668
    # azimuth (0 = front, +x = character's left) and elevation grids
    az = sorted(set([round(a, 4) for a in (_span(-180, -70, 14) + _span(-70, -35, 7) + _span(-35, 35, 3.5) + _span(35, 70, 7) + _span(70, 180, 14))]))
    az = [a for a in az if a < 180 - 1e-6]
    el = sorted(set([round(e, 4) for e in (_span(-90, -52, 12.5) + _span(-52, 36, 2.75) + _span(36, 90, 13.5))]))
    bm = bmesh.new(); rows = []
    for e in el[1:-1]:
        row = []
        for a in az:
            ar, er = math.radians(a), math.radians(e)
            x, y, z = math.cos(er) * math.sin(ar), math.sin(er), math.cos(er) * math.cos(ar)
            if y < 0:
                t = -y; x *= 1 - 0.30 * t ** 1.4; z *= 1 - 0.10 * t
                if t > 0.55 and z > 0: z += 0.07 * (t - 0.55)
            if z > 0.55: z *= 0.965
            if z < 0: z *= 1.07
            if 0.12 < y < 0.36 and z > 0.55: z += 0.016 * (1 - abs(y - 0.24) / 0.12)
            if -0.25 < y < 0.05 and abs(x) > 0.55: x *= 1.03
            px, py, pz = x * sx, cy + y * sy, z * sz
            n = math.sqrt(px * px + (py - cy) ** 2 + pz * pz) or 1.0
            front = max(0.0, min(1.0, (z - 0.15) / 0.5)); front = front * front * (3 - 2 * front)
            d = face_features(px, py) * front
            row.append(bm.verts.new(P(px + px / n * d, py + (py - cy) / n * d, pz + pz / n * d)))
        rows.append(row)
    top = bm.verts.new(P(0, cy + sy, 0)); bot = bm.verts.new(P(0, cy - sy * 0.98, -0.004))
    A = len(az)
    for j in range(len(rows) - 1):
        for i in range(A): bm.faces.new((rows[j][i], rows[j][(i + 1) % A], rows[j + 1][(i + 1) % A], rows[j + 1][i]))
    for i in range(A):
        bm.faces.new((rows[0][(i + 1) % A], rows[0][i], bot)); bm.faces.new((rows[-1][i], rows[-1][(i + 1) % A], top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('Head'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('Head', me); bpy.context.collection.objects.link(ob); ob.data.materials.append(M['Skin'])
    for p in me.polygons: p.use_smooth = True
    return ob

def extract_faces(ob, pred, name):
    """move the faces whose centre satisfies pred(x, y, z) (game coords) into a new object"""
    bm = bmesh.new(); bm.from_mesh(ob.data); sel = [f for f in bm.faces if pred(*(lambda c: (c.x, c.z, -c.y))(f.calc_center_median()))]
    keep = bmesh.new(); keep.from_mesh(ob.data); rem = [f for f in keep.faces if f.index not in {q.index for q in sel}]
    bmesh.ops.delete(keep, geom=rem, context='FACES'); nm = bpy.data.meshes.new(name); keep.to_mesh(nm); keep.free()
    bmesh.ops.delete(bm, geom=sel, context='FACES'); bm.to_mesh(ob.data); bm.free()
    no = bpy.data.objects.new(name, nm); bpy.context.collection.objects.link(no)
    for p in nm.polygons: p.use_smooth = True
    return no

def split_jaw(head, thr=1.6245):
    """upper skull stays on `head`, everything below the mouth line becomes the jaw (hinged at the ears)"""
    up = head; dn = head.copy(); dn.data = head.data.copy(); dn.name = 'Jaw'; bpy.context.collection.objects.link(dn)
    for ob, keep_low in ((up, False), (dn, True)):
        bm = bmesh.new(); bm.from_mesh(ob.data); rem = []
        for f in bm.faces:
            y = f.calc_center_median().z
            if (y < thr) != keep_low: rem.append(f)
        bmesh.ops.delete(bm, geom=rem, context='FACES'); bm.to_mesh(ob.data); bm.free()
        for p in ob.data.polygons: p.use_smooth = True
    return up, dn

def face_parts(M):
    d = {k: [] for k in ('Head', 'Jaw', 'Eye', 'Iris', 'Brow', 'Lip', 'LipL', 'Lid', 'Mouth', 'Teeth')}
    h = head_mesh(M); up, dn = split_jaw(h)
    d['Head'].append(up); d['Jaw'].append(dn)
    d['Lip'].append(ell('LipU', M['Lip'], (0, 1.6298, 0.0868), 0.0215, 0.0050, 0.0085, 12, 6))
    d['LipL'].append(ell('LipLo', M['Lip'], (0, 1.6180, 0.0832), 0.0195, 0.0058, 0.0090, 12, 6))
    for s in (-1, 1):
        d['Head'].append(ell('Ear', M['Skin'], (s * 0.0925, 1.664, -0.006), 0.0065, 0.028, 0.019, 10, 8))
        d['Head'].append(ell('Lower', M['Skin'], (s * 0.036, 1.6725, 0.0805), 0.0135, 0.0042, 0.0095, 10, 6))      # lower lid, static
        d['Eye'].append(ell('EyeW', M['Eye'], (s * 0.036, 1.6815, 0.0770), 0.0125, 0.0123, 0.0123, 12, 8))
        d['Iris'].append(ell('Iris', M['Iris'], (s * 0.0362, 1.6815, 0.0883), 0.0068, 0.0068, 0.0032, 12, 6))
        b = ell('Brow', M['Brow'], (s * 0.040, 1.7118, 0.0885), 0.0205, 0.0040, 0.0062, 10, 6); b.rotation_euler = (0, math.radians(-s * 9), math.radians(s * 27)); d['Brow'].append(b)
        # upper lid: front hemisphere shell around the eyeball; parked 150 deg back/up (open); the 'lids' bone rotates it down (blink)
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=1.0)
        rem = [f for f in bm.faces if f.calc_center_median().y > -0.05]
        bmesh.ops.delete(bm, geom=rem, context='FACES')
        R = Matrix.Rotation(math.radians(-150), 4, 'X')
        for v in bm.verts: v.co = R @ Vector((v.co.x * 0.0136, v.co.y * 0.0136, v.co.z * 0.0136))
        me = bpy.data.meshes.new('UpperLid'); bm.to_mesh(me); bm.free(); lid = bpy.data.objects.new('UpperLid', me); bpy.context.collection.objects.link(lid)
        lid.data.materials.append(M['Skin']); lid.location = P(s * 0.036, 1.6815, 0.0770)
        for p in me.polygons: p.use_smooth = True
        d['Lid'].append(lid)
    d['Mouth'].append(box('Mouth', 0.034, 0.012, 0.03, 0, 1.6245, 0.068, M['Mouth']))
    d['Teeth'].append(box('Teeth', 0.026, 0.0030, 0.004, 0, 1.6250, 0.0800, M['Teeth'], bevel=0.001))
    return d

def neck_part(M):
    return [loft('Neck', M['Skin'], [(1.47, 0, 0, 0.05, 0.05), (1.52, 0, 0.003, 0.047, 0.048), (1.59, 0, 0.006, 0.043, 0.045), (1.625, 0, 0.004, 0.04, 0.042)], 10)]

def hair(style, M):
    def cap(rs, cy, cz, cutf, name):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1.0)
        rem = []
        for f in bm.faces:
            c = f.calc_center_median(); y = c.z; z = -c.y
            if y < cutf(z): rem.append(f)
        bmesh.ops.delete(bm, geom=rem, context='FACES')
        for v in bm.verts:
            x, y, z = v.co.x, v.co.z, -v.co.y; n = 1 + 0.035 * math.sin(9 * x + 3 * y) * math.cos(7 * z + 2 * x)
            v.co = P(x * rs[0] * n, cy + y * rs[1] * n, cz + z * rs[2] * n)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); ob.data.materials.append(M['Hair'])
        for p in me.polygons: p.use_smooth = True
        return ob
    parts = []
    short_cut = lambda z: 0.16 + 0.55 * max(0.0, z) - (0.7 * max(0.0, -z))
    long_cut = lambda z: 0.16 + 0.5 * max(0.0, z) - (0.55 * max(0.0, -z))
    if style == 'short':
        parts.append(cap((0.1, 0.122, 0.112), 1.668, -0.004, short_cut, 'HairShort'))
        for s in (-1, 1): parts.append(ell('Burn', M['Hair'], (s * 0.0885, 1.664, 0.027), 0.0052, 0.021, 0.0085, 8, 6))   # slim tapered sideburn (v5: the old 8x26x16 mm box read as a black block on the cheek)
    elif style == 'long':
        parts.append(cap((0.103, 0.125, 0.115), 1.668, -0.006, long_cut, 'HairLong'))
        for s in (-1, 0, 1): parts.append(tube('Lock', M['Hair'], (s * 0.062, 1.69, -0.085), (s * 0.058, 1.47, -0.1), 0.034, 0.026, 8, cap=False))
        for s in (-1, 1): parts.append(tube('Side', M['Hair'], (s * 0.098, 1.68, 0.0), (s * 0.095, 1.57, -0.02), 0.015, 0.012, 8))
    elif style == 'bun':
        parts.append(cap((0.1, 0.122, 0.112), 1.668, -0.004, short_cut, 'HairBun'))
        parts.append(sphere('Bun', M['Hair'], (0, 1.775, -0.078), (0.048, 0.046, 0.048), 12, 8))
    return parts

# ------------------------------------------------------------------ feet
def shoe(M):
    parts = []
    parts.append(box('Sole', 0.108, 0.026, 0.275, 0, 0.013, 0.048, M['Sole'], bevel=0.01))
    st = [(-0.083, 0.036, 0.085), (-0.05, 0.042, 0.095), (-0.0, 0.043, 0.07), (0.06, 0.047, 0.055), (0.12, 0.044, 0.044), (0.165, 0.03, 0.034), (0.18, 0.012, 0.024)]
    bm = bmesh.new(); N = 14; rings = []
    for (z, hw, h) in st:
        rings.append([bm.verts.new(P(math.cos(math.pi * i / (N - 1)) * hw, 0.024 + math.sin(math.pi * i / (N - 1)) * h * 0.92, z)) for i in range(N)])
    for j in range(len(st) - 1):
        for i in range(N - 1): bm.faces.new((rings[j][i], rings[j][i + 1], rings[j + 1][i + 1], rings[j + 1][i]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('Upper'); bm.to_mesh(me); bm.free(); up = bpy.data.objects.new('Upper', me); bpy.context.collection.objects.link(up); up.data.materials.append(M['Shoe'])
    for p in me.polygons: p.use_smooth = True
    parts.append(up)
    parts.append(sphere('ToeCap', M['Sole'], (0, 0.045, 0.148), (0.04, 0.026, 0.045), 10, 6))
    parts.append(box('Tongue', 0.05, 0.075, 0.012, 0, 0.1, 0.01, M['Shoe'], bevel=0.004, rot=(-25, 0, 0)))
    for k in range(4): parts.append(box('Lace', 0.052, 0.006, 0.008, 0, 0.087 - k * 0.006, 0.035 + k * 0.026, M['Lace'], bevel=0.0012, rot=(18, 0, 0)))
    parts.append(box('HeelTab', 0.04, 0.03, 0.012, 0, 0.105, -0.085, M['Sole'], bevel=0.003))
    return parts

# ------------------------------------------------------------------ hands (right-hand layout, local frame around the hand joint; left = mirror)
FINGERS = {  # name: (z, lengths, radii)
    'i': (0.0755, (0.043, 0.026, 0.021), (0.0095, 0.0088, 0.0078)), 'm': (0.054, (0.047, 0.029, 0.022), (0.0095, 0.0088, 0.0078)),
    'r': (0.0325, (0.044, 0.027, 0.021), (0.0092, 0.0085, 0.0075)), 'p': (0.011, (0.034, 0.02, 0.018), (0.0085, 0.0078, 0.0068)),
}
FX, FY0 = -0.022, -0.006      # knuckle line (x of the finger centre, y of the MCP joints)
THUMB = (0.002, 0.016, 0.092, (0.038, 0.03), (0.0108, 0.0098))   # base x,y,z, lengths, radii

def finger_joints(f):
    """(list of joint positions in hand-local coords incl. tip) for finger f"""
    if f == 't':
        x, y, z, L, R = THUMB; pts = [(x, y, z)]
        for l in L: y -= l; x += 0.002; z += 0.002; pts.append((x, y, z))
        return pts
    z, L, R = FINGERS[f]; pts = [(FX, FY0, z)]; y = FY0
    for l in L: y -= l; pts.append((FX, y, z))
    return pts

def hand_to_model(H, p):
    """local right-hand layout -> model space; the left hand mirrors x"""
    ox, oy, oz = HAND0[H]
    return (ox + p[0], oy + p[1], oz + p[2]) if H == 'R' else (ox - p[0], oy + p[1], oz + p[2])

def hand_parts(M, H):
    """returns {boneName: [objs]} for palm + finger segments of hand H"""
    out = {f'hand{H}': []}
    sgn = 1 if H == 'R' else -1
    def mp(p): return hand_to_model(H, p)
    palm = box('Palm', 0.036, 0.052, 0.1, *mp((-0.022, 0.018, 0.047)), M['Skin'], bevel=0.012)
    out[f'hand{H}'].append(palm)
    w = tube('Wrist', M['Skin'], mp((-0.022, 0.05, 0.047)), mp((-0.022, 0.02, 0.047)), 0.031, 0.029, 10); out[f'hand{H}'].append(w)
    out[f'hand{H}'].append(sphere('Thenar', M['Skin'], mp((0.0, 0.018, 0.085)), (0.019, 0.018, 0.026), 8, 6))
    for f in 'imrpt':
        pts = finger_joints(f); R = THUMB[4] if f == 't' else FINGERS[f][2]
        for j in range(len(pts) - 1):
            a = list(pts[j]); b = pts[j + 1]
            if j == 0: a[1] += 0.008      # root sinks into the palm
            segs = [tube('Phalanx', M['Skin'], mp(a), mp(b), R[j], R[j] * 0.93, 7, cap=False)]
            if j > 0: segs.append(sphere('Knuckle', M['Skin'], mp(pts[j]), (R[j - 1] * 1.04,) * 3, 6, 4))
            if j == len(pts) - 2: segs.append(sphere('Tip', M['Skin'], mp(b), (R[j] * 0.94, R[j] * 0.94, R[j] * 0.94), 6, 4))
            out.setdefault(f'{f}{H}{j}', []).extend(segs)
    return out

# ------------------------------------------------------------------ clothing
def outfit(M):
    """role-named garment parts: {(bone, role): [objs]}; the game picks the ones the outfit needs"""
    d = {}
    def put(bone, role, objs, bones=None):
        d.setdefault((bone, role), []).extend(objs if isinstance(objs, list) else [objs])
    for side, nm in ((1, 'L'), (-1, 'R')):
        sh = 'sh' + nm; th = 'th' + nm
        put(sh, 'ArmSkin', loft('ArmSkin', M['Skin'], ARM, 10, sx=side))
        put(sh, 'SleeveShort', loft('SleeveShort', M['Shirt'], grow(cut(ARM, 1.3, 1.49), 0.008), 10, sx=side))
        put(sh, 'SleeveLong', loft('SleeveLong', M['Shirt'], grow(cut(ARM, 0.945, 1.49), 0.008), 10, sx=side))
        put(sh, 'SleeveCuff', loft('SleeveCuff', M['Trim'], grow(cut(ARM, 0.945, 0.99), 0.0125), 10, sx=side))
        put(sh, 'SleeveHem', loft('SleeveHem', M['Trim'], grow(cut(ARM, 1.28, 1.325), 0.0115), 10, sx=side))
        put(th, 'LegSkin', loft('LegSkin', M['Skin'], LEG, 10, sx=side))
        put(th, 'PantsLong', loft('PantsLong', M['Pants'], grow(cut(LEG, 0.05, 0.99), 0.006), 12, sx=side))
        put(th, 'Shorts', loft('Shorts', M['Pants'], grow(cut(LEG, 0.6, 0.99), 0.007), 12, sx=side))
        put(th, 'PantsCuff', loft('PantsCuff', M['Trim'], grow(cut(LEG, 0.05, 0.11), 0.0105), 12, sx=side))
        put(th, 'ShortsHem', loft('ShortsHem', M['Trim'], grow(cut(LEG, 0.6, 0.64), 0.0115), 12, sx=side))
        # seams: out-seam of every trouser leg + a pocket seam on the thigh front
        sec = grow(cut(LEG, 0.07, 0.97), 0.006)
        put(th, 'LegSeam', [ribbon('OutSeam', M['Trim'], sec, 0.0 if side > 0 else math.pi, 0.007, 0.0025, 0.12, 0.96, 0.06, sx=side, N=12)])
        put(th, 'LegSeam', [ribbon('InSeam', M['Trim'], sec, math.pi if side > 0 else 0.0, 0.005, 0.0022, 0.12, 0.9, 0.06, sx=side, N=12)])
        put(sh, 'ArmSeam', [ribbon('SleeveSeam', M['Trim'], grow(cut(ARM, 1.0, 1.44), 0.008), math.pi / 2 * 0 + math.pi if side > 0 else 0.0, 0.005, 0.0022, 1.0, 1.43, 0.06, sx=side, N=10)])
    # torso
    put('chest', 'Torso', loft('Torso', M['Shirt'], grow(TORSO, 0.006), 14))
    put('chest', 'TorsoSkin', loft('TorsoSkin', M['Skin'], TORSO, 14))
    put('hips', 'Belt', loft('Belt', M['Trim'], grow(cut(TORSO, 0.995, 1.04), 0.011), 14))
    bk = [box('BackPocket', 0.07, 0.085, 0.006, s * 0.075, 0.9, -0.098, M['Trim'], bevel=0.001) for s in (-1, 1)]
    put('hips', 'HipSeam', bk)
    put('hips', 'HipSeam', [box('Fly', 0.008, 0.11, 0.004, 0.0, 0.92, 0.108, M['Trim'])])
    put('hips', 'HipSeam', [box('Buckle', 0.03, 0.02, 0.006, 0.0, 1.017, 0.114, M['Sole'], bevel=0.002)])
    # jacket detail
    tsec = grow(TORSO, 0.006)
    put('chest', 'JacketTrim', [ribbon('Zip', M['Trim'], tsec, math.pi / 2, 0.012, 0.004, 1.03, 1.49, 0.04, N=14)])
    put('chest', 'JacketTrim', [loft('JacketHem', M['Trim'], grow(cut(TORSO, 0.945, 0.99), 0.0125), 14)])
    for s in (-1, 1): put('chest', 'JacketTrim', [box('PocketFlap', 0.085, 0.018, 0.012, s * 0.085, 1.06, 0.103, M['Trim'], bevel=0.003, rot=(0, 0, s * 6))])
    put('chest', 'JacketTrim', [revolve_y('Collar', M['Trim'], [(0.074, 1.472), (0.082, 1.505), (0.078, 1.545), (0.058, 1.545), (0.064, 1.5), (0.06, 1.474)], 18, close=False, smooth=True)])
    put('chest', 'JacketTrim', [ribbon('ChestSeam', M['Trim'], tsec, math.pi / 2 + 0.55, 0.005, 0.0022, 1.2, 1.44, 0.06, N=14), ribbon('ChestSeam', M['Trim'], tsec, math.pi / 2 - 0.55, 0.005, 0.0022, 1.2, 1.44, 0.06, N=14)])
    # hoodie detail
    put('chest', 'HoodTrim', [revolve_y('HoodRoll', M['Shirt'], [(0.072, 1.495), (0.098, 1.515), (0.108, 1.555), (0.092, 1.595), (0.066, 1.58), (0.06, 1.515)], 16, close=False, smooth=True),
                              sphere('HoodBack', M['Shirt'], (0, 1.53, -0.075), (0.075, 0.05, 0.06), 10, 6),
                              box('KangaPocket', 0.2, 0.1, 0.012, 0, 1.08, 0.112, M['Shirt'], bevel=0.004), tube('String', M['Sole'], (0.025, 1.49, 0.088), (0.03, 1.36, 0.1), 0.004, 0.004, 5), tube('String', M['Sole'], (-0.025, 1.49, 0.088), (-0.03, 1.36, 0.1), 0.004, 0.004, 5)])
    put('chest', 'HoodTrim', [loft('HoodHem', M['Shirt'], grow(cut(TORSO, 0.94, 0.995), 0.0105), 14)])
    # uniform detail
    uni = [box('Badge', 0.045, 0.055, 0.009, 0.1, 1.37, 0.105, M['Trim'], bevel=0.003), box('NamePlate', 0.05, 0.014, 0.008, -0.09, 1.37, 0.104, M['Trim'], bevel=0.002)]
    for s in (-1, 1):
        uni.append(box('Epaulette', 0.07, 0.014, 0.06, s * 0.15, 1.472, 0.0, M['Trim'], bevel=0.004))
        uni.append(box('ChestPocket', 0.07, 0.065, 0.01, s * 0.1, 1.3, 0.107, M['Trim'], bevel=0.003))
    for k in range(5): uni.append(cyl('Button', 0.008, 0.008, 0.006, 0, 1.45 - k * 0.07, 0.108, axis='z', seg=8, material=M['Sole']))
    put('chest', 'UniformTrim', uni)
    put('hips', 'UniformTrim', [loft('DutyBelt', M['Trim'], grow(cut(TORSO, 0.98, 1.05), 0.014), 14), box('Holster', 0.05, 0.14, 0.05, 0.16, 0.95, 0.04, M['Trim'], bevel=0.008),
                                box('Cuffs', 0.05, 0.03, 0.02, -0.09, 1.02, 0.12, M['Trim'], bevel=0.004), box('RadioClip', 0.04, 0.09, 0.03, -0.17, 1.0, 0.02, M['Trim'], bevel=0.006)])
    # vest (hi-vis / security): panels over the torso, open at the sides
    put('chest', 'VestPlate', [loft('Vest', M['Trim'], grow(cut(TORSO, 1.1, 1.46), 0.016, 0.02), 14)])
    put('chest', 'VestStripe', [ribbon('VestStripe', M['Sole'], grow(TORSO, 0.0195), math.pi / 2, 0.05, 0.003, 1.2, 1.44, 0.05, N=14)])
    put('chest', 'VestStripe', [ribbon('VestStripeB', M['Sole'], grow(TORSO, 0.0195), math.pi * 1.5, 0.05, 0.003, 1.2, 1.44, 0.05, N=14)])
    # armour plates
    arm = [box('PlateF', 0.3, 0.34, 0.045, 0, 1.31, 0.126, M['Trim'], bevel=0.012), box('PlateB', 0.3, 0.34, 0.045, 0, 1.31, -0.118, M['Trim'], bevel=0.012), box('Gorget', 0.14, 0.05, 0.1, 0, 1.5, 0.02, M['Trim'], bevel=0.01)]
    for s in (-1, 1):
        arm.append(sphere('Pad', M['Trim'], (s * 0.2, 1.46, 0.0), (0.062, 0.065, 0.05), 10, 6)); arm.append(box('Pouch', 0.07, 0.09, 0.05, s * 0.12, 1.0, 0.1, M['Trim'], bevel=0.008))
    put('chest', 'ArmorPlate', arm)
    # long coat skirt + collar
    put('hips', 'CoatSkirt', [loft('Skirt', M['Shirt'], [(1.0, 0, 0, 0.17, 0.112), (0.9, 0, 0, 0.19, 0.12), (0.75, 0, 0, 0.215, 0.135), (0.58, 0, 0, 0.235, 0.145)], 16)])
    put('hips', 'CoatTrim', [loft('SkirtHem', M['Trim'], [(0.585, 0, 0, 0.236, 0.146), (0.555, 0, 0, 0.239, 0.149)], 16), ribbon('CoatPlacket', M['Trim'], [(1.0, 0, 0, 0.17, 0.112), (0.9, 0, 0, 0.19, 0.12), (0.75, 0, 0, 0.215, 0.135), (0.58, 0, 0, 0.235, 0.145)], math.pi / 2, 0.02, 0.003, 0.58, 1.0, 0.05, N=16)])
    # tank top straps (beach): skin torso + two straps
    return d

# ------------------------------------------------------------------ driver
def build_char(report, out_dir, blend_dir):
    reset(); M = CM(); objs = []
    def add(parts, bone, role, bonefn=None, bake=True):
        parts = [p for p in parts if p is not None]
        if not parts: return None
        ob = join_by(parts, f'{bone}__{role}'); set_bones(ob, bonefn or rigid(bone)); objs.append(ob); return ob
    fp = face_parts(M)
    add(fp['Head'], 'head', 'Head'); add(fp['Jaw'], 'jaw', 'Jaw'); add(fp['Eye'], 'head', 'Eye'); add(fp['Iris'], 'head', 'Iris')
    add(fp['Brow'], 'brows', 'Brow'); add(fp['Lip'], 'head', 'Lip'); add(fp['LipL'], 'jaw', 'Lip'); add(fp['Lid'], 'lids', 'Lid'); add(fp['Mouth'], 'head', 'Mouth'); add(fp['Teeth'], 'head', 'Teeth')
    add(neck_part(M), 'neck', 'Neck', lambda x, y, z: ('neck', 'head', sstep(1.57, 1.625, y)))
    for st in ('short', 'long', 'bun'): add(hair(st, M), 'head', 'Hair' + st.capitalize())
    for side, bone in ((1, 'anL'), (-1, 'anR')):
        parts = shoe(M)
        for p in parts: p.location.x += side * 0.1
        up = [p for p in parts if p.name.startswith(('Upper', 'Tongue'))]; so = [p for p in parts if p.name.startswith(('Sole', 'ToeCap', 'HeelTab'))]; lc = [p for p in parts if p.name.startswith('Lace')]
        add(up, bone, 'Shoe'); add(so, bone, 'Sole'); add(lc, bone, 'Lace')
    # hands: palm + 14 articulated phalanx groups per hand
    for H in 'RL':
        hp = hand_parts(M, H)
        for bn, lst in hp.items():
            role = 'Hand' if bn.startswith('hand') else 'Finger'
            add(lst, bn, role)
    # clothing
    for (bone, role), lst in outfit(M).items():
        if role in ('ArmSkin', 'SleeveShort', 'SleeveLong', 'SleeveCuff', 'SleeveHem', 'ArmSeam'): add(lst, bone, role, arm_bones(1 if bone == 'shL' else -1))
        elif role in ('LegSkin', 'PantsLong', 'Shorts', 'PantsCuff', 'ShortsHem', 'LegSeam') and bone in ('thL', 'thR'): add(lst, bone, role, leg_bones(1 if bone == 'thL' else -1))
        elif role in ('Torso', 'TorsoSkin', 'JacketTrim', 'HoodTrim', 'UniformTrim', 'VestPlate', 'VestStripe', 'ArmorPlate', 'Belt') and bone in ('chest', 'hips'): add(lst, bone, role, torso_bones)
        else: add(lst, bone, role)
    for ob in objs:
        select_only(ob); wn = ob.modifiers.new('WN', 'WEIGHTED_NORMAL'); wn.keep_sharp = True
        bpy.ops.object.modifier_apply(modifier=wn.name); uv_smart(ob)
    bake_vertex_ao(objs, samples=8, dist=0.1, strength=0.55)
    for ob in objs: ob.data.calc_loop_triangles()
    tri = {o.name: len(o.data.loop_triangles) for o in objs}
    size = export_glb(os.path.join(out_dir, 'char_parts.glb'), objs)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(blend_dir, 'char_parts.blend'))
    report['char_parts'] = dict(tris=sum(tri.values()), raw_bytes=size, parts=tri); print('char_parts', sum(tri.values()), 'tris', size, 'bytes', len(objs), 'parts')
