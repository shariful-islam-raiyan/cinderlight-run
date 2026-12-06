"""Original street props, facade modules and beach props authored with Blender Python (bpy).
Every prop: origin on the ground, game axes (+Z forward / front of the module), metres, bevelled, weighted normals, UVs, vertex AO, PBR materials.
"""
import bpy, bmesh, math, sys, os, random
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from common import cyl as _cyl
from car import box as _box, bar_between, lathe, patch, solidify, join_by, set_origin, empty

LOD = 0   # 0 = full detail, 1 = distance LOD (no bevels, half lathe segments, small detail parts dropped)
# parts dropped from LOD1 (object-name prefixes), per prop
DETAIL = dict(
    lamp=('Bolt', 'ArmJoint', 'LensRim', 'Cap'), signal=('Visor', 'Hanger', 'Band', 'Cap', 'Button'), bench=('Foot', 'Brace', 'ArmPost', 'BackPost'),
    bin=('Hinge', 'Foot', 'Hole', 'Band', 'Rim'), hydrant=('Nut', 'FrontCap', 'Cap'), bollard=('Ring', 'Band'), cone=('StripeB',), jersey=('Lift', 'Reflect'),
    signpost=('Clamp', 'NameLine', 'WarnMark', 'WarnDot', 'Base', 'WarnBack', 'NameFrame'),
    shopfront=('Mullion', 'Shelf', 'Back', 'CeilStrip', 'DoorHandle', 'DoorBar', 'Step', 'Counter', 'FrameTop', 'FrameBot', 'Kick', 'DoorFrame'),
    balcony=('Bar', 'BotRail', 'Edge', 'SideTop', 'Post', 'DoorFrame'), acunit=('Blade', 'Louver', 'Bracket', 'Brace', 'Pipe', 'FanRing', 'Face'),
    hvac=('LouverBar', 'Pipe', 'PipeUp', 'Grille', 'Plinth'), tank=('Hoop', 'Ladder', 'Deck'), umbrella=('Finial', 'Spike'), lounger=('LegF', 'LegB', 'Prop', 'Rail'), tree=('Twig', 'Root'), palm=('Nut', 'Ring'),
    awning=('AwningEdge', 'Arm'),
)
def _segs(n): return n if LOD == 0 else max(5, n // 2)

def box(name, sx, sy, sz, cx, cy, cz, material=None, bevel=0.0, segs=None, **kw):
    """props use plain boxes for thin parts (bars, rails, frames): a bevel there costs ~4x the triangles and cannot be seen at game distance"""
    if min(sx, sy, sz) < 0.07 or LOD: bevel = 0.0
    if segs is None: segs = 1   # one-segment chamfer: catches the light, costs a third of a rounded bevel
    return _box(name, sx, sy, sz, cx, cy, cz, material, bevel, segs, **kw)

def cyl(name, r0, r1, h, cx, cy, cz, axis='y', seg=16, material=None, bevel=0.0, cap=True):
    return _cyl(name, r0, r1, h, cx, cy, cz, axis=axis, seg=_segs(seg), material=material, bevel=0.0 if LOD else bevel, cap=cap)

def tube(name, mat_, p0, p1, r0, r1, seg=12, bevel=0.0, cap=True):
    seg = _segs(seg)
    a = P(*p0); b = P(*p1); d = b - a; L = d.length; mid = (a + b) / 2
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r0, radius2=r1, depth=L)
    q = d.to_track_quat('Z', 'Y'); Mx = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
    for v in bm.verts: v.co = Mx @ v.co
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); ob.data.materials.append(mat_)
    for p in me.polygons: p.use_smooth = True
    if bevel: add_bevel(ob, bevel, 2)
    return ob

def revolve_y(name, mat_, prof, seg=20, cx=0, cz=0, cy=0, close=True, smooth=True):
    """Surface of revolution about the game Y axis; prof = [(radius, y)...]"""
    seg = _segs(seg)
    bm = bmesh.new(); rows = []
    for (r, y) in prof:
        rows.append([bm.verts.new(P(cx + r * math.cos(2 * math.pi * i / seg), cy + y, cz + r * math.sin(2 * math.pi * i / seg))) for i in range(seg)])
    for j in range(len(prof) - 1):
        for i in range(seg):
            try: bm.faces.new((rows[j][i], rows[j][(i + 1) % seg], rows[j + 1][(i + 1) % seg], rows[j + 1][i]))
            except ValueError: pass
    if close:
        for row, rr in ((rows[0], prof[0][0]), (rows[-1], prof[-1][0])):
            if rr > 1e-4:
                try: bm.faces.new(row)
                except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); ob.data.materials.append(mat_)
    for p in me.polygons: p.use_smooth = smooth
    return ob

