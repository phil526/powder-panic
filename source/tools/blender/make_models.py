"""Every 3D model in POWDER PANIC, built by script in Blender from Philip's ChatGPT art sheets
(art/sheets/pp_sheet_01_pema_turnaround.jpg for Pema, pp_sheet_04_obstacles.jpg for the obstacles).

    ../bvenv/bin/python tools/blender/make_models.py [--render]
    ../bvenv/bin/python tools/blender/make_models.py --everest [--render]   (0.4.0: pp_everest.glb only)

Writes assets/models/pp_kit.glb (every obstacle, the scenery and the finish arch) and
assets/models/pp_pema.glb (Pema in parts, each with its origin on its joint, so the game can pose her).
With --render it also writes art/renders/*.png, a picture of each model.

Conventions (as Rush Hour's): 1 unit = 1 metre, Z up, the FRONT of a model faces -Y here (the rider comes up
the run towards it from -Y), origin on the snow at the centre of the footprint. Flat-colour materials named
PP_MAT_*, no textures: the game bakes them into vertex colours.
"""
import math
import os
import sys
import random

import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MODELS = os.path.join(ROOT, 'assets', 'models')
RENDERS = os.path.join(ROOT, 'art', 'renders')
os.makedirs(MODELS, exist_ok=True)
RENDER = '--render' in sys.argv
rng = random.Random(7)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hexrgb(h):
    return ((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255


def mat(name, colour, rough=0.6, emit=0.0):
    full = 'PP_MAT_' + name
    m = bpy.data.materials.get(full)
    if m:
        return m
    m = bpy.data.materials.new(full)
    b = m.node_tree.nodes.get('Principled BSDF')
    rgb = hexrgb(colour)
    lin = [c ** 2.2 for c in rgb]
    b.inputs['Base Color'].default_value = (*lin, 1)
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission Color'].default_value = (*lin, 1)
        b.inputs['Emission Strength'].default_value = emit
    return m


# the palette, picked from the sheets (made after a clean start, which would otherwise delete them)
reset()
SNOW = mat('Snow', 0xf4f8ff, 0.9)
SNOW_SHADE = mat('SnowShade', 0xd8e4f6, 0.9)
ROCK = mat('Rock', 0x6d6a72, 0.85)
ROCK_DARK = mat('RockDark', 0x4d4a55, 0.85)
WOOD = mat('Wood', 0x8a5a33, 0.8)
WOOD_DARK = mat('WoodDark', 0x5e3b22, 0.8)
WOOD_END = mat('WoodEnd', 0xd2a46a, 0.8)
ICE = mat('Ice', 0x8fd3ff, 0.15)
ICE_DEEP = mat('IceDeep', 0x3f9ee8, 0.2)
ICE_LIGHT = mat('IceLight', 0xd4f1ff, 0.15)
CREVASSE = mat('Crevasse', 0x123a78, 0.5)
PINE = mat('Pine', 0x1f6b3a, 0.8)
PINE_DARK = mat('PineDark', 0x154d2b, 0.8)
BARK = mat('Bark', 0x6b4226, 0.9)
WHITE_STONE = mat('WhiteStone', 0xf1ede4, 0.7)
GOLD = mat('Gold', 0xf2b524, 0.3)
RED = mat('Red', 0xd62a2a, 0.55)
ORANGE = mat('Orange', 0xf47c1c, 0.55)
YELLOW = mat('Yellow', 0xffc928, 0.55)
GREEN = mat('Green', 0x2fae4e, 0.55)
BLUE = mat('Blue', 0x2b74d8, 0.55)
FLAG_WHITE = mat('FlagWhite', 0xf6f6f2, 0.55)
TENT = mat('Tent', 0xf2791a, 0.5)
TENT_DARK = mat('TentDark', 0xb4520e, 0.6)
YAK = mat('Yak', 0x7a4a24, 0.95)
YAK_LIGHT = mat('YakLight', 0xa8733f, 0.95)
HORN = mat('Horn', 0xf1e6cc, 0.5)
NOSE = mat('Nose', 0x3a2418, 0.7)
EYE = mat('Eye', 0x15100c, 0.3)
EYE_WHITE = mat('EyeWhite', 0xffffff, 0.3)
CRATE = mat('Crate', 0xa86a35, 0.8)
ROLL = mat('Roll', 0x3b78c7, 0.6)
ROPE = mat('Rope', 0xd8b77a, 0.9)
METAL = mat('Metal', 0x9aa3ad, 0.35)
STONE_HOUSE = mat('StoneHouse', 0xe7dccb, 0.85)
ROOF = mat('Roof', 0x7d2b22, 0.7)
WINDOW = mat('Window', 0x2f1c14, 0.6)
FRAME_BLUE = mat('FrameBlue', 0x2c8fd6, 0.6)
BANNER = mat('Banner', 0xffffff, 0.6)
# Pema
SKIN = mat('Skin', 0xc98455, 0.6)
CHEEK = mat('Cheek', 0xe06a5a, 0.6)
HAIR = mat('Hair', 0x1b1418, 0.5)
HAT_YELLOW = mat('HatYellow', 0xffc21e, 0.8)
HAT_RED = mat('HatRed', 0xd9282b, 0.8)
GOGGLE = mat('Goggle', 0xf06a14, 0.4)
LENS = mat('Lens', 0x4fa7ff, 0.08)
JACKET = mat('Jacket', 0xf57f17, 0.55)
TEAL = mat('Teal', 0x14857f, 0.6)
STRAP = mat('Strap', 0x2a2a30, 0.6)
BUCKLE = mat('Buckle', 0xf2b524, 0.4)
MITT = mat('Mitt', 0xc8202a, 0.8)
BOOT = mat('Boot', 0xf3f0ea, 0.5)
BOOT_STRAP = mat('BootStrap', 0x26262c, 0.6)
BOARD = mat('Board', 0xd0202a, 0.35)
BOARD_EDGE = mat('BoardEdge', 0x3b1216, 0.5)
MOUTH = mat('Mouth', 0x5a1a1a, 0.5)


def active():
    return bpy.context.active_object


def finish(o, m, smooth=True, bevel=0.0, subdiv=0):
    if bevel > 0:
        md = o.modifiers.new('B', 'BEVEL'); md.width = bevel; md.segments = 2
    if subdiv:
        md = o.modifiers.new('S', 'SUBSURF'); md.levels = subdiv; md.render_levels = subdiv
    bpy.context.view_layer.objects.active = o
    for md in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=md.name)
    if m is not None:
        o.data.materials.clear(); o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    return o


def apply(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o


def box(size, loc, m, bevel=0.0, rot=(0, 0, 0), subdiv=0, smooth=False):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = active(); o.scale = size; apply(o)
    return finish(o, m, smooth=smooth or subdiv > 0, bevel=bevel, subdiv=subdiv)


def ball(r, loc, m, scale=(1, 1, 1), sub=2, rot=(0, 0, 0), smooth=True):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r, location=loc, rotation=rot)
    o = active(); o.scale = scale; apply(o)
    return finish(o, m, smooth=smooth)


def uvball(r, loc, m, scale=(1, 1, 1), seg=16, rings=10, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=loc, rotation=rot)
    o = active(); o.scale = scale; apply(o)
    return finish(o, m)


def cyl(r, depth, loc, m, rot=(0, 0, 0), verts=12, r2=None, smooth=True, bevel=0.0):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot)
    return finish(active(), m, smooth=smooth, bevel=bevel)


def rough_rock(r, loc, m, scale=(1, 1, 1), seed=0, amount=0.18, sub=2):
    o = ball(r, loc, m, scale=scale, sub=sub, smooth=False)
    rr = random.Random(seed)
    c = Vector(loc)
    for v in o.data.vertices:
        d = (v.co - Vector((0, 0, 0)))
        if d.length > 0:
            v.co += d.normalized() * rr.uniform(-amount, amount) * r
    return o


def snow_cap(r, loc, scale=(1, 1, 0.45), seed=0):
    """A soft cushion of snow sitting on top of something."""
    o = ball(r, loc, SNOW, scale=scale, sub=2)
    rr = random.Random(seed)
    for v in o.data.vertices:
        if v.co.z < 0:
            v.co.z *= 0.25
        v.co.x += rr.uniform(-0.03, 0.03) * r
        v.co.y += rr.uniform(-0.03, 0.03) * r
    return o


def snow_drift(w, d, loc, h=0.12, seed=0):
    """A low pile of snow around the base of something."""
    parts = []
    rr = random.Random(seed)
    for i in range(5):
        x = loc[0] + rr.uniform(-w / 2, w / 2)
        y = loc[1] + rr.uniform(-d / 2, d / 2)
        rad = rr.uniform(0.25, 0.5) * max(0.6, min(w, d))
        parts.append(ball(rad, (x, y, loc[2]), SNOW, scale=(1, 1, h / rad), sub=2))
    return parts


def join(name, objs, origin=(0, 0, 0)):
    objs = [o for o in objs if o is not None]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = active()
    o.name = name
    o.data.name = name
    # origin at the given point (the ground centre, or a joint)
    bpy.context.scene.cursor.location = origin
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    bpy.context.scene.cursor.location = (0, 0, 0)
    return o


def flag_string(a, b, sag, colours, size=(0.34, 0.42), count=None, droop=0.0):
    """A rope from a to b with prayer flags hanging from it."""
    a = Vector(a); b = Vector(b)
    parts = []
    n = count or max(3, int((b - a).length / 0.42))
    pts = []
    segs = 16
    for i in range(segs + 1):
        t = i / segs
        p = a.lerp(b, t)
        p.z -= sag * 4 * t * (1 - t)
        pts.append(p)
    for i in range(segs):
        p, q = pts[i], pts[i + 1]
        mid = (p + q) / 2
        d = q - p
        o = cyl(0.012, d.length, mid, ROPE, verts=5, smooth=False)
        o.rotation_mode = 'QUATERNION'
        o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
        apply(o)
        parts.append(o)
    w, h = size
    for i in range(n):
        t = (i + 0.5) / n
        p = a.lerp(b, t)
        p.z -= sag * 4 * t * (1 - t)
        d = (b - a).normalized()
        o = box((w * 0.9, 0.01, h), (p.x, p.y, p.z - h / 2 - 0.02), colours[i % len(colours)])
        o.rotation_mode = 'XYZ'
        o.rotation_euler = (0.08 + droop, 0, math.atan2(d.y, d.x))
        bpy.context.view_layer.objects.active = o
        # rotate about the rope point
        o.location = (p.x, p.y, p.z - h / 2 - 0.02)
        apply(o)
        parts.append(o)
    return parts


