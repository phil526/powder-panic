"""POWDER PANIC: the gold coin. RUSH HOUR's coin (tools/blender/make_pickups.py in that project) with the bicycle
on each face swapped for a six-armed snowflake in the same ridged relief.

Run:  ../bvenv/bin/python tools/blender/make_coin.py [--render]
Writes /tmp/pp_coin/pp_coin.glb (object LDN_Pickup_Coin, materials LDN_MAT_CoinGold/Deep/Pale so the game's
coin tints still apply). Pack it with scripts/pack-models.sh, then copy into assets/models.
"""
import math
import os
import sys

import bpy  # noqa: I001 (bpy first: it brings bmesh in)
import bmesh
from mathutils import Vector

OUT = '/tmp/pp_coin'


def mat(name, colour, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    c = [((colour >> s) & 255) / 255 for s in (16, 8, 0)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    bsdf.inputs['Base Color'].default_value = (*c, 1)
    bsdf.inputs['Metallic'].default_value = 1.0
    bsdf.inputs['Roughness'].default_value = rough
    m.diffuse_color = (*c, 1)
    return m


def coin():
    gold = mat('LDN_MAT_CoinGold', 0xF7B81E, 0.18)
    deep = mat('LDN_MAT_CoinGoldDeep', 0xE08A0A, 0.3)
    pale = mat('LDN_MAT_CoinGoldPale', 0xFFE27A, 0.15)
    seg = 24
    # the body is RUSH HOUR's: a raised rounded rim round a very slightly domed field
    outline = [(0.0, 0.036, 1), (0.17, 0.032, 1), (0.285, 0.024, 1), (0.305, 0.03, 0), (0.325, 0.046, 0), (0.348, 0.052, 0), (0.385, 0.042, 0), (0.4, 0.018, 0), (0.4, 0.0, 0)]
    bm = bmesh.new()
    rings = {}
    for s in (1, -1):
        for i, (r, h, _) in enumerate(outline):
            if r == 0:
                rings[(s, i)] = [bm.verts.new((0, s * h, 0))]
            elif h == 0 and s == -1:
                rings[(s, i)] = rings[(1, i)]
            else:
                rings[(s, i)] = [bm.verts.new((r * math.cos(a), s * h, r * math.sin(a))) for a in (2 * math.pi * k / seg for k in range(seg))]
        for i in range(len(outline) - 1):
            a, b, m = rings[(s, i)], rings[(s, i + 1)], outline[i][2]
            for k in range(seg):
                n = (k + 1) % seg
                vs = [a[0], b[k], b[n]] if len(a) == 1 else [a[k], b[k], b[n], a[n]]
                f = bm.faces.new(vs if s == 1 else vs[::-1])
                f.material_index = m
                f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # the snowflake: ridges with a sharp crest, as the bicycle was, so each facet catches the matcap differently
    base, crest = 0.02, 0.052

    def face(s, pts):
        f = bm.faces.new([bm.verts.new((x, s * h, z)) for x, z, h in pts])
        f.normal_update()
        if f.normal.y * s < 0:
            f.normal_flip()
        f.material_index = 2
        f.smooth = False

    def tube(s, p, q, w=0.021):
        p, q = Vector(p), Vector(q)
        d = (q - p).normalized()
        n = Vector((-d.y, d.x))
        a1, a2, b1, b2, tp, tq = p - n * w, p + n * w, q - n * w, q + n * w, p - d * w, q + d * w
        P, Q = (p.x, p.y, crest), (q.x, q.y, crest)
        low = lambda v: (v.x, v.y, base)
        face(s, [low(a1), low(b1), Q, P])
        face(s, [low(b2), low(a2), P, Q])
        for u, v, top in ((a2, tp, P), (tp, a1, P), (b1, tq, Q), (tq, b2, Q)):
            face(s, [low(u), low(v), top])

    def at(r, a):
        return (r * math.cos(a), r * math.sin(a))

    for s in (1, -1):
        for i in range(6):
            a = math.pi / 2 + i * math.pi / 3           # one arm points straight up
            tube(s, (0, 0), at(0.228, a), 0.026)                # the arm
            for along, length, w in ((0.1, 0.078, 0.022), (0.165, 0.056, 0.02)):
                root = at(along, a)
                for turn in (math.pi / 3, -math.pi / 3):     # a pair of branches swept out towards the tip
                    tip = (root[0] + length * math.cos(a + turn), root[1] + length * math.sin(a + turn))
                    tube(s, root, tip, w)
            # the small hexagon round the heart of the flake
            tube(s, at(0.05, a), at(0.05, a + math.pi / 3), 0.016)

    me = bpy.data.meshes.new('LDN_Pickup_Coin')
    bm.to_mesh(me)
    bm.free()
    for m in (gold, deep, pale):
        me.materials.append(m)
    me.set_sharp_from_angle(angle=math.radians(40))
    obj = bpy.data.objects.new('LDN_Pickup_Coin', me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def render(obj, path):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'; scene.cycles.samples = 32; scene.cycles.device = 'CPU'
    scene.render.resolution_x = scene.render.resolution_y = 700
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    cam.location = (0.35, -1.6, 0.25)
    cam.rotation_euler = (math.radians(82), 0, math.radians(12))
    scene.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 4
    sun.rotation_euler = (math.radians(50), math.radians(-20), math.radians(-30))
    scene.collection.objects.link(sun)
    w = bpy.data.worlds.new('w'); w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.5, 0.6, 0.75, 1)
    scene.world = w
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = coin()
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    print(f'{obj.name}: {tris} triangles, {obj.dimensions.x:.2f} x {obj.dimensions.y:.2f} x {obj.dimensions.z:.2f} m')
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'pp_coin.glb'), export_format='GLB', use_selection=False, export_apply=True)
    if '--render' in sys.argv:
        render(obj, os.path.join(OUT, 'coin.png'))