def PM():
    M = {}
    M['Pole'] = mat('Pole', (0.11, 0.12, 0.14), 0.42, 0.85)
    M['PoleLight'] = mat('PoleLight', (0.32, 0.34, 0.37), 0.4, 0.85)
    M['Housing'] = mat('Housing', (0.2, 0.21, 0.24), 0.4, 0.7)
    M['Black'] = mat('Black', (0.025, 0.026, 0.03), 0.6, 0.2)
    M['Bolt'] = mat('Bolt', (0.5, 0.5, 0.52), 0.35, 0.9)
    M['Wood'] = mat('Wood', (0.38, 0.22, 0.1), 0.65, 0.0)
    M['CastIron'] = mat('CastIron', (0.06, 0.065, 0.07), 0.5, 0.7)
    M['BinGreen'] = mat('BinGreen', (0.07, 0.3, 0.17), 0.5, 0.35)
    M['BinBand'] = mat('BinBand', (0.9, 0.9, 0.88), 0.5, 0.0)
    M['Steel'] = mat('Steel', (0.55, 0.57, 0.6), 0.32, 0.9)
    M['Hydrant'] = mat('Hydrant', (0.7, 0.05, 0.03), 0.45, 0.3)
    M['Yellow'] = mat('Yellow', (0.9, 0.62, 0.04), 0.5, 0.1)
    M['Reflective'] = mat('Reflective', (0.92, 0.92, 0.9), 0.3, 0.1)
    M['Orange'] = mat('Orange', (0.95, 0.28, 0.02), 0.55, 0.0)
    M['Concrete'] = mat('Concrete', (0.55, 0.55, 0.53), 0.92, 0.0)
    M['SignBlue'] = mat('SignBlue', (0.04, 0.2, 0.5), 0.45, 0.2)
    M['SignWhite'] = mat('SignWhite', (0.9, 0.92, 0.94), 0.45, 0.1)
    M['SignYellow'] = mat('SignYellow', (0.95, 0.72, 0.05), 0.45, 0.1)
    M['SignRed'] = mat('SignRed', (0.75, 0.05, 0.04), 0.45, 0.1)
    M['Frame'] = mat('Frame', (0.07, 0.075, 0.085), 0.4, 0.75)
    M['GlassDark'] = mat('GlassDark', (0.03, 0.05, 0.075), 0.06, 0.1)
    M['ShopGlow'] = mat('ShopGlow', (1.0, 0.8, 0.5), 0.5, 0.0, emit=(1.0, 0.8, 0.5, 1.0))
    M['Awning'] = mat('Awning', (1.0, 1.0, 1.0), 0.8, 0.0)
    M['Plaster'] = mat('Plaster', (0.78, 0.76, 0.72), 0.9, 0.0)
    M['Stone'] = mat('Stone', (0.5, 0.5, 0.52), 0.85, 0.0)
    M['Rail'] = mat('Rail', (0.09, 0.1, 0.11), 0.45, 0.8)
    M['AC'] = mat('AC', (0.82, 0.84, 0.86), 0.55, 0.15)
    M['ACDark'] = mat('ACDark', (0.08, 0.09, 0.1), 0.6, 0.2)
    M['Canopy'] = mat('Canopy', (1.0, 1.0, 1.0), 0.75, 0.0)
    M['Plastic'] = mat('Plastic', (0.9, 0.9, 0.92), 0.5, 0.0)
    M['Cushion'] = mat('Cushion', (0.95, 0.95, 0.95), 0.8, 0.0)
    M['Tank'] = mat('Tank', (0.36, 0.22, 0.13), 0.75, 0.0)
    M['Pipe'] = mat('Pipe', (0.35, 0.37, 0.4), 0.45, 0.7)
    M['Bark'] = mat('Bark', (0.2, 0.13, 0.085), 0.92, 0.0)
    M['PalmBark'] = mat('PalmBark', (0.36, 0.28, 0.2), 0.9, 0.0)
    M['LeafA'] = mat('LeafA', (0.12, 0.44, 0.18), 0.8, 0.0)
    M['LeafB'] = mat('LeafB', (0.16, 0.5, 0.2), 0.8, 0.0)
    M['LeafC'] = mat('LeafC', (0.07, 0.32, 0.15), 0.8, 0.0)
    M['PalmLeaf'] = mat('PalmLeaf', (0.12, 0.45, 0.14), 0.7, 0.0); M['PalmLeaf'].use_backface_culling = False
    M['PalmLeafD'] = mat('PalmLeafD', (0.07, 0.3, 0.1), 0.7, 0.0); M['PalmLeafD'].use_backface_culling = False
    M['Coconut'] = mat('Coconut', (0.16, 0.2, 0.06), 0.6, 0.0)
    return M

# ------------------------------------------------------------------ street props
def prop_lamp(M):
    parts = []
    parts.append(box('Plate', 0.5, 0.05, 0.5, 0, 0.025, 0, M['Pole'], bevel=0.01))
    for sx in (-1, 1):
        for sz in (-1, 1): parts.append(cyl('Bolt', 0.02, 0.02, 0.05, sx * 0.19, 0.07, sz * 0.19, axis='y', seg=6, material=M['Bolt']))
    parts.append(revolve_y('Collar', M['Pole'], [(0.22, 0.05), (0.22, 0.22), (0.17, 0.3), (0.15, 0.55), (0.15, 0.62), (0.13, 0.64)], 8))
    parts.append(revolve_y('Shaft', M['Pole'], [(0.13, 0.62), (0.115, 3.0), (0.095, 6.0), (0.085, 7.7)], 14))
    d = Vector((-1, 0, -1)).normalized()
    pts = []
    for i in range(7):   # curved arm swept up and out
        t = i / 6; r = 1.41 * t; y = 7.7 + 0.35 * math.sin(t * math.pi * 0.62) ; pts.append((d.x * r, y, d.z * r))
    for a, b in zip(pts[:-1], pts[1:]): parts.append(tube('Arm', M['Pole'], a, b, 0.075, 0.065, 10))
    parts.append(revolve_y('ArmJoint', M['Pole'], [(0.11, 7.62), (0.11, 7.86), (0.085, 7.9)], 10))
    # luminaire housing: long axis along the arm, swept slightly up at the back
    hx, hz = d.x * 1.3, d.z * 1.3; hy = 7.9
    body = box('Housing', 1.05, 0.13, 0.42, hx, hy, hz, M['Housing'], bevel=0.05)
    pivot = P(hx, hy, hz); R = Matrix.Rotation(math.radians(-45 + 180 - 180), 4, 'Z')
    ang = math.atan2(d.x, d.z)   # yaw so the local X axis points along... local long axis = X
    R = Matrix.Rotation(math.radians(135) * 1.0, 4, 'Z')
    body.data.transform(Matrix.Translation(-pivot)); body.data.transform(R); body.data.transform(Matrix.Translation(pivot)); parts.append(body)
    lens = box('LensRim', 0.86, 0.02, 0.3, hx, hy - 0.075, hz, M['Black'], bevel=0.006); lens.data.transform(Matrix.Translation(-pivot)); lens.data.transform(R); lens.data.transform(Matrix.Translation(pivot)); parts.append(lens)
    cap = box('Cap', 0.4, 0.05, 0.3, hx + d.x * 0.45, hy + 0.08, hz + d.z * 0.45, M['Pole'], bevel=0.02); cap.data.transform(Matrix.Translation(-pivot)); cap.data.transform(R); cap.data.transform(Matrix.Translation(pivot)); parts.append(cap)
    return parts