FLAGS = [BLUE, FLAG_WHITE, RED, GREEN, YELLOW]


# ============================================================ obstacles

def make_log():
    parts = [cyl(0.3, 2.5, (0, 0, 0.3), BARK, rot=(0, math.pi / 2, 0), verts=14, bevel=0.03)]
    for s in (-1, 1):
        parts.append(cyl(0.26, 0.02, (s * 1.255, 0, 0.3), WOOD_END, rot=(0, math.pi / 2, 0), verts=14))
    parts.append(snow_cap(0.32, (0, 0, 0.5), scale=(3.6, 0.95, 0.38), seed=1))
    for x, a in ((-0.6, 0.6), (0.5, -0.5), (0.95, 0.9)):
        o = cyl(0.06, 0.5, (x, 0.05, 0.62), BARK, rot=(0.25, a, 0), verts=6)
        parts.append(o)
    parts += snow_drift(2.6, 0.6, (0, 0, 0.02), seed=2)
    return join('PP_Obstacle_Log', parts)


def make_rocks():
    parts = []
    spots = [(-0.8, 0.05, 0.36, 0.42), (-0.1, -0.05, 0.44, 0.5), (0.65, 0.1, 0.38, 0.42), (0.25, -0.3, 0.26, 0.3), (-0.5, -0.32, 0.22, 0.26)]
    for i, (x, y, r, h) in enumerate(spots):
        parts.append(rough_rock(r, (x, y, h * 0.62), ROCK if i % 2 == 0 else ROCK_DARK, scale=(1.15, 1, h / r * 0.9), seed=i))
        parts.append(snow_cap(r * 0.85, (x, y, h * 0.62 + h * 0.62), scale=(1.1, 1.0, 0.36), seed=i + 9))
    parts += snow_drift(2.4, 0.8, (0, 0, 0.02), seed=3)
    return join('PP_Obstacle_Rocks', parts)


def make_ice():
    parts = []
    xs = [-1.0, -0.55, -0.1, 0.35, 0.8, 1.1]
    for i, x in enumerate(xs):
        h = [0.45, 0.68, 0.55, 0.72, 0.5, 0.38][i]
        o = cyl(0.26, h, (x, rng.uniform(-0.15, 0.15), h / 2), ICE if i % 2 else ICE_LIGHT, verts=5, r2=0.06, smooth=False,
                rot=(rng.uniform(-0.2, 0.2), rng.uniform(-0.25, 0.25), rng.uniform(0, 1)))
        parts.append(o)
    parts += snow_drift(2.5, 0.7, (0, 0, 0.02), seed=4)
    return join('PP_Obstacle_Ice', parts)


def make_sledge():
    parts = []
    parts.append(box((1.9, 1.0, 0.08), (0, 0, 0.32), WOOD, bevel=0.02))
    for y in (-0.42, 0.42):
        parts.append(box((1.9, 0.07, 0.06), (0, y, 0.08), WOOD_DARK, bevel=0.015))
        # curled front of the runner
        o = bpy.ops.mesh.primitive_torus_add(major_radius=0.16, minor_radius=0.035, location=(1.0, y, 0.24), rotation=(math.pi / 2, 0, 0))
        parts.append(finish(active(), WOOD_DARK))
        for x in (-0.6, 0.0, 0.6):
            parts.append(box((0.06, 0.06, 0.24), (x, y, 0.2), WOOD_DARK))
    parts.append(box((0.55, 0.55, 0.42), (-0.45, 0, 0.57), CRATE, bevel=0.03))
    parts.append(box((0.45, 0.5, 0.32), (0.15, 0.05, 0.52), CRATE, bevel=0.03))
    parts.append(cyl(0.16, 0.7, (0.65, 0, 0.52), ROLL, rot=(math.pi / 2, 0, 0), verts=14))
    parts.append(box((0.22, 0.22, 0.2), (0.15, -0.2, 0.78), RED, bevel=0.02))
    for x in (-0.45, 0.15):
        parts.append(box((0.04, 1.02, 0.03), (x, 0, 0.79 if x < 0 else 0.69), ROPE))
    parts.append(snow_cap(0.3, (-0.45, 0, 0.8), scale=(1, 1, 0.3), seed=5))
    return join('PP_Obstacle_Sledge', parts)


def make_crevasse():
    parts = []
    # a dark crack with icy blue walls and soft snow lips, drawn just above the snow
    parts.append(box((2.7, 1.1, 0.01), (0, 0, 0.012), CREVASSE))
    for s in (-1, 1):
        o = box((2.7, 0.28, 0.01), (0, s * 0.62, 0.015), ICE_DEEP)
        parts.append(o)
        o = box((2.7, 0.14, 0.01), (0, s * 0.8, 0.018), ICE)
        parts.append(o)
        for i in range(9):
            x = -1.3 + i * 0.33
            parts.append(ball(0.16, (x, s * 0.92, 0.03), SNOW, scale=(1.3, 0.8, 0.45), sub=2))
        # icicles hanging into the crack
        for i in range(6):
            x = -1.1 + i * 0.44 + rng.uniform(-0.1, 0.1)
            parts.append(cyl(0.05, 0.02, (x, s * 0.5, 0.02), ICE_LIGHT, verts=5, r2=0.0, smooth=False, rot=(0, math.pi / 2 if s > 0 else -math.pi / 2, 0)))
    for x in (-1.45, 1.45):
        parts.append(ball(0.22, (x, 0, 0.04), SNOW, scale=(0.7, 2.6, 0.4), sub=2))
    return join('PP_Obstacle_Crevasse', parts)


def make_flagline():
    parts = []
    for x in (-1.55, 1.55):
        parts.append(cyl(0.07, 3.3, (x, 0, 1.65), WOOD, verts=8, bevel=0.01))
        parts.append(cyl(0.09, 0.1, (x, 0, 3.33), WOOD_DARK, verts=8))
        parts += snow_drift(0.5, 0.5, (x, 0, 0.02), seed=int(x * 10) + 20)
    parts += flag_string((-1.55, 0, 2.05), (1.55, 0, 2.05), 0.22, FLAGS, size=(0.3, 0.42), count=7)
    return join('PP_Obstacle_Flagline', parts)


def make_ice_arch():
    parts = []
    for x in (-1.5, 1.5):
        for i in range(3):
            parts.append(cyl(0.32 - i * 0.05, 2.6 - i * 0.4, (x + rng.uniform(-0.15, 0.15), rng.uniform(-0.2, 0.2), (2.6 - i * 0.4) / 2), ICE if i % 2 == 0 else ICE_LIGHT, verts=6, r2=0.12, smooth=False))
    parts.append(box((3.6, 1.2, 0.7), (0, 0, 2.05), ICE, bevel=0.12, subdiv=1))
    parts.append(snow_cap(0.6, (0, 0, 2.38), scale=(3.0, 1.0, 0.35), seed=6))
    for i in range(10):
        x = -1.35 + i * 0.3
        l = rng.uniform(0.25, 0.48)
        parts.append(cyl(0.07, l, (x, rng.uniform(-0.3, 0.3), 1.7 - l / 2), ICE_LIGHT, verts=5, r2=0.0, smooth=False, rot=(math.pi, 0, 0)))
    return join('PP_Obstacle_IceArch', parts)


def make_bough():
    parts = []
    # a pine trunk fallen across, resting on two rocks at head height, laden with snow
    for x in (-1.55, 1.55):
        parts.append(rough_rock(0.55, (x, 0, 0.65), ROCK, scale=(0.9, 1, 1.4), seed=int(x * 3) + 30))
        parts.append(snow_cap(0.45, (x, 0, 1.4), scale=(1, 1, 0.35), seed=31))
    parts.append(cyl(0.2, 3.8, (0, 0, 1.62), BARK, rot=(0, math.pi / 2, 0.06), verts=12))
    for i in range(7):
        x = -1.4 + i * 0.47
        parts.append(cyl(0.34, 0.5, (x, rng.uniform(-0.15, 0.15), 1.68), PINE, verts=7, r2=0.02, rot=(rng.uniform(1.2, 1.9), 0, rng.uniform(0, 6))))
    parts.append(snow_cap(0.3, (0, 0, 1.84), scale=(6.0, 1.0, 0.5), seed=32))
    return join('PP_Obstacle_Bough', parts)


def make_boulder(name='PP_Obstacle_Boulder', seed=40, size=1.0):
    parts = [rough_rock(1.05 * size, (0, 0, 1.0 * size), ROCK, scale=(1.08, 1.0, 0.98), seed=seed, amount=0.12)]
    parts.append(rough_rock(0.35 * size, (0.9 * size, -0.55 * size, 0.25 * size), ROCK_DARK, seed=seed + 1))
    parts.append(rough_rock(0.28 * size, (-0.95 * size, -0.4 * size, 0.2 * size), ROCK_DARK, seed=seed + 2))
    parts.append(snow_cap(0.85 * size, (0, 0.05 * size, 1.72 * size), scale=(1.05, 1.0, 0.38), seed=seed + 3))
    parts += snow_drift(2.3 * size, 2.0 * size, (0, 0, 0.02), seed=seed + 4)
    return join(name, parts)


def make_serac(name='PP_Obstacle_Serac', seed=50, size=1.0):
    parts = []
    rr = random.Random(seed)
    spots = [(0, 0, 4.2, 0.62), (-0.6, 0.2, 2.9, 0.5), (0.65, -0.1, 3.3, 0.5), (0.3, 0.45, 2.2, 0.42), (-0.4, -0.4, 1.6, 0.4), (0.8, 0.5, 1.2, 0.35)]
    for i, (x, y, h, r) in enumerate(spots):
        h *= size; r *= size
        parts.append(cyl(r, h, (x * size, y * size, h / 2), ICE if i % 3 else ICE_LIGHT if i % 2 else ICE_DEEP, verts=5, r2=r * 0.35, smooth=False,
                         rot=(rr.uniform(-0.08, 0.08), rr.uniform(-0.08, 0.08), rr.uniform(0, 1))))
    parts.append(snow_cap(0.5 * size, (0, 0, 4.15 * size), scale=(0.7, 0.7, 0.4), seed=seed + 1))
    parts += snow_drift(2.2 * size, 2.0 * size, (0, 0, 0.02), seed=seed + 2)
    return join(name, parts)


