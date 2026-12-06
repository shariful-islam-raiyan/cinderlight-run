"""Headless Cycles preview renders of the current scene (used only to eyeball assets before they go into the game)."""
import bpy, math, sys, os
from mathutils import Vector
sys.path.insert(0, os.path.dirname(__file__))
from common import *

def setup_world(sky=(0.55, 0.65, 0.8), strength=1.0):
    w = bpy.data.worlds.new('W'); w.use_nodes = True; bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (sky[0], sky[1], sky[2], 1); bg.inputs['Strength'].default_value = strength
    bpy.context.scene.world = w

def preview(outdir, name, views, res=(960, 540), samples=24, target=(0, 0.7, 0), ground=True):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = res; sc.render.image_settings.file_format = 'PNG'
    setup_world()
    sun = bpy.data.lights.new('Sun', 'SUN'); sun.energy = 4.0; so = bpy.data.objects.new('Sun', sun); bpy.context.collection.objects.link(so)
    so.rotation_euler = (math.radians(50), 0, math.radians(35))
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0)); g = bpy.context.active_object
        gm = mat('GroundPrev', (0.18, 0.18, 0.2), 0.9, 0.0); g.data.materials.append(gm)
    cam = bpy.data.cameras.new('Cam'); co = bpy.data.objects.new('Cam', cam); bpy.context.collection.objects.link(co); sc.camera = co; cam.lens = 55
    os.makedirs(outdir, exist_ok=True)
    for vn, (pos, tgt) in views.items():
        co.location = P(*pos); d = P(*tgt) - co.location; co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(outdir, f'{name}_{vn}.png'); bpy.ops.render.render(write_still=True)