def prop_signal(M):
    parts = []
    parts.append(box('Plate', 0.44, 0.05, 0.44, 0, 0.025, 0, M['Pole'], bevel=0.01))
    parts.append(revolve_y('Collar', M['Pole'], [(0.19, 0.05), (0.19, 0.18), (0.13, 0.26), (0.12, 0.7)], 10))
    parts.append(revolve_y('Shaft', M['Pole'], [(0.12, 0.7), (0.105, 3.0), (0.09, 5.8)], 12))
    d = Vector((-1, 0, 1)).normalized(); tip = (-2.0, 5.5, 2.0)
    pts = []
    for i in range(7):
        t = i / 6; r = 2.83 * t; pts.append((d.x * r, 5.74, d.z * r))
    for a, b in zip(pts[:-1], pts[1:]): parts.append(tube('Arm', M['Pole'], a, b, 0.065, 0.055, 9))
    # signal head (0.34 x 1.0 x 0.34) at the arm tip with visors on all four sides
    parts.append(box('Head', 0.34, 1.0, 0.34, -2.0, 5.1, 2.0, M['Black'], bevel=0.035))
    parts.append(box('Cap', 0.4, 0.05, 0.4, -2.0, 5.64, 2.0, M['Black'], bevel=0.015))
    parts.append(box('Hanger', 0.1, 0.12, 0.1, -2.0, 5.69, 2.0, M['Pole'], bevel=0.02))
    for slot in range(3):
        y = 4.8 + slot * 0.3
        for (ox, oz, sx, sz) in ((0.205, 0, 0.1, 0.26), (-0.205, 0, 0.1, 0.26), (0, 0.205, 0.26, 0.1), (0, -0.205, 0.26, 0.1)):
            parts.append(box('Visor', sx, 0.025, sz, -2.0 + ox, y + 0.14, 2.0 + oz, M['Black'], bevel=0.008))
    # pedestrian push button + box
    parts.append(box('Button', 0.1, 0.16, 0.1, 0.0, 1.15, 0.13, M['Yellow'], bevel=0.02))
    parts.append(box('ControlBox', 0.22, 0.4, 0.14, 0.0, 2.2, 0.17, M['Housing'], bevel=0.02))
    parts.append(tube('Band', M['Steel'], (0, 2.2, 0), (0, 2.21, 0), 0.14, 0.14, 12))
    return parts

def prop_bench(M):
    parts = []
    for i in range(4): parts.append(box('Slat', 1.8, 0.04, 0.095, 0, 0.45, 0.2 - i * 0.115, M['Wood'], bevel=0.012))
    for i in range(3):
        y = 0.62 + i * 0.12; parts.append(box('BackSlat', 1.8, 0.1, 0.035, 0, y, -0.2 - (i * 0.02), M['Wood'], bevel=0.01, rot=(-12, 0, 0)))
    for sx in (-1, 1):
        x = sx * 0.82
        parts.append(box('Leg', 0.07, 0.45, 0.42, x, 0.225, 0.0, M['CastIron'], bevel=0.018))
        parts.append(box('Foot', 0.12, 0.04, 0.5, x, 0.02, 0.0, M['CastIron'], bevel=0.012))
        parts.append(box('Arm', 0.07, 0.05, 0.5, x, 0.68, 0.0, M['CastIron'], bevel=0.018))
        parts.append(box('ArmPost', 0.06, 0.24, 0.06, x, 0.56, 0.2, M['CastIron'], bevel=0.015))
        parts.append(box('BackPost', 0.06, 0.5, 0.06, x, 0.7, -0.24, M['CastIron'], bevel=0.015, rot=(-12, 0, 0)))
    parts.append(box('Brace', 1.7, 0.04, 0.04, 0, 0.2, 0.0, M['CastIron'], bevel=0.01))
    return parts

def prop_bin(M):
    parts = []
    parts.append(revolve_y('Body', M['BinGreen'], [(0.3, 0.0), (0.34, 0.05), (0.375, 0.9), (0.39, 0.93)], 20, close=True))
    parts.append(revolve_y('Band', M['BinBand'], [(0.372, 0.55), (0.375, 0.9 - 0.2), (0.378, 0.62)], 20, close=False))
    parts.append(revolve_y('Rim', M['Steel'], [(0.4, 0.88), (0.41, 0.94), (0.36, 0.97)], 20, close=False))
    parts.append(revolve_y('Lid', M['Steel'], [(0.38, 0.95), (0.33, 1.04), (0.12, 1.08), (0.0, 1.07)], 20))
    parts.append(revolve_y('Hole', M['Black'], [(0.2, 1.045), (0.2, 1.06), (0.0, 1.06)], 16))
    parts.append(revolve_y('Foot', M['Black'], [(0.28, 0.0), (0.3, 0.06)], 14, close=False))
    for sx in (-1, 1): parts.append(box('Hinge', 0.04, 0.06, 0.03, sx * 0.06, 0.92, -0.39, M['Steel'], bevel=0.008))
    return parts