def make_pine(name='PP_Obstacle_Pine', size=1.0, seed=60):
    parts = [cyl(0.16 * size, 1.4 * size, (0, 0, 0.7 * size), BARK, verts=8)]
    tiers = [(1.0, 0.9, 1.6), (0.82, 2.0, 1.45), (0.62, 3.05, 1.3), (0.42, 4.0, 1.2), (0.24, 4.85, 1.0)]
    for i, (r, z, h) in enumerate(tiers):
        parts.append(cyl(r * size, h * size, (0, 0, (z + h / 2) * size), PINE if i % 2 == 0 else PINE_DARK, verts=9, r2=0.03 * size))
        parts.append(cyl(r * 0.86 * size, h * 0.42 * size, (0.02 * size, -0.03 * size, (z + h * 0.62) * size), SNOW, verts=9, r2=r * 0.25 * size))
    parts.append(ball(0.09 * size, (0, 0, 5.9 * size), SNOW))
    parts += snow_drift(1.6 * size, 1.4 * size, (0, 0, 0.02), seed=seed)
    return join(name, parts)


def make_chorten():
    parts = []
    parts.append(box((2.3, 2.3, 0.35), (0, 0, 0.18), WHITE_STONE, bevel=0.03))
    parts.append(box((1.9, 1.9, 0.3), (0, 0, 0.5), WHITE_STONE, bevel=0.03))
    parts.append(box((1.55, 1.55, 0.25), (0, 0, 0.77), WHITE_STONE, bevel=0.03))
    parts.append(box((1.62, 1.62, 0.12), (0, 0, 0.95), RED, bevel=0.02))
    parts.append(uvball(0.78, (0, 0, 1.05), WHITE_STONE, scale=(1, 1, 0.95)))
    parts.append(box((0.5, 0.06, 0.55), (0, -0.74, 1.25), WINDOW, bevel=0.02))
    parts.append(box((0.55, 0.55, 0.3), (0, 0, 1.9), WHITE_STONE, bevel=0.02))
    for i in range(6):
        parts.append(cyl(0.2 - i * 0.022, 0.12, (0, 0, 2.12 + i * 0.13), GOLD, verts=12))
    parts.append(cyl(0.12, 0.35, (0, 0, 3.0), GOLD, verts=10, r2=0.02))
    parts.append(ball(0.07, (0, 0, 3.22), GOLD))
    parts.append(snow_cap(0.5, (0, 0, 1.78), scale=(1.4, 1.4, 0.25), seed=70))
    for (x, y) in ((-1.15, -1.15), (1.15, 1.15)):
        parts.append(cyl(0.04, 1.6, (x * 1.15, y * 1.15, 0.8), WOOD, verts=6))
    parts += flag_string((-1.32, -1.32, 1.55), (0, 0, 3.05), 0.2, FLAGS, size=(0.2, 0.25), count=6)
    parts += flag_string((0, 0, 3.05), (1.32, 1.32, 1.55), 0.2, FLAGS, size=(0.2, 0.25), count=6)
    parts += snow_drift(2.6, 2.6, (0, 0, 0.02), seed=71)
    return join('PP_Obstacle_Chorten', parts)


def make_tent():
    parts = []
    o = uvball(1.0, (0, 0, 0), TENT, scale=(1.25, 1.1, 1.55), seg=6, rings=6)
    for v in o.data.vertices:
        if v.co.z < 0:
            v.co.z = 0
    parts.append(o)
    parts.append(box((0.62, 0.06, 0.95), (0, -1.03, 0.5), TENT_DARK, rot=(0.25, 0, 0)))
    for a in (0.6, -0.6):
        bpy.ops.mesh.primitive_torus_add(major_radius=1.2, minor_radius=0.025, location=(0, 0, 0.0), rotation=(math.pi / 2, 0, a))
        t = finish(active(), YELLOW)
        for v in t.data.vertices:
            v.co.z *= 1.32
        parts.append(t)
    parts.append(snow_cap(0.8, (0.1, 0.1, 1.38), scale=(1.0, 0.9, 0.3), seed=80))
    for (x, y) in ((-1.4, -1.0), (1.4, -1.0), (-1.4, 1.0), (1.4, 1.0)):
        parts.append(cyl(0.02, 0.5, (x, y, 0.2), METAL, verts=5, rot=(0.3 * (1 if y > 0 else -1), 0.3 * (1 if x < 0 else -1), 0)))
    parts += snow_drift(2.8, 2.6, (0, 0, 0.02), seed=81)
    return join('PP_Obstacle_Tent', parts)


def make_yak():
    parts = []
    # faces -Y, towards the rider coming up the run
    body = uvball(0.62, (0, 0.15, 1.05), YAK, scale=(0.95, 1.5, 0.85), seg=14, rings=10)
    parts.append(body)
    skirt = cyl(0.72, 0.6, (0, 0.15, 0.62), YAK_LIGHT, verts=14, r2=0.55)
    o = skirt
    o.scale = (1.0, 1.55, 1.0); apply(o)
    for v in o.data.vertices:
        if v.co.z < 0.45:
            v.co.x += rng.uniform(-0.05, 0.05); v.co.y += rng.uniform(-0.05, 0.05)
    parts.append(o)
    parts.append(uvball(0.42, (0, -0.25, 1.55), YAK, scale=(1.1, 1.2, 0.9)))     # hump
    head = uvball(0.34, (0, -0.95, 1.12), YAK_LIGHT, scale=(1, 1.1, 1))
    parts.append(head)
    parts.append(uvball(0.2, (0, -1.22, 1.02), NOSE, scale=(1.2, 0.8, 0.85)))
    parts.append(uvball(0.3, (0, -0.85, 1.42), YAK, scale=(1.3, 1, 0.6)))       # fringe
    for s in (-1, 1):
        # horns: curved up and out
        for i in range(5):
            t = i / 4
            parts.append(cyl(0.08 - 0.05 * t, 0.16, (s * (0.32 + 0.22 * t), -0.9, 1.35 + 0.3 * t * t), HORN, verts=8, rot=(0, s * (1.2 - 1.0 * t), 0)))
        parts.append(uvball(0.06, (s * 0.17, -1.2, 1.2), EYE_WHITE))
        parts.append(uvball(0.04, (s * 0.17, -1.245, 1.205), EYE))
        parts.append(uvball(0.09, (s * 0.36, -0.95, 1.18), YAK, scale=(1.4, 0.5, 0.8)))   # ears
        for y in (-0.45, 0.75):
            parts.append(cyl(0.12, 0.5, (s * 0.34, y, 0.28), YAK, verts=8))
            parts.append(cyl(0.13, 0.1, (s * 0.34, y, 0.04), NOSE, verts=8))
    # the red saddle blanket with a yellow diamond, a red tassel and a bell
    parts.append(box((1.25, 0.95, 0.06), (0, 0.15, 1.72), RED, bevel=0.02))
    for s in (-1, 1):
        parts.append(box((0.06, 0.9, 0.6), (s * 0.62, 0.15, 1.42), RED, bevel=0.02))
        parts.append(box((0.03, 0.4, 0.4), (s * 0.655, 0.15, 1.42), YELLOW, rot=(math.pi / 4, 0, 0)))
        parts.append(cyl(0.05, 0.2, (s * 0.62, -0.25, 1.05), RED, verts=6, r2=0.09))
    parts.append(cyl(0.08, 0.14, (0, -1.0, 0.78), GOLD, verts=10, r2=0.12))
    parts.append(box((0.05, 0.05, 0.3), (0, 1.0, 1.0), YAK_LIGHT))
    parts.append(snow_cap(0.3, (0, 0.4, 1.78), scale=(1.2, 1.4, 0.25), seed=90))
    return join('PP_Obstacle_Yak', parts)


def make_kicker():
    parts = []
    # a wedge rising from -Y (the rider's side) to 1.05 m at +Y, on a wooden frame
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    o = active()
    bm = bmesh.new(); bm.from_mesh(o.data); bm.clear()
    L, W, H = 3.4, 2.4, 1.05
    v = [bm.verts.new(p) for p in [(-W / 2, -L / 2, 0), (W / 2, -L / 2, 0), (W / 2, L / 2, 0), (-W / 2, L / 2, 0), (-W / 2, L / 2, H), (W / 2, L / 2, H)]]
    for f in [(0, 1, 2, 3), (0, 3, 4), (1, 5, 2), (3, 2, 5, 4), (0, 4, 5, 1)]:
        bm.faces.new([v[i] for i in f])
    bm.normal_update(); bm.to_mesh(o.data); bm.free()
    finish(o, WOOD, smooth=False)
    parts.append(o)
    # red and yellow chevrons on the ramp face
    slope = math.atan2(H, L)
    for i in range(5):
        t = (i + 0.5) / 5
        y = -L / 2 + L * t; z = H * t + 0.02
        parts.append(box((W * 0.96, L / 5 * 0.98 / math.cos(slope), 0.02), (0, y, z), RED if i % 2 == 0 else YELLOW, rot=(slope, 0, 0)))
    for s in (-1, 1):
        parts.append(cyl(0.03, 0.9, (s * 1.1, L / 2, H + 0.45), WOOD_DARK, verts=6))
        parts.append(box((0.36, 0.02, 0.24), (s * 1.1 + s * 0.18, L / 2, H + 0.78), RED if s < 0 else YELLOW))
        parts.append(box((0.08, 3.2, 0.08), (s * 1.18, 0, 0.5), WOOD_DARK, rot=(slope, 0, 0)))
    parts += snow_drift(3.0, 3.6, (0, 0, 0.02), seed=100)
    return join('PP_Obstacle_Kicker', parts)


