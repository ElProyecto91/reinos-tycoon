#!/usr/bin/env python3
"""Modela en Blender el interior que se ve por los cristales: baquets, tripulación con casco, volante y salpicadero.

Uso: python habitaculo.py → public/coches/interior.json (malla con color y oclusión horneados por vértice)
Medidas en metros, con z longitudinal (delante +), y altura desde el suelo; igual que las carrocerías.
"""
import json, math
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix, Vector

OUT = Path(__file__).resolve().parents[2] / 'public' / 'coches' / 'interior.json'
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
parts = []


def done(o, colour, bevel=0.0, levels=0, target=None):
    if bevel:
        b = o.modifiers.new('b', 'BEVEL')
        b.width, b.segments = bevel, 2
    if levels:
        s = o.modifiers.new('s', 'SUBSURF')
        s.levels = s.render_levels = levels
    if target:
        d = o.modifiers.new('d', 'DECIMATE')
        d.ratio = target
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    me.transform(o.matrix_world)
    bpy.data.objects.remove(o)
    n = bpy.data.objects.new('p', me)
    sc.collection.objects.link(n)
    parts.append((n, colour))
    return n


def at(x, y, z):
    return Vector((x, -z, y))


def box(c, size, colour, tilt=0, **k):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.scale = (size[0], size[2], size[1])
    bpy.ops.object.transform_apply(scale=True, location=False, rotation=False)
    o.rotation_euler = (tilt, 0, 0)
    o.location = at(*c)
    return done(o, colour, **k)


def ball(c, size, colour, seg=20):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=1)
    o = bpy.context.object
    o.scale = (size[0], size[2], size[1])
    o.location = at(*c)
    return done(o, colour)


def limb(a, b, r0, r1, colour):
    a, b = at(*a), at(*b)
    d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=r0, radius2=r1, depth=d.length)
    o = bpy.context.object
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    o.location = (a + b) / 2
    done(o, colour)
    for p, r in ((a, r0), (b, r1)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=r, location=p)
        done(bpy.context.object, colour)


BLACK, SEAT, SUIT, TRIM = (0.02, 0.021, 0.024), (0.035, 0.036, 0.042), (0.05, 0.085, 0.2), (0.6, 0.02, 0.015)
WHITE, BELT, GREY, SKINLESS = (0.72, 0.72, 0.7), (0.5, 0.03, 0.02), (0.07, 0.07, 0.075), (0.015, 0.016, 0.018)
for x, driver in ((0.36, True), (-0.36, False)):
    z = -0.3 if driver else -0.36
    # Baquet: base, respaldo, orejas a la altura del hombro y de la cabeza.
    box((x, 0.36, z + 0.2), (0.46, 0.12, 0.5), SEAT, tilt=0.16, bevel=0.04)
    box((x, 0.72, z - 0.1), (0.46, 0.78, 0.09), SEAT, tilt=-0.24, bevel=0.035)
    box((x, 1.12, z - 0.2), (0.32, 0.26, 0.08), SEAT, tilt=-0.2, bevel=0.035)
    for s in (1, -1):
        box((x + s * 0.235, 0.78, z + 0.02), (0.045, 0.3, 0.2), SEAT, tilt=-0.24, bevel=0.018)
        box((x + s * 0.17, 1.14, z - 0.1), (0.035, 0.2, 0.2), SEAT, tilt=-0.2, bevel=0.015)
        box((x + s * 0.075, 0.84, z + 0.105), (0.05, 0.34, 0.012), BELT, tilt=-0.2)
    # Cuerpo.
    ball((x, 0.76, z + 0.02), (0.19, 0.27, 0.12), SUIT)
    ball((x, 0.5, z + 0.1), (0.18, 0.13, 0.17), SUIT, 14)
    limb((x, 0.96, z), (x, 1.03, z), 0.06, 0.055, SKINLESS)
    # Casco integral con visera y ribete.
    ball((x, 1.175, z + 0.01), (0.128, 0.142, 0.155), WHITE, 24)
    ball((x, 1.18, z + 0.034), (0.118, 0.056, 0.142), BLACK, 20)
    box((x, 1.262, z + 0.09), (0.17, 0.012, 0.13), TRIM, tilt=0.12, bevel=0.005)
    box((x, 1.3, z - 0.02), (0.05, 0.03, 0.2), TRIM, bevel=0.012)
    for s in (1, -1):
        shoulder = (x + s * 0.2, 0.92, z)
        if driver:
            elbow, hand = (x + s * 0.27, 0.74, z + 0.2), (x + s * 0.15, 0.87, z + 0.44)
        else:
            elbow, hand = (x + s * 0.26, 0.68, z + 0.14), (x + s * 0.1, 0.72, z + 0.36)
        limb(shoulder, elbow, 0.07, 0.052, SUIT)
        limb(elbow, hand, 0.05, 0.036, SUIT)
        ball(hand, (0.045, 0.045, 0.05), BLACK, 10)
        limb((x + s * 0.09, 0.48, z + 0.2), (x + s * 0.12, 0.56, z + 0.58), 0.085, 0.062, SUIT)
        limb((x + s * 0.12, 0.56, z + 0.58), (x + s * 0.1, 0.3, z + 0.92), 0.06, 0.045, SUIT)
    if driver:
        bpy.ops.mesh.primitive_torus_add(major_radius=0.165, minor_radius=0.017, major_segments=28, minor_segments=8)
        o = bpy.context.object
        o.rotation_euler = (math.pi / 2 - 0.35, 0, 0)
        o.location = at(x, 0.87, z + 0.47)
        done(o, BLACK)
        box((x, 0.87, z + 0.475), (0.3, 0.05, 0.02), GREY, tilt=-0.35, bevel=0.006)
        limb((x, 0.87, z + 0.48), (x, 0.76, z + 0.8), 0.03, 0.03, BLACK)
    else:
        box((x, 0.75, z + 0.38), (0.2, 0.012, 0.27), WHITE, tilt=0.5)  # libro de notas