def prop_hydrant(M):
    parts = []
    parts.append(revolve_y('Base', M['Hydrant'], [(0.2, 0.0), (0.2, 0.08), (0.15, 0.14)], 14))
    parts.append(revolve_y('Body', M['Hydrant'], [(0.15, 0.14), (0.155, 0.5), (0.17, 0.52), (0.17, 0.56), (0.15, 0.58)], 14, close=False))
    parts.append(revolve_y('Dome', M['Hydrant'], [(0.15, 0.58), (0.14, 0.62), (0.1, 0.68), (0.04, 0.7), (0.0, 0.71)], 14))
    parts.append(revolve_y('Nut', M['Steel'], [(0.05, 0.71), (0.05, 0.76), (0.0, 0.76)], 6))
    for sx in (-1, 1):
        parts.append(cyl('Outlet', 0.07, 0.07, 0.16, sx * 0.2, 0.4, 0.0, axis='x', seg=12, material=M['Hydrant']))
        parts.append(cyl('Cap', 0.085, 0.085, 0.04, sx * 0.3, 0.4, 0.0, axis='x', seg=12, material=M['Steel']))
    parts.append(cyl('Front', 0.09, 0.09, 0.14, 0.0, 0.32, 0.2, axis='z', seg=12, material=M['Hydrant']))
    parts.append(cyl('FrontCap', 0.1, 0.1, 0.03, 0.0, 0.32, 0.29, axis='z', seg=12, material=M['Steel']))
    return parts

def prop_bollard(M):
    parts = []
    parts.append(revolve_y('Body', M['Yellow'], [(0.13, 0.0), (0.115, 0.04), (0.11, 0.78), (0.1, 0.82), (0.07, 0.86), (0.0, 0.87)], 14))
    parts.append(revolve_y('Band', M['Black'], [(0.112, 0.48), (0.113, 0.6)], 14, close=False))
    parts.append(revolve_y('Reflect', M['Reflective'], [(0.1125, 0.7), (0.1125, 0.76)], 14, close=False))
    parts.append(revolve_y('Ring', M['Black'], [(0.14, 0.0), (0.135, 0.05)], 14, close=False))
    return parts

def prop_cone(M):
    parts = []
    parts.append(box('Base', 0.5, 0.045, 0.5, 0, 0.0225, 0, M['Black'], bevel=0.015))
    parts.append(revolve_y('Cone', M['Orange'], [(0.17, 0.045), (0.13, 0.3), (0.08, 0.58), (0.045, 0.7), (0.0, 0.7)], 14, close=True))
    parts.append(revolve_y('StripeA', M['Reflective'], [(0.1385, 0.3), (0.1, 0.43)], 14, close=False))
    parts.append(revolve_y('StripeB', M['Reflective'], [(0.0945, 0.45), (0.065, 0.54)], 14, close=False))
    return parts

def prop_jersey(M):
    # 3 m long barrier along Z, profile in X-Y
    prof = [(-0.3, 0.0), (0.3, 0.0), (0.3, 0.1), (0.14, 0.42), (0.1, 0.9), (-0.1, 0.9), (-0.14, 0.42), (-0.3, 0.1)]
    bm = bmesh.new(); z0, z1 = -1.5, 1.5
    a = [bm.verts.new(P(x, y, z0)) for x, y in prof]; b = [bm.verts.new(P(x, y, z1)) for x, y in prof]
    n = len(prof)
    for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(a[::-1]); bm.faces.new(b)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('Jersey'); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new('Jersey', me); bpy.context.collection.objects.link(ob); ob.data.materials.append(M['Concrete'])
    add_bevel(ob, 0.03, 2); parts = [ob]
    parts.append(box('Stripe', 0.26, 0.1, 3.02, 0, 0.84, 0, M['Yellow'], bevel=0.015))
    for z in (-1.0, 0.0, 1.0): parts.append(box('Lift', 0.16, 0.12, 0.1, 0, 0.9, z, M['Steel'], bevel=0.02))
    for z in (-0.75, 0.75):
        parts.append(box('Reflect', 0.012, 0.12, 0.3, 0.145, 0.62, z, M['Reflective'], bevel=0.003, rot=(0, 0, 0)))
        parts.append(box('Reflect', 0.012, 0.12, 0.3, -0.145, 0.62, z, M['Reflective'], bevel=0.003))
    return parts

def prop_signpost(M):
    parts = []
    parts.append(revolve_y('Pole', M['Steel'], [(0.05, 0.0), (0.045, 2.6), (0.0, 2.62)], 10))
    parts.append(revolve_y('Base', M['Steel'], [(0.075, 0.0), (0.075, 0.08), (0.05, 0.1)], 10, close=False))
    # street-name plate (blue with white border) and warning diamond
    parts.append(box('NameFrame', 0.7, 0.34, 0.025, 0, 2.2, -0.012, M['SignWhite'], bevel=0.01))
    parts.append(box('NameBlue', 0.64, 0.28, 0.02, 0, 2.2, 0.0, M['SignBlue'], bevel=0.006))
    parts.append(box('NameLine', 0.5, 0.045, 0.024, 0, 2.2, 0.012, M['SignWhite'], bevel=0.003))
    d = box('WarnBack', 0.56, 0.56, 0.02, 0, 1.72, -0.01, M['SignWhite'], bevel=0.008, rot=(0, 0, 45)); parts.append(d)
    parts.append(box('Warn', 0.5, 0.5, 0.02, 0, 1.72, 0.0, M['SignYellow'], bevel=0.008, rot=(0, 0, 45)))
    parts.append(box('WarnMark', 0.06, 0.24, 0.024, 0, 1.76, 0.012, M['Black'], bevel=0.004))
    parts.append(box('WarnDot', 0.06, 0.06, 0.024, 0, 1.6, 0.012, M['Black'], bevel=0.004))
    for y in (2.2, 1.72): parts.append(box('Clamp', 0.1, 0.03, 0.06, 0, y, -0.03, M['Steel'], bevel=0.008))
    return parts