def make_powder():
    parts = []
    for i in range(9):
        x = rng.uniform(-1.0, 1.0); y = rng.uniform(-1.3, 1.3)
        r = rng.uniform(0.4, 0.7)
        parts.append(ball(r, (x, y, 0.0), SNOW, scale=(1.2, 1.2, 0.32), sub=2))
    for i in range(10):
        parts.append(ball(0.06, (rng.uniform(-1, 1), rng.uniform(-1.3, 1.3), 0.17), ICE_LIGHT, sub=1))
    return join('PP_Obstacle_Powder', parts)


# ============================================================ scenery

def make_house(name='PP_Decor_House', w=4.2, d=3.6, h=2.8, roof=ROOF, gold=False):
    parts = [box((w, d, h), (0, 0, h / 2), STONE_HOUSE, bevel=0.06)]
    parts.append(box((w + 0.3, d + 0.3, 0.25), (0, 0, h + 0.12), roof, bevel=0.04))
    parts.append(box((w + 0.1, d + 0.1, 0.12), (0, 0, h - 0.1), RED))
    parts.append(snow_cap(1.0, (0, 0, h + 0.3), scale=(w * 0.48, d * 0.48, 0.25), seed=int(w * 10)))
    for x in (-w / 4, w / 4):
        parts.append(box((0.62, 0.08, 0.72), (x, -d / 2 - 0.02, h * 0.6), FRAME_BLUE, bevel=0.02))
        parts.append(box((0.42, 0.1, 0.52), (x, -d / 2 - 0.04, h * 0.6), WINDOW))
    parts.append(box((0.8, 0.1, 1.35), (0, -d / 2 - 0.03, 0.68), WOOD_DARK, bevel=0.02))
    if gold:
        parts.append(cyl(0.45, 0.6, (0, 0, h + 0.55), GOLD, verts=12, r2=0.06))
    parts += snow_drift(w + 0.5, d + 0.5, (0, 0, 0.02), seed=int(h * 10))
    return join(name, parts)


def make_monastery():
    parts = []
    parts.append(box((9, 6, 4.4), (0, 0, 2.2), STONE_HOUSE, bevel=0.08))
    parts.append(box((9.6, 6.6, 0.4), (0, 0, 4.6), ROOF, bevel=0.05))
    parts.append(box((9.1, 6.1, 0.5), (0, 0, 4.0), RED))
    parts.append(box((5, 4, 2.4), (0, 0, 6.0), STONE_HOUSE, bevel=0.06))
    parts.append(box((5.6, 4.6, 0.36), (0, 0, 7.35), GOLD, bevel=0.05))
    parts.append(cyl(0.6, 1.2, (0, 0, 8.1), GOLD, verts=12, r2=0.08))
    for x in (-3, -1, 1, 3):
        parts.append(box((0.8, 0.1, 1.0), (x, -3.02, 2.6), FRAME_BLUE))
        parts.append(box((0.55, 0.12, 0.75), (x, -3.04, 2.6), WINDOW))
    parts.append(box((1.6, 0.12, 2.0), (0, -3.03, 1.0), WOOD_DARK))
    parts.append(snow_cap(1, (0, 0, 4.85), scale=(4.4, 3.0, 0.25), seed=110))
    parts += flag_string((-4.5, -3.2, 4.2), (0, -2, 8.6), 0.5, FLAGS, size=(0.3, 0.4), count=10)
    parts += flag_string((0, -2, 8.6), (4.5, -3.2, 4.2), 0.5, FLAGS, size=(0.3, 0.4), count=10)
    return join('PP_Decor_Monastery', parts)


def make_arch():
    parts = []
    for x in (-8.2, 8.2):
        parts.append(box((0.5, 0.5, 6.4), (x, 0, 3.2), WOOD, bevel=0.05))
        parts.append(box((0.7, 0.7, 0.3), (x, 0, 6.55), WOOD_DARK, bevel=0.04))
        parts.append(snow_cap(0.4, (x, 0, 6.75), scale=(1, 1, 0.4), seed=int(x)))
        parts += snow_drift(1.2, 1.2, (x, 0, 0.02), seed=int(x) + 3)
    parts.append(box((17.2, 0.4, 0.45), (0, 0, 5.9), WOOD_DARK, bevel=0.04))
    parts.append(snow_cap(0.5, (0, 0, 6.18), scale=(17, 0.8, 0.35), seed=120))
    parts += flag_string((-8.2, -0.25, 5.6), (8.2, -0.25, 5.6), 1.2, FLAGS, size=(0.45, 0.55), count=22)
    return join('PP_Finish_Arch', parts)


def make_flag_pole_line():
    """Scenery: a long line of flags strung high across the whole run between two tall poles on the banks."""
    parts = []
    for x in (-13, 13):
        parts.append(cyl(0.1, 9, (x, 0, 4.5), WOOD, verts=8))
    parts += flag_string((-13, 0, 8.6), (13, 0, 8.6), 2.4, FLAGS, size=(0.5, 0.65), count=34)
    return join('PP_Decor_FlagLine', parts)


def make_tent_camp():
    parts = []
    for (x, y, s, m) in ((-1.5, 0, 1.0, TENT), (1.6, 0.8, 0.85, YELLOW_TENT), (0.2, 2.6, 0.9, TENT)):
        o = uvball(1.0, (0, 0, 0), m, scale=(1.25 * s, 1.1 * s, 1.5 * s), seg=6, rings=6)
        for v in o.data.vertices:
            if v.co.z < 0:
                v.co.z = 0
        o.location = (x, y, 0); apply(o)
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        parts.append(o)
        parts.append(snow_cap(0.7 * s, (x, y, 1.35 * s), scale=(1, 0.9, 0.3), seed=int(x * 10)))
    parts += snow_drift(5, 5, (0, 1, 0.02), seed=130)
    return join('PP_Decor_Tents', parts)


YELLOW_TENT = mat('TentYellow', 0xffc21e, 0.5)


# ============================================================ Pema

