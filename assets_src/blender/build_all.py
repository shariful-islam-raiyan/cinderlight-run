"""Build every original Blender asset and export raw GLBs to assets_src/glb_raw/ (+ .blend sources to assets_src/blend/).
   /tmp/bpyenv/bin/python assets_src/blender/build_all.py [cars|props|all]
"""
import sys, os, time, json
sys.path.insert(0, os.path.dirname(__file__))
from car import *
import props as _props
import char as _char

HERE = os.path.dirname(os.path.abspath(__file__)); RAW = os.path.join(HERE, '..', 'glb_raw'); BLEND = os.path.join(HERE, '..', 'blend')
os.makedirs(RAW, exist_ok=True); os.makedirs(BLEND, exist_ok=True)

def tri_count(ob):
    me = ob.data; me.calc_loop_triangles(); return len(me.loop_triangles)

def decimate_copy(ob, ratio, name):
    c = ob.copy(); c.data = ob.data.copy(); c.name = name; c.data.name = name; bpy.context.collection.objects.link(c)
    select_only(c); m = c.modifiers.new('Dec', 'DECIMATE'); m.ratio = ratio; m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=m.name); c.data.validate(verbose=False); c.data.update(); return c

def make_car(kind, report):
    t0 = time.time(); reset(); M = car_materials(); C = build_car(kind, M); s = C['spec']; m = C['meta']
    shell, cabin = C['B']['shell'], C['B']['cabin']
    # bevel the shell (arch lips, sill edges) and weight normals
    add_bevel(shell, 0.011, 2, angle=38); finalize(shell, weighted=True)
    cabin_f = finalize(cabin, weighted=True)
    body = join_by([shell, cabin] + C['det'], 'Body_L0')
    select_only(body)
    wn = body.modifiers.new('WN', 'WEIGHTED_NORMAL'); wn.keep_sharp = True; wn.weight = 50
    bpy.ops.object.modifier_apply(modifier=wn.name)
    for p in body.data.polygons: p.use_smooth = True
    uv_smart(body)
    bake_vertex_ao([body], samples=12, dist=1.0, strength=0.8)
    body_l1 = decimate_copy(body, 0.16, 'Body_L1')
    keep = {'Paint', 'Accent', 'Glass', 'Trim', 'Light_Head', 'Light_Tail'}
    slots = [sl.material.name if sl.material else '' for sl in body_l1.material_slots]; trim_i = slots.index('Trim')
    for p in body_l1.data.polygons:
        if slots[p.material_index] not in keep: p.material_index = trim_i
    select_only(body_l1); bpy.ops.object.material_slot_remove_unused()
    # doors: bevel + AO-lite, origin already at the hinge
    for d in C['doors']:
        select_only(d); uv_smart(d)
        for p in d.data.polygons: p.use_smooth = True
    # wheels
    style = {'sports': 'alloy5', 'sedan': 'alloy10', 'police': 'steel', 'coupe': 'alloy5', 'van': 'steel', 'truck': 'steel', 'armored': 'steel'}[kind]
    wheels = {}
    for nm, sx in (('Wheel_P', 1), ('Wheel_N', -1)):
        root = empty(nm, (0, 0, 0))
        for lod in (0, 1):
            tire, rim = make_wheel(style, M, lod)
            if lod == 1:   # far wheels: one mesh, one material (draw-call budget): rim faces take the tyre material
                rim.data.materials.clear(); rim.data.materials.append(tire.data.materials[0]); tire = join_by([tire, rim], 'Tire'); rim = None
            for ob, part in ((tire, 'Tire'), (rim, 'Rim')):
                if ob is None: continue
                select_only(ob)
                for p in ob.data.polygons: p.use_smooth = True
                uv_smart(ob)
                ob.name = f'{part}_L{lod}'; ob.data.name = f'{nm}_{part}_L{lod}'; ob.parent = root
                if sx < 0:
                    ob.data.transform(Matrix.Diagonal((-1, 1, 1, 1))); bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()
        wheels[nm] = root
    sw = C['steer']; sw.name = 'Steering'
    for o in C['bars']: pass
    # empties
    hz = s['len'] / 2; yb = m['yb']
    empty('WheelRef', (m['W0'] - 0.09, 0.38 * s.get('ws', 1.0), s['axle']))
    pf = empty('Plate_F', (0, (0.38 if kind == 'sports' else s['lift'] + (0.2 if not s.get('boxy') else 0.15)), hz + (0.006 if kind != 'armored' else 0.11))); pr = empty('Plate_R', (0, 0.58 if kind == 'sports' else s['lift'] + (0.42 if not s.get('boxy') else 0.5), -hz - (0.008 if kind != 'armored' else 0.09)))
    # weld small objects' UVs
    for o in C['bars']:
        select_only(o); uv_smart(o)
    select_only(sw); uv_smart(sw)
    # export everything that is a game asset
    objs = [o for o in bpy.context.scene.objects]
    path = os.path.join(RAW, f'car_{kind}.glb')
    sz = export_glb(path, objs)
    tris = {o.name: tri_count(o) for o in bpy.context.scene.objects if o.type == 'MESH'}
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND, f'car_{kind}.blend'))
    report[kind] = dict(raw_bytes=sz, tris=tris, seconds=round(time.time() - t0, 1))
    print(kind, sz, 'bytes', {k: v for k, v in tris.items() if k.startswith(('Body', 'Door', 'Tire_L0', 'Rim_L0', 'Steer'))})

if __name__ == '__main__':
    what = sys.argv[-1] if sys.argv[-1] in ('cars', 'props', 'chars', 'all') else 'all'
    _rp = os.path.join(HERE, '..', 'glb_raw', 'build_report.json')
    report = json.load(open(_rp)) if os.path.exists(_rp) else {}
    if what in ('cars', 'all'):
        for k in ('sports', 'sedan', 'police', 'coupe', 'van', 'truck', 'armored'): make_car(k, report)
    if what in ('chars', 'all'):
        _char.build_char(report, RAW, BLEND)
    if what in ('props', 'all'):
        for n in _props.PROPS:
            _props.build_prop(n, report, RAW, BLEND)
            if n not in ('cone',): _props.build_prop(n, report, RAW, BLEND, lod=1)
    json.dump(report, open(os.path.join(HERE, '..', 'glb_raw', 'build_report.json'), 'w'), indent=1)