# ------------------------------------------------------------------ facade modules
def prop_shopfront(M):
    """4.0 m wide shopfront module, front faces +Z, back plane at z=0, 4.4 m high (stops under the sign band)."""
    parts = []
    W = 4.0; D = 0.45
    parts.append(box('Kick', W - 0.4, 0.5, 0.12, 0, 0.25, 0.3, M['Stone'], bevel=0.0))
    for sx in (-1, 1): parts.append(box('Pilaster', 0.22, 4.4, 0.34, sx * (W / 2 - 0.11), 2.2, 0.17, M['Plaster'], bevel=0.02))
    parts.append(box('Lintel', W, 0.34, 0.4, 0, 4.23, 0.2, M['Plaster'], bevel=0.03))
    parts.append(box('Cornice', W + 0.1, 0.1, 0.5, 0, 4.4, 0.25, M['Plaster'], bevel=0.02))
    # frame, glass, glowing interior
    parts.append(box('FrameTop', W - 0.44, 0.1, 0.16, 0, 3.55, 0.2, M['Frame'], bevel=0.0))
    parts.append(box('FrameBot', W - 0.44, 0.1, 0.16, 0, 0.62, 0.2, M['Frame'], bevel=0.0))
    parts.append(box('Glow', W - 0.5, 2.8, 0.02, 0, 2.1, 0.06, M['ShopGlow'], bevel=0.0))
    for x in (-0.95, 0.95): parts.append(box('Mullion', 0.07, 2.95, 0.12, x, 2.1, 0.22, M['Frame'], bevel=0.0))
    # interior silhouettes read as depth through the glowing pane: shelves, counter, ceiling strip
    parts.append(box('Counter', 1.5, 1.0, 0.35, -0.8, 0.55, 0.14, M['Frame'], bevel=0.0))
    for i in range(3): parts.append(box('Shelf', 1.0, 0.04, 0.18, -1.2, 1.5 + i * 0.5, 0.11, M['Frame'], bevel=0.0))
    parts.append(box('Back', 0.05, 2.2, 0.16, -1.72, 1.9, 0.1, M['Frame'], bevel=0.0))
    parts.append(box('CeilStrip', W - 0.5, 0.12, 0.14, 0, 3.4, 0.08, M['Frame'], bevel=0.0))
    # door on the right
    parts.append(box('DoorFrame', 0.96, 2.3, 0.14, 1.28, 1.25, 0.21, M['Frame'], bevel=0.0))
    parts.append(box('DoorGlow', 0.78, 2.1, 0.02, 1.28, 1.2, 0.285, M['ShopGlow'], bevel=0.0))
    parts.append(box('DoorBar', 0.78, 0.06, 0.04, 1.28, 1.2, 0.3, M['Frame'], bevel=0.0))
    parts.append(box('DoorHandle', 0.03, 0.4, 0.05, 0.94, 1.1, 0.33, M['Steel'], bevel=0.01))
    parts.append(box('Step', 1.2, 0.08, 0.36, 1.28, 0.04, 0.38, M['Stone'], bevel=0.0))
    # awning: striped fabric (alternating vertex-colour stripes written below)
    return parts

def prop_awning(M):
    parts = [awning(M, 3.8, 0.95, 3.5, 0.28, 12)]
    parts.append(box('AwningEdge', 3.8, 0.05, 0.03, 0, 3.17, 1.2, M['Awning'], bevel=0.008))
    for sx in (-1, 1): parts.append(box('Arm', 0.03, 0.03, 1.0, sx * 1.85, 3.3, 0.6, M['Frame'], bevel=0.0))
    return parts