def make_pema():
    """Pema in parts, standing on her board facing +X (her chest towards the camera's right as she rides down
    the run, which goes towards +Y... see the game's BoarderView for how she is posed). Each part's origin is on
    its joint. Rest pose: standing straight, arms a little out."""
    objs = []
    hipZ = 0.92
    # board: along Y (the direction of travel), feet across it
    b = box((0.34, 1.55, 0.045), (0, 0, 0.05), BOARD, bevel=0.02)
    for v in b.data.vertices:
        # turned-up nose and tail
        t = abs(v.co.y) / 0.775
        if t > 0.75:
            v.co.z += (t - 0.75) ** 2 * 1.4
        if t > 0.8:
            v.co.x *= 1 - (t - 0.8) * 1.6
    parts = [b, box((0.36, 1.5, 0.015), (0, 0, 0.022), BOARD_EDGE)]
    # the yellow mountain and sun on top, at the nose and tail where the boots do not cover it
    for sy in (-1, 1):
        parts.append(box((0.22, 0.2, 0.01), (0, sy * 0.52, 0.078), YELLOW, rot=(0, 0, math.pi / 4)))
        parts.append(cyl(0.05, 0.012, (0.07, sy * 0.62, 0.08), YELLOW, verts=12))
    for sy in (-1, 1):
        parts.append(box((0.3, 0.16, 0.05), (0, sy * 0.26, 0.1), BOOT_STRAP, bevel=0.01))
    objs.append(join('PP_Pema_Board', parts, origin=(0, 0, 0)))

    # legs: feet on the board at y = +-0.26 (she stands sideways), knees, hips
    for side, sy in (('L', -1), ('R', 1)):
        foot = Vector((0, sy * 0.26, 0.1))
        hip = Vector((0, sy * 0.13, hipZ))
        knee = Vector((0, sy * 0.2, 0.5))
        th = [cyl(0.115, (hip - knee).length + 0.05, (hip + knee) / 2, TEAL, verts=12)]
        o = th[0]
        d = hip - knee
        o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); apply(o)
        finish(o, None, subdiv=1)
        th.append(box((0.06, 0.16, 0.14), (0.11, sy * 0.17, 0.68), TEAL, bevel=0.02, rot=(sy * 0.1, 0, 0)))
        th.append(box((0.02, 0.1, 0.02), (0.14, sy * 0.17, 0.66), YELLOW))
        objs.append(join('PP_Pema_Thigh' + side, th, origin=tuple(hip)))
        sh = []
        o = cyl(0.11, (knee - foot).length - 0.12, (knee + foot) / 2 + Vector((0, 0, 0.08)), TEAL, verts=12)
        d = knee - foot
        o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); apply(o)
        finish(o, None, subdiv=1)
        sh.append(o)
        sh.append(uvball(0.115, knee, TEAL))
        sh.append(box((0.2, 0.17, 0.26), foot + Vector((0.02, 0, 0.1)), BOOT, bevel=0.05, subdiv=1))
        sh.append(box((0.3, 0.18, 0.1), foot + Vector((0.03, 0, 0.02)), BOOT, bevel=0.03))
        sh.append(box((0.21, 0.18, 0.04), foot + Vector((0.02, 0, 0.16)), BOOT_STRAP))
        sh.append(box((0.21, 0.18, 0.035), foot + Vector((0.02, 0, 0.06)), BOOT_STRAP))
        objs.append(join('PP_Pema_Shin' + side, sh, origin=tuple(knee)))

    # torso: puffer jacket with teal shoulders, backpack on her back (-X), straps on the front (+X)
    waist = Vector((0, 0, hipZ))
    t = []
    jacket = box((0.34, 0.42, 0.5), (0, 0, hipZ + 0.24), JACKET, bevel=0.1, subdiv=2)
    t.append(jacket)
    for z in (hipZ + 0.12, hipZ + 0.28):
        o = bpy.ops.mesh.primitive_torus_add(major_radius=0.22, minor_radius=0.03, location=(0, 0, z))
        o = finish(active(), JACKET); o.scale = (0.85, 1.05, 1); apply(o); t.append(o)
    for sy in (-1, 1):
        t.append(uvball(0.12, (0, sy * 0.2, hipZ + 0.44), TEAL, scale=(1.1, 1, 0.75)))
    t.append(box((0.2, 0.36, 0.12), (0, 0, hipZ - 0.02), TEAL, bevel=0.05))
    t.append(uvball(0.13, (-0.04, 0, hipZ + 0.53), HAT_RED, scale=(1.2, 1.6, 0.55)))   # rolled hood
    t.append(box((0.04, 0.03, 0.4), (0.17, 0, hipZ + 0.28), STRAP))   # zip
    for sy in (-1, 1):
        t.append(box((0.03, 0.06, 0.42), (0.17, sy * 0.12, hipZ + 0.3), STRAP))
    t.append(box((0.03, 0.3, 0.05), (0.18, 0, hipZ + 0.3), STRAP))
    t.append(box((0.03, 0.07, 0.05), (0.19, 0, hipZ + 0.3), BUCKLE))
    t.append(box((0.2, 0.32, 0.38), (-0.25, 0, hipZ + 0.28), STRAP, bevel=0.05, subdiv=1))
    t.append(box((0.04, 0.26, 0.15), (-0.35, 0, hipZ + 0.22), STRAP, bevel=0.02))
    for sy in (-1, 1):
        t.append(box((0.03, 0.04, 0.12), (-0.37, sy * 0.08, hipZ + 0.22), BUCKLE))
    objs.append(join('PP_Pema_Torso', t, origin=tuple(waist)))

    # head: neck at hipZ + 0.6
    neckZ = hipZ + 0.58
    h = []
    hc = Vector((0.02, 0, neckZ + 0.2))
    h.append(uvball(0.17, hc, SKIN, scale=(0.95, 1.0, 1.05), seg=20, rings=14))
    for sy in (-1, 1):
        h.append(uvball(0.042, hc + Vector((0.14, sy * 0.06, 0.0)), EYE_WHITE, scale=(0.5, 0.85, 1.15)))
        h.append(uvball(0.03, hc + Vector((0.158, sy * 0.06, -0.005)), EYE, scale=(0.5, 0.85, 1.1)))
        h.append(uvball(0.009, hc + Vector((0.172, sy * 0.05, 0.01)), EYE_WHITE))
        h.append(uvball(0.03, hc + Vector((0.13, sy * 0.105, -0.055)), CHEEK, scale=(0.4, 1, 0.6)))
        h.append(box((0.02, 0.06, 0.014), hc + Vector((0.155, sy * 0.06, 0.055)), HAIR, rot=(sy * 0.25, 0, 0)))
    h.append(uvball(0.045, hc + Vector((0.145, 0, -0.085)), MOUTH, scale=(0.35, 1.35, 0.32)))
    h.append(uvball(0.035, hc + Vector((0.155, 0, -0.075)), EYE_WHITE, scale=(0.3, 1.3, 0.18)))
    h.append(uvball(0.018, hc + Vector((0.168, 0, -0.02)), SKIN, scale=(1, 0.9, 0.8)))
    # the knitted hat: yellow with a red zigzag band, ear flaps, a big red bobble
    hat = uvball(0.19, hc + Vector((-0.01, 0, 0.05)), HAT_YELLOW, scale=(1.0, 1.02, 1.12), seg=20, rings=12)
    for v in hat.data.vertices:
        if v.co.z < -0.01:
            v.co.z = -0.01 + (v.co.z + 0.01) * 0.15
    h.append(hat)
    for i in range(14):
        a = i / 14 * math.tau
        h.append(box((0.03, 0.03, 0.05), hc + Vector((math.cos(a) * 0.182, math.sin(a) * 0.186, 0.09 + (0.02 if i % 2 else -0.0))), HAT_RED, rot=(0, 0, a + math.pi / 4)))
    o = bpy.ops.mesh.primitive_torus_add(major_radius=0.18, minor_radius=0.022, location=hc + Vector((0, 0, 0.035)))
    h.append(finish(active(), HAT_RED))
    h.append(uvball(0.08, hc + Vector((-0.02, 0, 0.29)), HAT_RED))
    for sy in (-1, 1):
        flap = uvball(0.07, hc + Vector((-0.01, sy * 0.15, -0.05)), HAT_YELLOW, scale=(0.9, 0.45, 1.3))
        h.append(flap)
        h.append(cyl(0.008, 0.14, hc + Vector((-0.01, sy * 0.16, -0.16)), HAT_RED, verts=5))
        h.append(uvball(0.022, hc + Vector((-0.01, sy * 0.16, -0.24)), HAT_RED))
        # plaits: down behind the ear flaps, a red tie near the end
        for i in range(5):
            h.append(uvball(0.045 - i * 0.003, hc + Vector((-0.07, sy * 0.15, -0.12 - i * 0.07)), HAIR, scale=(1, 1, 1.2)))
        h.append(cyl(0.035, 0.03, hc + Vector((-0.07, sy * 0.15, -0.44)), HAT_RED, verts=10))
        h.append(cyl(0.03, 0.06, hc + Vector((-0.07, sy * 0.15, -0.49)), HAIR, verts=8, r2=0.008))
    # hair fringe under the hat
    h.append(uvball(0.12, hc + Vector((0.1, 0, 0.06)), HAIR, scale=(0.45, 1.2, 0.35)))
    # goggles pushed up on the forehead
    for sy in (-1, 1):
        h.append(uvball(0.058, hc + Vector((0.13, sy * 0.065, 0.13)), GOGGLE, scale=(0.5, 1.15, 0.85)))
        h.append(uvball(0.046, hc + Vector((0.155, sy * 0.065, 0.13)), LENS, scale=(0.4, 1.1, 0.8)))
    o = bpy.ops.mesh.primitive_torus_add(major_radius=0.186, minor_radius=0.014, location=hc + Vector((0, 0, 0.12)))
    o = finish(active(), STRAP); o.scale = (1, 1.02, 1); apply(o); h.append(o)
    h.append(cyl(0.06, 0.08, Vector((0, 0, neckZ + 0.02)), SKIN, verts=10))
    objs.append(join('PP_Pema_Head', h, origin=(0, 0, neckZ)))

    # arms: shoulders at y = +-0.24, hanging down and a little out; mittens at the ends
    shZ = hipZ + 0.45
    for side, sy in (('L', -1), ('R', 1)):
        sh = Vector((0, sy * 0.25, shZ))
        el = Vector((0, sy * 0.32, shZ - 0.27))
        wr = Vector((0.02, sy * 0.36, shZ - 0.52))
        ua = cyl(0.085, (sh - el).length + 0.04, (sh + el) / 2, JACKET, verts=12)
        d = sh - el
        ua.rotation_mode = 'QUATERNION'; ua.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); apply(ua)
        finish(ua, None, subdiv=1)
        objs.append(join('PP_Pema_UpperArm' + side, [ua, uvball(0.09, sh, JACKET)], origin=tuple(sh)))
        fa = cyl(0.08, (el - wr).length, (el + wr) / 2, JACKET, verts=12)
        d = el - wr
        fa.rotation_mode = 'QUATERNION'; fa.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); apply(fa)
        finish(fa, None, subdiv=1)
        parts = [fa, uvball(0.08, el, JACKET)]
        parts.append(cyl(0.075, 0.06, wr + Vector((0, 0, 0.02)), MITT, verts=12))
        m = uvball(0.08, wr + Vector((0.01, 0, -0.07)), MITT, scale=(0.9, 0.75, 1.15))
        parts.append(m)
        parts.append(uvball(0.035, wr + Vector((0.07, 0, -0.05)), MITT, scale=(1, 0.8, 1.3)))
        for i in range(3):
            parts.append(box((0.012, 0.12, 0.012), wr + Vector((0.05 + 0.0, 0, -0.03 - i * 0.025)), FLAG_WHITE, rot=((1 if i % 2 else -1) * 0.5, 0, 0)))
        objs.append(join('PP_Pema_Forearm' + side, parts, origin=tuple(el)))
    return objs


# ============================================================ build and export

def export(name, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    path = os.path.join(MODELS, name)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_materials='EXPORT', export_normals=True)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
    print(f'{name}: {len(objs)} objects, {tris} triangles, {os.path.getsize(path) // 1024} KB')