# Salpicadero con visera de instrumentos, pantalla y consola.
box((0, 0.8, 0.56), (1.36, 0.2, 0.34), GREY, tilt=-0.1, bevel=0.06)
box((0.36, 0.92, 0.5), (0.32, 0.07, 0.2), BLACK, bevel=0.025)
box((-0.3, 0.93, 0.47), (0.2, 0.1, 0.03), BLACK, bevel=0.008)
box((0, 0.46, 0.3), (0.2, 0.34, 0.5), GREY, bevel=0.03)
limb((0.08, 0.6, 0.18), (0.1, 0.86, 0.14), 0.012, 0.02, GREY)
box((0, 0.24, -0.4), (1.36, 0.03, 2.2), GREY)
box((0, 0.5, -0.95), (1.2, 0.5, 0.03), GREY)
box((0, 0.55, -1.2), (0.7, 0.22, 0.4), BLACK, bevel=0.04)  # rueda de repuesto y cajón

for o, colour in parts:
    a = o.data.color_attributes.new('col', 'FLOAT_COLOR', 'CORNER')
    a.data.foreach_set('color', np.tile((*colour, 1), len(a.data)).astype(np.float32))
bpy.ops.object.select_all(action='DESELECT')
for o, _ in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0][0]
bpy.ops.object.join()
o = bpy.context.object
for kind, ratio in (('DECIMATE', 0.5), ('TRIANGULATE', None)):
    m = o.modifiers.new('m', kind)
    if ratio:
        m.ratio = ratio
    bpy.ops.object.modifier_apply(modifier='m')
o.data.shade_smooth()
bpy.ops.object.shade_smooth_by_angle(angle=0.7)
# Techo y puertas provisionales: la luz solo entra por los cristales.
for c, s in (((0, 1.42, -0.5), (1.2, 0.02, 1.4)), ((0.78, 0.55, -0.3), (0.02, 0.7, 2.4)), ((-0.78, 0.55, -0.3), (0.02, 0.7, 2.4))):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at(*c))
    bpy.context.object.scale = (s[0], s[2], s[1])
sc.render.engine = 'CYCLES'
sc.cycles.samples = 64
sc.world = bpy.data.worlds.new('w')
sc.world.light_settings.distance = 0.5
ao = o.data.color_attributes.new('ao', 'FLOAT_COLOR', 'CORNER')
o.data.color_attributes.active_color = ao
o.data.materials.append(bpy.data.materials.new('m'))
bpy.ops.object.select_all(action='DESELECT')
o.select_set(True)
bpy.context.view_layer.objects.active = o
sc.render.bake.target = 'VERTEX_COLORS'
bpy.ops.object.bake(type='AO')
me = o.data
n = len(me.loops)
get = lambda src, prop, k: (lambda a: (src.foreach_get(prop, a), a.reshape(-1, k))[1])(np.empty(n * k, np.float32))
col = get(me.color_attributes['col'].data, 'color', 4)[:, :3]
occ = get(me.color_attributes['ao'].data, 'color', 4)[:, 0]
nor = get(me.corner_normals, 'vector', 3)
vi = np.empty(n, np.int32)
me.loops.foreach_get('vertex_index', vi)
co = np.empty(len(me.vertices) * 3, np.float32)
me.vertices.foreach_get('co', co)
pos = co.reshape(-1, 3)[vi]
yup = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
rows = np.concatenate([yup(pos).round(3), yup(nor).round(1), (col * (0.25 + 0.75 * occ[:, None])).round(3)], 1)
uniq, idx = np.unique(rows, axis=0, return_inverse=True)
OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps({k: [round(float(v), 3) for v in uniq[:, s].ravel()] for k, s in (('p', slice(0, 3)), ('n', slice(3, 6)), ('c', slice(6, 9)))} | {'i': idx.ravel().tolist()}, separators=(',', ':')))
print('triángulos', n // 3, 'vértices', len(uniq), OUT.stat().st_size // 1024, 'KB', 'oclusión', occ.mean())