def awning(M, width, depth, y_top, y_drop, nstripe):
    bm = bmesh.new(); col = bm.loops.layers.color.new('Stripe') if False else None
    sw = width / nstripe; faces = []
    for i in range(nstripe):
        x0 = -width / 2 + i * sw; x1 = x0 + sw
        v = [bm.verts.new(P(x0, y_top, 0.1)), bm.verts.new(P(x1, y_top, 0.1)), bm.verts.new(P(x1, y_top - y_drop, 0.1 + depth)), bm.verts.new(P(x0, y_top - y_drop, 0.1 + depth))]
        f = bm.faces.new(v); f.material_index = 0; faces.append((f, i))
        # scalloped valance
        v2 = [bm.verts.new(P(x0, y_top - y_drop, 0.1 + depth)), bm.verts.new(P(x1, y_top - y_drop, 0.1 + depth)), bm.verts.new(P(x1, y_top - y_drop - 0.16, 0.1 + depth + 0.02)), bm.verts.new(P(x0, y_top - y_drop - 0.16, 0.1 + depth + 0.02))]
        f2 = bm.faces.new(v2); faces.append((f2, i))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('Awning'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('Awning', me); bpy.context.collection.objects.link(ob); ob.data.materials.append(M['Awning'])
    for p in me.polygons: p.use_smooth = False
    attr = me.color_attributes.new('Stripe', 'FLOAT_COLOR', 'CORNER')
    for pi, p in enumerate(me.polygons):
        stripe = (pi // 2) % 2; v = 1.0 if stripe == 0 else 0.22
        for li in p.loop_indices: attr.data[li].color = (v, v, v, 1.0)
    me.color_attributes.active_color = attr
    solidify(ob, 0.012, 0.0)
    return ob

def prop_balcony(M):
    """2.0 m wide balcony module along X: slab with drip edge, railing with posts, glass-less bars; front +Z, back plane z=0."""
    parts = []
    parts.append(box('Slab', 2.0, 0.14, 1.2, 0, 0.07, 0.6, M['Stone'], bevel=0.02))
    parts.append(box('Edge', 2.04, 0.04, 0.04, 0, 0.0, 1.2, M['Stone'], bevel=0.008))
    parts.append(box('TopRail', 2.0, 0.05, 0.05, 0, 1.05, 1.17, M['Rail'], bevel=0.012))
    parts.append(box('BotRail', 2.0, 0.04, 0.04, 0, 0.2, 1.17, M['Rail'], bevel=0.01))
    for sx in (-1, 1): parts.append(box('SideTop', 0.05, 0.05, 1.12, sx * 0.975, 1.05, 0.62, M['Rail'], bevel=0.012)); 
    for i in range(11): parts.append(box('Bar', 0.022, 0.84, 0.022, -0.95 + i * 0.19, 0.62, 1.17, M['Rail'], bevel=0.004))
    for sx in (-1, 1): 
        for z in (0.1, 1.17): parts.append(box('Post', 0.06, 1.0, 0.06, sx * 0.975, 0.62, z, M['Rail'], bevel=0.012))
    parts.append(box('DoorFrame', 1.1, 2.1, 0.08, 0.0, 1.2, 0.04, M['Frame'], bevel=0.01))
    parts.append(box('DoorGlass', 0.96, 1.95, 0.03, 0.0, 1.2, 0.07, M['GlassDark'], bevel=0.0))
    return parts

def prop_acunit(M):
    """wall-mounted split AC condenser 1.0 x 0.7 x 0.4 (front +Z) with fan grille, side louvres and brackets"""
    parts = []
    parts.append(box('Case', 1.0, 0.7, 0.36, 0, 0.45, 0.22, M['AC'], bevel=0.035))
    parts.append(box('Face', 0.82, 0.54, 0.02, 0, 0.45, 0.405, M['ACDark'], bevel=0.01))
    parts.append(revolve_y('FanRing', M['AC'], [(0.2, 0.0), (0.2, 0.02)], 20, close=False))
    ring = cyl('Fan', 0.21, 0.21, 0.03, 0.0, 0.45, 0.425, axis='z', seg=24, material=M['AC'], bevel=0.006); parts.append(ring)
    for i in range(6):
        a = i / 6 * math.pi
        parts.append(box('Blade', 0.38, 0.022, 0.012, 0.0, 0.45, 0.442, M['ACDark'], bevel=0.003, rot=(0, 0, math.degrees(a))))
    for i in range(8): parts.append(box('Louver', 0.01, 0.5, 0.2, -0.505 + 0.0, 0.45, 0.22, M['ACDark'], bevel=0.002)) if i == 0 else None
    for sx in (-1, 1):
        parts.append(box('Bracket', 0.05, 0.3, 0.2, sx * 0.4, 0.1, 0.1, M['Rail'], bevel=0.01))
        parts.append(box('Brace', 0.04, 0.04, 0.3, sx * 0.4, 0.04, 0.2, M['Rail'], bevel=0.008))
    parts.append(tube('Pipe', M['Pipe'], (0.3, 0.2, 0.05), (0.3, -0.35, 0.04), 0.022, 0.022, 8))
    return parts

def prop_hvac(M):
    """rooftop air-handling unit 2.2 x 1.2 x 1.5 with fan cowl, louvres, duct and pipe"""
    parts = []
    parts.append(box('Plinth', 2.3, 0.15, 1.3, 0, 0.075, 0, M['Stone'], bevel=0.02))
    parts.append(box('Case', 2.2, 1.1, 1.2, 0, 0.7, 0, M['AC'], bevel=0.04))
    for i in range(7): parts.append(box('Louver', 0.03, 0.7, 1.0, 1.105, 0.62, 0.0, M['ACDark'], bevel=0.004)) if i == 0 else None
    for i in range(7): parts.append(box('LouverBar', 0.02, 0.04, 1.0, 1.108, 0.36 + i * 0.1, 0.0, M['AC'], bevel=0.004))
    parts.append(revolve_y('Cowl', M['AC'], [(0.5, 1.25), (0.5, 1.4), (0.4, 1.55), (0.3, 1.6)], 18, cx=-0.5, cz=0.0, close=False))
    parts.append(revolve_y('Grille', M['ACDark'], [(0.3, 1.6), (0.3, 1.62), (0.0, 1.62)], 18, cx=-0.5, cz=0.0))
    parts.append(box('Duct', 0.5, 0.5, 1.6, 0.4, 0.55, -1.3, M['Pipe'], bevel=0.03))
    parts.append(tube('Pipe', M['Pipe'], (-1.1, 0.2, 0.5), (-1.5, 0.2, 0.5), 0.05, 0.05, 10)); parts.append(tube('PipeUp', M['Pipe'], (-1.5, 0.2, 0.5), (-1.5, 1.2, 0.5), 0.05, 0.05, 10))
    return parts

def prop_tank(M):
    """rooftop water tank on steel legs (conical lid, hoop bands, ladder)"""
    parts = []
    for ang in range(6):
        a = ang / 6 * 2 * math.pi; x, z = 0.95 * math.cos(a), 0.95 * math.sin(a)
        parts.append(tube('Leg', M['Pipe'], (x, 0.0, z), (x * 0.9, 1.6, z * 0.9), 0.05, 0.045, 8))
    parts.append(revolve_y('Deck', M['Pipe'], [(1.1, 1.58), (1.1, 1.64), (0.0, 1.64)], 16))
    parts.append(revolve_y('Barrel', M['Tank'], [(1.18, 1.64), (1.2, 2.2), (1.2, 3.4), (1.18, 3.9)], 24, close=False))
    for y in (1.9, 2.8, 3.6): parts.append(revolve_y('Hoop', M['Pipe'], [(1.215, y), (1.215, y + 0.07)], 24, close=False))
    parts.append(revolve_y('Lid', M['Pipe'], [(1.24, 3.88), (1.0, 4.1), (0.5, 4.45), (0.0, 4.6)], 24))
    parts.append(box('Ladder', 0.5, 3.2, 0.06, 0, 1.6, 1.28, M['Pipe'], bevel=0.01))
    return parts

# ------------------------------------------------------------------ beach props
def prop_umbrella(M):
    parts = []
    parts.append(tube('Pole', M['Steel'], (0, 0.0, 0), (0, 2.5, 0), 0.03, 0.025, 8))
    parts.append(tube('Spike', M['Steel'], (0, -0.4, 0), (0, 0.0, 0), 0.005, 0.03, 8))
    seg = 12; bm = bmesh.new()
    for i in range(seg):
        a0 = 2 * math.pi * i / seg; a1 = 2 * math.pi * (i + 1) / seg
        def pt(r, a, y): return bm.verts.new(P(r * math.cos(a), y, r * math.sin(a)))
        top = pt(0.0, 0, 2.72); m0 = pt(0.9, a0, 2.6); m1 = pt(0.9, a1, 2.6); e0 = pt(1.45, a0, 2.3); e1 = pt(1.45, a1, 2.3)
        bm.faces.new((top, m1, m0)); bm.faces.new((m0, m1, e1, e0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('Canopy'); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new('Canopy', me); bpy.context.collection.objects.link(ob); ob.data.materials.append(M['Canopy'])
    for p in me.polygons: p.use_smooth = False
    attr = me.color_attributes.new('Stripe', 'FLOAT_COLOR', 'CORNER')
    for pi, p in enumerate(me.polygons):
        sec = pi // 2; v = 1.0 if sec % 2 == 0 else 0.2
        for li in p.loop_indices: attr.data[li].color = (v, v, v, 1.0)
    me.color_attributes.active_color = attr; solidify(ob, 0.01, 0.0); parts.append(ob)
    parts.append(revolve_y('Finial', M['Steel'], [(0.04, 2.7), (0.0, 2.8)], 8))
    return parts

def prop_lounger(M):
    parts = []
    parts.append(box('Frame', 0.6, 0.04, 1.7, 0, 0.28, 0.0, M['Steel'], bevel=0.01))
    for sx in (-1, 1):
        parts.append(box('LegF', 0.04, 0.28, 0.04, sx * 0.28, 0.14, 0.7, M['Steel'], bevel=0.008)); parts.append(box('LegB', 0.04, 0.28, 0.04, sx * 0.28, 0.14, -0.7, M['Steel'], bevel=0.008))
        parts.append(box('Rail', 0.04, 0.04, 1.7, sx * 0.3, 0.3, 0.0, M['Steel'], bevel=0.01))
    parts.append(box('Seat', 0.56, 0.08, 1.0, 0, 0.34, -0.3, M['Cushion'], bevel=0.035))
    parts.append(box('Back', 0.56, 0.08, 0.75, 0, 0.62, 0.62, M['Cushion'], bevel=0.035, rot=(-38, 0, 0)))
    parts.append(box('Prop', 0.04, 0.5, 0.04, 0, 0.35, 0.95, M['Steel'], bevel=0.008, rot=(-38, 0, 0)))
    return parts

def blob(name, mat_, c, r, sq=(1.0, 0.82, 1.0), noise=0.4, seed=0, flat=True):
    """ragged leaf mass: displaced ico-sphere (sub 2 near, sub 1 far), game-space centre c, radius r"""
    rng = random.Random(seed); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2 if LOD == 0 else 1, radius=1.0)
    for v in bm.verts:
        n = v.co.normalized(); k = 1 + noise * (math.sin(n.x * 5.3 + seed) * math.cos(n.y * 4.1 + seed * 2.0) * 0.7 + (rng.random() - 0.5) * 0.9) - 0.12 * max(0.0, -n.z)
        v.co = P(c[0] + n.x * r * sq[0] * k, c[1] + n.z * r * sq[1] * k, c[2] - n.y * r * sq[2] * k)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); ob.data.materials.append(mat_)
    for p in me.polygons: p.use_smooth = not flat
    return ob

def prop_tree(M):
    parts = [revolve_y('Trunk', M['Bark'], [(0.46, 0.0), (0.36, 0.25), (0.27, 0.8), (0.23, 1.8), (0.21, 2.8), (0.18, 3.5)], 8)]
    for i, (dx, dz) in enumerate(((0.9, 0.35), (-0.8, 0.45), (0.1, -1.0))):
        parts.append(tube('Branch', M['Bark'], (0, 3.0, 0), (dx * 1.3, 4.5, dz * 1.3), 0.12, 0.06, 6))
    for i in range(5):
        a = i * 1.257 + 0.3; parts.append(tube('Root', M['Bark'], (math.cos(a) * 0.15, 0.55, math.sin(a) * 0.15), (math.cos(a) * 0.7, 0.0, math.sin(a) * 0.7), 0.1, 0.04, 5))
    for i in range(4):
        a = i * 1.6; parts.append(tube('Twig', M['Bark'], (0, 4.2, 0), (math.cos(a) * 1.7, 5.3 + 0.2 * i, math.sin(a) * 1.7), 0.05, 0.025, 5))
    clumps = [(0, 5.8, 0, 1.55), (1.6, 4.9, 0.6, 1.2), (-1.5, 5.1, -0.6, 1.3), (0.3, 7.0, -0.2, 1.1), (-0.6, 4.7, 1.6, 1.05), (0.9, 5.3, -1.6, 1.05), (-2.0, 6.0, 0.9, 1.0), (2.0, 6.2, -0.5, 0.95),
              (-0.2, 6.4, 1.3, 0.95), (0.8, 6.6, 0.9, 0.9), (-1.0, 6.7, -1.1, 0.95), (1.1, 4.4, -0.2, 0.85)]
    if LOD: clumps = [(0, 5.8, 0, 1.9), (1.6, 4.9, 0.6, 1.4), (-1.5, 5.1, -0.6, 1.5), (0.3, 7.0, -0.2, 1.3), (-0.6, 4.7, 1.6, 1.2), (1.1, 6.3, 0.6, 1.2)]
    for i, (x, y, z, r) in enumerate(clumps):
        parts.append(blob('Leaves', M['LeafA'], (x, y, z), r, seed=i * 3 + 1))
    return parts

def frond(M, base, yaw, droop, L, n_leaf, name='Frond'):
    """palm frond: curved rachis (thin ribbon) + paired drooping leaflets (single triangles), game space"""
    bm = bmesh.new(); dx, dz = math.cos(yaw), math.sin(yaw); sx, sz = -dz, dx; pts = []
    N = 8 if LOD == 0 else 5
    for k in range(N + 1):
        t = k / N; pts.append((base[0] + dx * L * t, base[1] + L * (0.55 * math.sin(math.pi * min(1.0, t * 0.9)) * (1 - droop) - droop * t * t * 0.9), base[2] + dz * L * t))
    for k in range(N):
        a, b = pts[k], pts[k + 1]; w0 = 0.045 * (1 - k / N) + 0.01; w1 = 0.045 * (1 - (k + 1) / N) + 0.01
        v0 = bm.verts.new(P(a[0] + sx * w0, a[1], a[2] + sz * w0)); v1 = bm.verts.new(P(a[0] - sx * w0, a[1], a[2] - sz * w0))
        v2 = bm.verts.new(P(b[0] - sx * w1, b[1], b[2] - sz * w1)); v3 = bm.verts.new(P(b[0] + sx * w1, b[1], b[2] + sz * w1))
        bm.faces.new((v0, v1, v2, v3))
    for k in range(1, n_leaf + 1):
        t = 0.12 + 0.86 * k / n_leaf; i0 = min(N - 1, int(t * N)); f = t * N - i0; a, b = pts[i0], pts[i0 + 1]
        c = tuple(a[j] + (b[j] - a[j]) * f for j in range(3)); ln = L * 0.42 * (1 - 0.6 * t) * (0.6 + 0.4 * math.sin(math.pi * min(1.0, t * 1.15)))
        for sg in (-1, 1):
            tip = (c[0] + sx * sg * ln + dx * ln * 0.38, c[1] - ln * (0.45 + 0.35 * t), c[2] + sz * sg * ln + dz * ln * 0.38)
            r0 = bm.verts.new(P(*c)); r1 = bm.verts.new(P(c[0] + dx * 0.2, c[1], c[2] + dz * 0.2)); r2 = bm.verts.new(P(*tip))
            bm.faces.new((r0, r1, r2) if sg > 0 else (r0, r2, r1))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    ob.data.materials.append(M['PalmLeaf'])
    for p in me.polygons: p.use_smooth = True
    return ob

def prop_palm(M):
    parts = []; lean = (0.7, 0.35); n = 9 if LOD == 0 else 5; top = 6.6; prev = (0.0, 0.0, 0.0); pts = [prev]
    for k in range(1, n + 1):
        t = k / n; pts.append((lean[0] * t * t * 1.4, top * t, lean[1] * t * t * 1.4))
    for k in range(n):
        r0 = 0.24 - 0.09 * k / n; r1 = 0.24 - 0.09 * (k + 1) / n
        parts.append(tube('Trunk', M['PalmBark'], pts[k], pts[k + 1], r0 * (1.25 if k == 0 else 1.0), r1, 8))
        if LOD == 0 and k > 0: parts.append(tube('Ring', M['PalmBark'], pts[k], (pts[k][0], pts[k][1] + 0.04, pts[k][2]), r0 * 1.14, r0 * 1.14, 8))
    crown = pts[-1]; nf = 14 if LOD == 0 else 9
    for i in range(nf):
        yaw = i * (2 * math.pi / nf) + 0.25 * math.sin(i * 2.1); parts.append(frond(M, (crown[0], crown[1] + 0.05 * (i % 3), crown[2]), yaw, 0.35 + 0.35 * ((i * 5) % 7) / 6, 3.0 + 0.5 * ((i * 3) % 4) / 3, 20 if LOD == 0 else 9))
    if LOD == 0:
        for i in range(4):
            a = i * 1.7 + 0.4; parts.append(blob('Nut', M['PalmLeaf'], (crown[0] + math.cos(a) * 0.22, crown[1] - 0.2, crown[2] + math.sin(a) * 0.22), 0.12, (1, 1, 1), 0.05, i))
    return parts

PROPS = dict(tree=prop_tree, palm=prop_palm, awning=prop_awning, lamp=prop_lamp, signal=prop_signal, bench=prop_bench, bin=prop_bin, hydrant=prop_hydrant, bollard=prop_bollard, cone=prop_cone, jersey=prop_jersey, signpost=prop_signpost,
             shopfront=prop_shopfront, balcony=prop_balcony, acunit=prop_acunit, hvac=prop_hvac, tank=prop_tank, umbrella=prop_umbrella, lounger=prop_lounger)

def ensure_color(ob, name='Stripe'):
    me = ob.data
    if me.color_attributes.get(name) is None:
        a = me.color_attributes.new(name, 'FLOAT_COLOR', 'CORNER')
        for d in a.data: d.color = (1, 1, 1, 1)

def build_prop(name, report, out_dir, blend_dir, lod=0):
    global LOD
    LOD = lod
    try:
        reset(); M = PM(); parts = PROPS[name](M)
        if lod:
            drop = DETAIL.get(name, ())
            keep = []
            for o in parts:
                if o is None: continue
                base = o.name.split('.')[0]
                if base in drop: bpy.data.objects.remove(o, do_unlink=True)
                else: keep.append(o)
            parts = keep
            if name == 'balcony':   # solid guard panel replaces the 11 bars + posts at distance
                parts.append(box('Guard', 1.96, 0.8, 0.03, 0, 0.62, 1.17, M['Rail']))
        if name in ('awning', 'umbrella'):
            for o in parts: ensure_color(o)
        ob = join_by(parts, name if not lod else name + '_lod1')
        select_only(ob)
        wn = ob.modifiers.new('WN', 'WEIGHTED_NORMAL'); wn.keep_sharp = True; wn.weight = 50
        bpy.ops.object.modifier_apply(modifier=wn.name)
        for p in ob.data.polygons: p.use_smooth = p.use_smooth
        uv_smart(ob)
        if name not in ('awning', 'umbrella'):
            bake_vertex_ao([ob], samples=12 if not lod else 6, dist=0.8, strength=0.75)
        me = ob.data; me.calc_loop_triangles(); tris = len(me.loop_triangles)
        key = name + ('_lod1' if lod else '')
        size = export_glb(os.path.join(out_dir, f'prop_{key}.glb'), [ob])
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(blend_dir, f'prop_{key}.blend'))
        report[key] = dict(tris=tris, raw_bytes=size)
        print(key, tris, 'tris', size, 'bytes')
    finally:
        LOD = 0