def render_each(objs, prefix):
    os.makedirs(RENDERS, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.device = 'CPU'
    scene.render.resolution_x = 480; scene.render.resolution_y = 480
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('W'); scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.62, 0.72, 0.86, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.9
    sun = bpy.data.lights.new('Sun', 'SUN'); sun.energy = 3.5
    so = bpy.data.objects.new('Sun', sun); scene.collection.objects.link(so)
    so.rotation_euler = (0.8, 0.2, -0.6)
    cam = bpy.data.cameras.new('Cam'); co = bpy.data.objects.new('Cam', cam); scene.collection.objects.link(co); scene.camera = co
    for o in objs:
        for p in objs:
            p.hide_render = p is not o
        mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
        c = (mn + mx) / 2; r = (mx - mn).length / 2 + (0.02 if 'Pema' in o.name else 0.2)
        co.location = c + (Vector((r * 2.2, -r * 0.9, r * 0.5)) if 'Pema' in o.name else Vector((r * 1.3, -r * 1.7, r * 1.0)))
        co.rotation_euler = (c - co.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(RENDERS, prefix + o.name + '.png')
        bpy.ops.render.render(write_still=True)


def clear_objects():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for c in (bpy.data.cameras, bpy.data.lights):
        for x in list(c):
            c.remove(x)


# ============================================================ 0.4.0: the Everest route (pp_everest.glb)
# Philip 7 Dec: "Give me 10 suggestions to make the level more realistic" -> "1, 2, and 3": rocks bedded in the
# snow (a drift to sit them in), and the props of the real route: crevasse ladders, fixed ropes, high camps,
# oxygen bottles, cairns with prayer flags. Yaks reuse PP_Obstacle_Yak. Own random streams, so pp_kit and
# pp_pema come out exactly as before.

ALU = mat('Alu', 0xc9d2dc, 0.3)
ROPE_RED = mat('RopeRed', 0xd8342c, 0.7)
ROPE_BLUE = mat('RopeBlue', 0x2f6fd8, 0.7)
O2 = mat('Oxygen', 0xf2701c, 0.45)
VALVE = mat('Valve', 0x5a5f66, 0.35)
STONE = mat('Stone', 0x8a857e, 0.9)
STONE_DARK = mat('StoneDark', 0x5f5a55, 0.9)
PACK = mat('Pack', 0x2b5fb3, 0.7)


def rope_between(a, b, sag, m, r=0.018, segs=12):
    a = Vector(a); b = Vector(b)
    pts = []
    for i in range(segs + 1):
        t = i / segs
        p = a.lerp(b, t)
        p.z -= sag * 4 * t * (1 - t)
        pts.append(p)
    parts = []
    for i in range(segs):
        p, q = pts[i], pts[i + 1]
        d = q - p
        o = cyl(r, d.length, (p + q) / 2, m, verts=5, smooth=False)
        o.rotation_mode = 'QUATERNION'
        o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
        apply(o)
        parts.append(o)
    return parts


def picket(x, y, h=0.9):
    """An aluminium snow stake, leaning back up the slope, with a karabiner at the top."""
    o = box((0.06, 0.03, h), (x, y, h / 2 - 0.25), ALU, rot=(0.12, 0, 0))
    return [o, uvball(0.035, (x, y + 0.08, h - 0.27), VALVE, scale=(1, 0.5, 1.3))]


def make_drift():
    """A wind drift for a rock to sit in: a soft mound, piled higher on the uphill side (-Y, where the wind comes from)."""
    rr = random.Random(300)
    parts = []
    for i in range(9):
        a = i / 9 * math.tau
        x, y = math.cos(a) * 0.85, math.sin(a) * 0.7
        up = 1.0 + max(0.0, -y) * 0.9
        rad = rr.uniform(0.45, 0.6)
        parts.append(ball(rad, (x, y, 0.0), SNOW, scale=(1.2, 1.0, 0.34 * up / rad), sub=1))
    parts.append(ball(0.9, (0, -0.55, 0.0), SNOW, scale=(1.5, 0.7, 0.5), sub=1))
    return join('PP_Decor_Drift', parts)


def make_ladder_crossing():
    """Two aluminium ladders lashed end to end across a crevasse, with a handline either side on snow stakes."""
    parts = []
    L = 5.2
    parts.append(box((L - 0.6, 1.25, 0.02), (0, 0, 0.012), CREVASSE))
    for s in (-1, 1):
        parts.append(box((L - 0.6, 0.22, 0.02), (0, s * 0.55, 0.016), ICE_DEEP))
        for i in range(10):
            parts.append(ball(0.2, (-L / 2 + 0.5 + i * (L - 1) / 9, s * 0.78, 0.03), SNOW, scale=(1.4, 0.8, 0.45), sub=2))
    # ladders along X, rungs every 0.3 m, a lashing where they meet
    for half in (-1, 1):
        x0 = half * L / 4
        for y in (-0.24, 0.24):
            parts.append(box((L / 2 + 0.05, 0.05, 0.08), (x0, y, 0.1), ALU))
        n = 8
        for i in range(n):
            x = x0 - L / 4 + 0.15 + i * (L / 2 - 0.3) / (n - 1)
            parts.append(cyl(0.018, 0.5, (x, 0, 0.1), ALU, verts=6, rot=(math.pi / 2, 0, 0)))
    for y in (-0.24, 0.24):
        for k in range(3):
            parts.append(cyl(0.05, 0.03, (-0.05 + k * 0.05, y, 0.1), ROPE_RED, verts=8, rot=(0, math.pi / 2, 0)))
    # handlines
    for s in (-1, 1):
        for x in (-L / 2 - 0.2, L / 2 + 0.2):
            parts += picket(x, s * 0.75, 1.3)
        parts += rope_between((-L / 2 - 0.2, s * 0.75, 0.95), (L / 2 + 0.2, s * 0.75, 0.95), 0.35, ROPE_BLUE if s < 0 else ROPE_RED)
    for x in (-L / 2 - 0.3, L / 2 + 0.3):
        parts.append(ball(0.35, (x, 0, 0.04), SNOW, scale=(0.8, 2.4, 0.4), sub=2))
    return join('PP_Decor_Ladder', parts)


def make_fixed_rope():
    """A fixed line down the edge of the route: three snow stakes 4.5 m apart along the run (Y), a sagging rope."""
    parts = []
    ys = (-4.5, 0, 4.5)
    for y in ys:
        parts += picket(0, y, 1.1)
        parts.append(ball(0.22, (0, y, 0.02), SNOW, scale=(1.2, 1.2, 0.35), sub=2))
    for a, b in ((ys[0], ys[1]), (ys[1], ys[2])):
        parts += rope_between((0, a + 0.08, 0.83), (0, b + 0.08, 0.83), 0.3, ROPE_RED, r=0.016)
    # the slack end trailing off into the snow
    parts += rope_between((0, ys[2] + 0.08, 0.83), (0.3, ys[2] + 1.6, 0.02), 0.2, ROPE_RED, r=0.016, segs=6)
    return join('PP_Decor_FixedRope', parts)


def dome_tent(x, y, colour, s=1.0, rot=0.0):
    parts = []
    o = uvball(1.0, (0, 0, 0), colour, scale=(1.05 * s, 0.9 * s, 0.8 * s), seg=8, rings=6)
    for v in o.data.vertices:
        if v.co.z < 0:
            v.co.z = 0
    o.rotation_euler = (0, 0, rot); o.location = (x, y, 0); apply(o)
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    parts.append(o)
    # poles crossing over the dome, a dark door, guy lines out to stakes
    for a in (0.7, -0.7):
        bpy.ops.mesh.primitive_torus_add(major_radius=1.0 * s, minor_radius=0.02, location=(x, y, 0), rotation=(math.pi / 2, 0, a + rot))
        t = finish(active(), STRAP)
        for v in t.data.vertices:
            v.co.z *= 0.82
        parts.append(t)
    d = Vector((math.sin(rot), -math.cos(rot), 0))
    parts.append(box((0.5 * s, 0.04, 0.5 * s), (x + d.x * 0.86 * s, y + d.y * 0.86 * s, 0.26 * s), TENT_DARK, rot=(0.5, 0, rot)))
    for k in range(4):
        a = rot + math.pi / 4 + k * math.pi / 2
        p = Vector((x + math.cos(a) * 0.75 * s, y + math.sin(a) * 0.65 * s, 0.45 * s))
        q = Vector((x + math.cos(a) * 1.7 * s, y + math.sin(a) * 1.5 * s, 0.02))
        parts += rope_between(p, q, 0.02, ROPE, r=0.008, segs=3)
    parts.append(snow_cap(0.5 * s, (x, y, 0.78 * s), scale=(1.1, 0.9, 0.25), seed=int(x * 7 + y * 3) + 400))
    return parts


def oxygen(x, y, lean, seed):
    """One orange oxygen bottle with a white band and a grey valve, leaning `lean` radians (over 1 = lying down)."""
    rr = random.Random(seed)
    bits = [cyl(0.11, 0.62, (0, 0, 0.31), O2, verts=12), cyl(0.11, 0.12, (0, 0, 0.68), O2, verts=12, r2=0.05),
            cyl(0.035, 0.12, (0, 0, 0.79), VALVE, verts=8), box((0.12, 0.03, 0.03), (0, 0, 0.81), VALVE),
            cyl(0.115, 0.04, (0, 0, 0.5), FLAG_WHITE, verts=12)]
    o = join('O2_%d' % seed, bits)
    o.rotation_euler = (lean, rr.uniform(-0.3, 0.3), rr.uniform(0, math.tau))
    o.location = (x, y, 0.1 if lean > 1 else -0.08)
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return [o]


def make_oxygen():
    """Spent oxygen bottles left at a rest stop, half in the snow."""
    parts = []
    for i, (x, y, lean) in enumerate(((0, 0, 0.15), (0.3, 0.15, 0.6), (-0.28, 0.2, 1.35), (0.1, -0.35, 1.45))):
        parts += oxygen(x, y, lean, 500 + i)
    for i in range(4):
        parts.append(ball(0.3, (math.cos(i * 1.7) * 0.35, math.sin(i * 1.7) * 0.3, 0.0), SNOW, scale=(1.2, 1.0, 0.28), sub=2))
    return join('PP_Decor_Oxygen', parts)


def make_high_camp():
    """A high camp: two dome tents behind a low stone windbreak, a pack and a few oxygen bottles."""
    parts = []
    parts += dome_tent(-1.1, 0.4, TENT, 1.0, 0.25)
    parts += dome_tent(1.3, 0.9, YELLOW_TENT, 0.9, -0.3)
    rr = random.Random(520)
    for i in range(13):
        a = math.pi * 1.1 + i / 12 * math.pi * 0.8
        x, y = math.cos(a) * 3.0, math.sin(a) * 2.2 + 0.6
        parts.append(rough_rock(rr.uniform(0.22, 0.32), (x, y, 0.15), STONE if i % 2 else STONE_DARK, scale=(1.3, 1, 0.8), seed=530 + i, amount=0.15, sub=1))
        if i % 3 == 0:
            parts.append(rough_rock(0.2, (x, y, 0.42), STONE, scale=(1.3, 1, 0.7), seed=560 + i, amount=0.15, sub=1))
    parts.append(box((0.4, 0.28, 0.55), (0.1, -1.0, 0.27), PACK, bevel=0.06))
    parts.append(box((0.32, 0.06, 0.25), (0.1, -1.16, 0.25), STRAP, bevel=0.02))
    parts += oxygen(-0.5, -1.0, 0.2, 540)
    parts += oxygen(-0.75, -0.85, 1.4, 541)
    parts += snow_drift(5.0, 4.0, (0, 0.5, 0.02), seed=550)
    return join('PP_Decor_HighCamp', parts)


def make_cairn():
    """A stone cairn with a pole on top and a string of prayer flags running down to a rock 4 m away."""
    parts = []
    rr = random.Random(600)
    z = 0.0
    for i, (r, h) in enumerate(((0.62, 0.26), (0.5, 0.24), (0.42, 0.22), (0.33, 0.2), (0.25, 0.18), (0.18, 0.15))):
        z += h / 2
        parts.append(rough_rock(r, (rr.uniform(-0.05, 0.05), rr.uniform(-0.05, 0.05), z), STONE if i % 2 else STONE_DARK, scale=(1.1, 1.0, h / r * 0.8), seed=610 + i, amount=0.12, sub=1))
        z += h / 2
    parts.append(cyl(0.035, 1.8, (0, 0, z + 0.8), WOOD, verts=6))
    parts.append(box((0.03, 0.4, 0.28), (0, 0.22, z + 1.5), RED))
    parts += flag_string((0, 0, z + 1.65), (0, 4.2, 0.35), 0.45, FLAGS, size=(0.24, 0.3), count=11)
    parts.append(rough_rock(0.28, (0, 4.25, 0.12), STONE_DARK, seed=640, sub=1))
    parts += snow_drift(1.6, 1.4, (0, 0, 0.02), seed=650)
    return join('PP_Decor_Cairn', parts)


# ============================================================ 0.6.0: everything else in 3D (pp_world.glb)
# Philip 7 Dec: "Make all the assets 3D in Blender to add that look." What was still a flat picture or a code-made
# shape becomes a Blender model here: piste poles, race gates, snow fences, the BASE CAMP banner, side slides, the
# avalanche's billows, broken slabs and snow chunks, and the Himalaya all round the horizon. Own random streams.

POLE_ORANGE = mat('PoleOrange', 0xff6a12, 0.45)
POLE_BLACK = mat('PoleBlack', 0x1b1f2e, 0.45)
GATE_RED = mat('GateRed', 0xe2262e, 0.6)
GATE_BLUE = mat('GateBlue', 0x1f62e8, 0.6)
GATE_POLE = mat('GatePole', 0x2a2f45, 0.45)
NET = mat('Net', 0xff6a12, 0.6)
POST = mat('Post', 0x5a4a3a, 0.85)
BANNER_RED = mat('BannerRed', 0xd62a2a, 0.55)
BANNER_DARK = mat('BannerDark', 0x7a1010, 0.6)
CLOUD_TOP = mat('CloudTop', 0xffffff, 0.9)
CLOUD_MID = mat('CloudMid', 0xe6eefc, 0.9)
CLOUD_LOW = mat('CloudLow', 0xbfcdee, 0.9)
SLAB_ICE = mat('SlabIce', 0x9fd0f4, 0.3)
RANGE_SNOW = mat('RangeSnow', 0xf3f7ff, 0.9)
RANGE_SNOW_SHADE = mat('RangeSnowShade', 0xd5e2f8, 0.9)
RANGE_ROCK = mat('RangeRock', 0x86737a, 0.95)
RANGE_ROCK_DARK = mat('RangeRockDark', 0x5b5068, 0.95)
RANGE_ICE = mat('RangeIce', 0xa9dcf6, 0.4)
FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fonts', 'InterDisplay-Black.otf')


def lean_cyl(a, b, r, m, verts=8):
    """A cylinder from point a to point b."""
    a = Vector(a); b = Vector(b); d = b - a
    o = cyl(r, d.length, (a + b) / 2, m, verts=verts, smooth=True)
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    apply(o)
    return o


def make_marker_pole():
    """Piste marker: orange and black bands, a cap, a little snow round its foot. 1.3 m."""
    parts = []
    for i in range(6):
        parts.append(cyl(0.05, 0.22, (0, 0, -0.1 + 0.22 * i + 0.11), POLE_ORANGE if i % 2 == 0 else POLE_BLACK, verts=7))
    parts.append(ball(0.065, (0, 0, 1.24), POLE_ORANGE, scale=(1, 1, 0.7), sub=1))
    parts.append(ball(0.22, (0, 0, 0.06), SNOW, scale=(1, 1, 0.4), sub=1))
    return join('PP_Mark_Pole', parts)


def make_gate(name, cloth):
    """Race gate: two poles and a cloth panel between them that bellies in the wind."""
    parts = []
    for x in (-0.5, 0.5):
        parts.append(cyl(0.04, 2.1, (x, 0, 0.95), GATE_POLE, verts=8))
        parts.append(ball(0.055, (x, 0, 2.02), cloth, sub=2))
        parts.append(snow_cap(0.2, (x, 0, 0.12), scale=(1, 1, 0.45), seed=int(x * 10) + 310))
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=10, y_subdivisions=6, size=1, location=(0, 0, 0))
    o = active()
    o.scale = (0.92, 0.8, 1); apply(o)
    for v in o.data.vertices:
        x, y = v.co.x, v.co.y
        v.co = Vector((x, -math.sin((x + 0.46) / 0.92 * math.pi) * 0.07 - (y + 0.4) * 0.03, y + 1.5))
    sol = o.modifiers.new('T', 'SOLIDIFY'); sol.thickness = 0.025
    parts.append(finish(o, cloth, smooth=True))
    # two stripes of white tape across the cloth
    for z in (1.2, 1.8):
        parts.append(box((0.92, 0.04, 0.05), (0, -0.075, z), FLAG_WHITE))
    return join(name, parts)


def make_fence():
    """A 6.5 m section of orange snow fence: diamond mesh between top and bottom cords, posts at the ends and middle.
    It runs along +Y (down the run); the game bends it over the snow."""
    parts = []
    L, H = 6.5, 0.95
    for y in (0.0, 3.25, 6.5):
        parts.append(cyl(0.05, 1.2, (0, y, 0.45), POST, verts=5, smooth=False))
        parts.append(ball(0.16, (0, y, 0.06), SNOW, scale=(1, 1, 0.45), sub=1))
    for z in (0.08, H):
        parts.append(lean_cyl((0, 0, z), (0, L, z), 0.022, NET, verts=4))
    step = 0.34
    k = -H
    while k < L:
        for sgn in (1, -1):
            # a strip across the net at 45 degrees, clipped to the section
            y0, z0 = (k, 0.08) if sgn > 0 else (k + H, 0.08)
            y1, z1 = (k + H - 0.08, H) if sgn > 0 else (k + 0.08, H)
            ya, za, yb, zb = y0, z0, y1, z1
            if ya < 0: za += (0 - ya) * (zb - za) / (yb - ya); ya = 0
            if yb < 0: zb += (0 - yb) * (za - zb) / (ya - yb); yb = 0
            if ya > L: za += (L - ya) * (zb - za) / (yb - ya); ya = L
            if yb > L: zb += (L - yb) * (za - zb) / (ya - yb); yb = L
            if abs(yb - ya) > 0.05:
                o = lean_cyl((0, ya, za), (0, yb, zb), 0.03, NET, verts=3)
                for v in o.data.vertices:
                    v.co.x *= 0.35
                parts.append(o)
        k += step
    return join('PP_Mark_Fence', parts)


def make_banner():
    """The BASE CAMP banner on the finish arch: a red board with gold trim and raised white letters, both sides."""
    parts = [box((13.5, 0.16, 1.7), (0, 0, 0), BANNER_RED, bevel=0.04)]
    for z in (0.78, -0.78):
        parts.append(box((13.6, 0.2, 0.1), (0, 0, z), GOLD, bevel=0.02))
    for x in (-6.8, 6.8):
        parts.append(box((0.1, 0.2, 1.66), (x, 0, 0), GOLD, bevel=0.02))
    font = bpy.data.fonts.load(FONT) if os.path.exists(FONT) else None
    for side in (-1, 1):
        for layer, (m, ext, off, grow) in enumerate(((BANNER_DARK, 0.04, 0.09, 0.035), (FLAG_WHITE, 0.06, 0.13, 0.0))):
            bpy.ops.object.text_add(location=(0, 0, 0))
            t = active()
            t.data.body = 'BASE CAMP'
            if font:
                t.data.font = font
            t.data.size = 1.25
            t.data.align_x = 'CENTER'; t.data.align_y = 'CENTER'
            t.data.extrude = ext
            t.data.resolution_u = 3
            t.data.offset = grow
            bpy.ops.object.convert(target='MESH')
            t = active()
            t.rotation_euler = (math.pi / 2, 0, 0 if side < 0 else math.pi)
            t.location = (0, side * off, -0.05)
            apply(t)
            bpy.ops.object.select_all(action='DESELECT'); t.select_set(True)
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            parts.append(finish(t, m, smooth=False))
    return join('PP_Finish_Banner', parts)


def cloud(name, seed, count=16, depth=0.5):
    """A billow of tumbling snow, 1 wide and 1 tall, its foot at the origin: soft balls, shaded blue underneath."""
    rr = random.Random(seed)
    parts = []
    for i in range(count):
        t = i / (count - 1)
        x = rr.uniform(-0.42, 0.42)
        z = rr.uniform(0.12, 0.35) + (1 - abs(x) / 0.5) * rr.uniform(0.2, 0.42)
        r = rr.uniform(0.13, 0.22) * (1.15 - z * 0.25)
        y = rr.uniform(-depth * 0.3, depth * 0.3)
        m = CLOUD_TOP if z > 0.5 else CLOUD_MID if z > 0.28 else CLOUD_LOW
        parts.append(uvball(r, (x, y, z), m, scale=(1, depth / 0.5, 1), seg=10, rings=7))
    for i in range(5):
        x = -0.4 + i * 0.2 + rr.uniform(-0.04, 0.04)
        parts.append(uvball(0.16, (x, 0, 0.1), CLOUD_LOW, scale=(1.2, depth / 0.5, 0.75), seg=12, rings=8))
    return join(name, parts)


def wide_cloud(name, seed, count=46):
    """A long billow for the avalanche front: 3 wide, 1 tall, its foot at the origin; big rolls with small ones on top."""
    rr = random.Random(seed)
    parts = []
    for i in range(count):
        x = rr.uniform(-1.42, 1.42)
        top = 0.55 + 0.35 * math.cos(x * 2.1 + seed) * 0.5 + 0.2
        z = rr.uniform(0.1, top)
        r = rr.uniform(0.1, 0.24) * (1.25 - z * 0.45)
        y = rr.uniform(-0.18, 0.18)
        m = CLOUD_TOP if z > 0.5 else CLOUD_MID if z > 0.26 else CLOUD_LOW
        parts.append(uvball(r, (x, y, z), m, scale=(1, 1, 0.92), seg=9, rings=6))
    for i in range(12):
        x = -1.4 + i * 0.255 + rr.uniform(-0.03, 0.03)
        parts.append(uvball(0.17, (x, 0.04, 0.09), CLOUD_LOW, scale=(1.15, 1, 0.7), seg=8, rings=5))
    return join(name, parts)


def make_slide_heap():
    """Fresh snow piled where a side slide has poured onto the run: a lumpy heap, 3.4 m across, 8.4 m long, 1.3 m high."""
    rr = random.Random(330)
    parts = [uvball(1.0, (0, 0, 0), SNOW, scale=(1.5, 3.9, 1.0), seg=20, rings=10)]
    for i in range(14):
        y = rr.uniform(-3.4, 3.4); x = rr.uniform(-1.1, 1.1)
        h = 1.0 * math.sqrt(max(0.05, 1 - (y / 4.2) ** 2 - (x / 1.7) ** 2))
        parts.append(uvball(rr.uniform(0.35, 0.65), (x, y, h * 0.85), SNOW if i % 3 else SNOW_SHADE, scale=(1, 1.2, 0.6), seg=12, rings=8))
    # flatten everything under the snow line
    for o in parts:
        for v in o.data.vertices:
            if v.co.z < 0:
                v.co.z = 0
    return join('PP_Slide_Heap', parts)


def make_slab():
    """A slab of the bank broken away: a jagged plate of snow with an icy layer down its sides. Top at z 0."""
    rr = random.Random(340)
    n = 14
    pts = []
    for i in range(n):
        a = i / n * math.pi * 2
        r = rr.uniform(0.82, 1.08)
        pts.append((math.cos(a) * 1.8 * r, math.sin(a) * 1.3 * r))
    def plate(z0, z1, m, shrink):
        verts = [(x * shrink, y * shrink, z0) for x, y in pts] + [(x * shrink, y * shrink, z1) for x, y in pts]
        faces = [list(range(n))[::-1], list(range(n, 2 * n))]
        for i in range(n):
            j = (i + 1) % n
            faces.append([i, j, n + j, n + i])
        me = bpy.data.meshes.new('slab'); me.from_pydata(verts, [], faces); me.update()
        o = bpy.data.objects.new('slab', me); bpy.context.scene.collection.objects.link(o)
        return finish(o, m, smooth=False)
    parts = [plate(-0.18, 0.0, SNOW, 1.0), plate(-0.36, -0.18, SNOW_SHADE, 0.97), plate(-0.55, -0.36, SLAB_ICE, 0.93)]
    for i in range(5):
        parts.append(ball(rr.uniform(0.18, 0.3), (rr.uniform(-1.2, 1.2), rr.uniform(-0.8, 0.8), 0.02), SNOW, scale=(1, 1, 0.5), sub=2))
    return join('PP_FX_Slab', parts)


def make_chunk():
    """A lump of tumbling snow for the wave to throw (radius about 1)."""
    o = rough_rock(1.0, (0, 0, 0), SNOW, seed=350, amount=0.22, sub=2)
    o2 = rough_rock(0.55, (0.45, 0.2, 0.45), SNOW_SHADE, seed=351, amount=0.2, sub=1)
    return join('PP_FX_Chunk', [o, o2])


def make_range():
    """The Himalaya all round the horizon: a ring 1 unit in radius (the game scales it), foothills in front, the big
    peaks behind, snow on everything not too steep, rock on the cliffs, ice in the hollows."""
    rr = random.Random(360)
    NT, NR = 320, 18
    peaks = []
    for i in range(70):
        peaks.append((rr.uniform(0, math.pi * 2), rr.uniform(0.0, 1.0), rr.uniform(0.06, 0.16), rr.uniform(0.04, 0.09)))
    # a few giants (Everest's neighbours), twice round like the painting
    for th in (0.3, 1.5, 2.6, 3.45, 4.6, 5.7):
        peaks.append((th, rr.uniform(0.75, 1.0), rr.uniform(0.24, 0.3), rr.uniform(0.08, 0.1)))

    def height(th, t):
        h = 0.0
        for (pt, pr, ph, pw) in peaks:
            d = abs((th - pt + math.pi) % (math.pi * 2) - math.pi)
            dr = (t - pr) * 0.12
            dist = math.hypot(d, dr) / pw
            if dist < 1.6:
                # pyramid with a sharp top and ridges
                ridge = 1 + 0.18 * math.cos(math.atan2(dr, d) * 3 + pt * 7)
                h = max(h, ph * max(0.0, 1 - dist / (1.6 * ridge)) ** 1.25)
        h *= 0.35 + 0.65 * t
        h += 0.008 * math.sin(th * 37 + t * 9) + 0.006 * math.sin(th * 91 + 2 * t)
        return max(0.0, h)

    verts, faces = [], []
    for i in range(NT):
        th = i / NT * math.pi * 2
        for j in range(NR):
            t = j / (NR - 1)
            r = 0.82 + 0.18 * t
            h = height(th, t) if 0 < j < NR - 1 else 0.0
            verts.append((math.cos(th) * r, math.sin(th) * r, h))
    for i in range(NT):
        i2 = (i + 1) % NT
        for j in range(NR - 1):
            a, b, c, d = i * NR + j, i * NR + j + 1, i2 * NR + j + 1, i2 * NR + j
            faces.append([a, d, c, b])
    me = bpy.data.meshes.new('range'); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new('range', me); bpy.context.scene.collection.objects.link(o)
    mats = [RANGE_SNOW, RANGE_SNOW_SHADE, RANGE_ROCK, RANGE_ROCK_DARK, RANGE_ICE]
    for m in mats:
        o.data.materials.append(m)
    me.calc_loop_triangles() if hasattr(me, 'calc_loop_triangles') else None
    for p in o.data.polygons:
        c = p.center
        # the normal relative to the ring: inward (towards the viewer) and up
        rad = Vector((c.x, c.y, 0)).normalized()
        n = p.normal
        up = n.z
        inward = -n.dot(rad)
        hgt = c.z
        # which way round the ring the face looks: rock shows on the faces turned one way, as on the painting
        tang = Vector((-rad.y, rad.x, 0))
        side = n.dot(tang)
        streak = math.sin(c.x * 140 + c.y * 97) * math.sin(c.z * 300)
        if hgt < 0.015:
            idx = 1 if rr.random() < 0.5 else 0
        elif up < 0.25 and side < -0.45 and streak > 0.1:
            idx = 2 if streak > 0.55 else 3
        elif hgt < 0.06 and up > 0.6 and rr.random() < 0.25:
            idx = 4
        else:
            idx = 0 if side > -0.3 else 1
        p.material_index = idx
    for p in o.data.polygons:
        p.use_smooth = False
    o.name = 'PP_Range'; o.data.name = 'PP_Range'
    return o


BAMBOO = mat('Bamboo', 0xd9b45f, 0.7)
BAMBOO_KNOT = mat('BambooKnot', 0x9c7a35, 0.7)


def make_wand(name, cloth):
    """0.7.0, Everest route wand: a bamboo cane with a little pennant at the top, every 5 m along both edges of
    the run so the speed shows in how fast they flick past. 1.7 m."""
    parts = [cyl(0.018, 1.75, (0, 0, 0.8), BAMBOO, verts=6)]
    for z in (0.35, 0.8, 1.25):
        parts.append(cyl(0.024, 0.03, (0, 0, z), BAMBOO_KNOT, verts=6))
    # the pennant: a tapered strip of cloth that ripples out sideways in the wind
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=8, y_subdivisions=2, size=1, location=(0, 0, 0))
    o = active()
    for v in o.data.vertices:
        u = v.co.x + 0.5                     # 0 at the cane, 1 at the tip
        w = (v.co.y) * 0.24 * (1 - 0.75 * u)  # the pennant narrows to its tip
        v.co = Vector((0.02 + u * 0.42, math.sin(u * math.pi * 1.6) * 0.035 * u, 1.56 + w - u * 0.05))
    sol = o.modifiers.new('T', 'SOLIDIFY'); sol.thickness = 0.012
    parts.append(finish(o, cloth, smooth=True))
    parts.append(ball(0.15, (0, 0, 0.04), SNOW, scale=(1, 1, 0.35), sub=1))
    return join(name, parts)


def world_models():
    return [make_marker_pole(), make_gate('PP_Mark_GateRed', GATE_RED), make_gate('PP_Mark_GateBlue', GATE_BLUE), make_fence(),
            make_banner(), cloud('PP_Cloud_A', 370), cloud('PP_Cloud_B', 371, 18), cloud('PP_Cloud_C', 372, 14),
            wide_cloud('PP_Cloud_WideA', 380), wide_cloud('PP_Cloud_WideB', 381),
            make_slide_heap(), make_slab(), make_chunk(), make_range(),
            make_wand('PP_Mark_WandRed', RED), make_wand('PP_Mark_WandYellow', YELLOW)]


def main():
    if '--world' in sys.argv:
        wm = world_models()
        export('pp_world.glb', wm)
        if RENDER:
            render_each([o for o in wm if o.name != 'PP_Range'], 'world_')
        return
    if '--everest' in sys.argv:
        ev = [make_drift(), make_ladder_crossing(), make_fixed_rope(), make_oxygen(), make_high_camp(), make_cairn()]
        export('pp_everest.glb', ev)
        if RENDER:
            render_each(ev, 'everest_')
        return
    kit = [make_log(), make_rocks(), make_ice(), make_sledge(), make_crevasse(), make_flagline(), make_ice_arch(), make_bough(),
           make_boulder(), make_serac(), make_pine(), make_chorten(), make_tent(), make_yak(), make_kicker(), make_powder(),
           make_pine('PP_Decor_PineTall', 1.35, seed=61), make_boulder('PP_Decor_Outcrop', seed=45, size=2.2), make_serac('PP_Decor_Serac', seed=55, size=1.8),
           make_house(), make_house('PP_Decor_HouseSmall', 3.2, 3.0, 2.3), make_monastery(), make_arch(), make_flag_pole_line(), make_tent_camp()]
    # spread out so that nothing overlaps in the file (the game places each by its own origin anyway)
    export('pp_kit.glb', kit)
    if RENDER:
        render_each(kit, 'kit_')
    clear_objects()
    pema = make_pema()
    export('pp_pema.glb', pema)
    if RENDER:
        # put her together for one picture
        render_each([join('PP_Pema_All', pema)], '')


main()
