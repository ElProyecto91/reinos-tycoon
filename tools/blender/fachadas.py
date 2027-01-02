#!/usr/bin/env python3
"""Modela y fotografía en Blender los ocho módulos de 3×3 m con los que se visten las casas canarias.

Uso: python fachadas.py CARPETA_TEXTURAS → public/materiales/fachada.webp y fachada_n.webp
     (white_plaster_02 y brown_planks_03 de Poly Haven, CC0, en jpg de 1k: *_diff.jpg y *_nor_gl.jpg)
  fachada    color con la sombra propia de marcos, contraventanas y balcones
  fachada_n  R,G = inclinación de la superficie; B = 1 donde hay pared (la pinta cada casa) y 0 en madera y cristal
"""
import math, sys
from pathlib import Path
import bpy
import numpy as np
import OpenEXR
from PIL import Image

TEX = Path(sys.argv[1]).resolve()
OUT = Path(__file__).resolve().parents[2] / 'public' / 'materiales'
TMP = TEX / '_fachada.exr'
CELL = 512
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def material(name, colour, rough=0.8, tex=None, scale=1.0, wall=False, metal=0.0, mix=1.0):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    m.pass_index = 1 if wall else 0
    if tex:
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (scale,) * 3
        mp.inputs['Rotation'].default_value = (math.pi / 2, 0, 0)
        nt.links.new(geo.outputs['Position'], mp.inputs[0])
        img = nt.nodes.new('ShaderNodeTexImage')
        img.image = bpy.data.images.load(str(TEX / f'{tex}_diff.jpg'))
        nt.links.new(mp.outputs[0], img.inputs[0])
        mul = nt.nodes.new('ShaderNodeMix')
        mul.data_type, mul.blend_type = 'RGBA', 'MULTIPLY'
        mul.inputs[0].default_value = mix
        nt.links.new(img.outputs[0], mul.inputs[6])
        mul.inputs[7].default_value = (*colour, 1)
        nt.links.new(mul.outputs[2], b.inputs['Base Color'])
        bw = nt.nodes.new('ShaderNodeBump')
        bw.inputs['Strength'].default_value = 0.5
        bw.inputs['Distance'].default_value = 0.012
        nt.links.new(img.outputs[0], bw.inputs['Height'])
        nt.links.new(bw.outputs[0], b.inputs['Normal'])
    return m


plaster = material('revoco', (1.25, 1.25, 1.25), 0.92, 'white_plaster_02', 1 / 3, wall=True)
stone = material('canteria', (0.36, 0.33, 0.29), 0.9, 'white_plaster_02', 1.0)
wood = lambda n, c: material(n, c, 0.6, 'brown_planks_03', 0.9)
tea = wood('tea', (1.1, 0.62, 0.38))
dark_tea = wood('tea oscura', (0.6, 0.34, 0.2))
green = material('verde', (0.055, 0.13, 0.075), 0.5)
white = material('blanco', (0.62, 0.61, 0.58), 0.5)
iron = material('hierro', (0.025, 0.025, 0.028), 0.45)
zinc = material('persiana', (0.32, 0.34, 0.35), 0.45, metal=0.3)
clay = material('barro', (0.36, 0.13, 0.065), 0.9)
leaf = material('hojas', (0.06, 0.14, 0.03), 0.7)
flower = material('flor', (0.55, 0.03, 0.05), 0.7)
curtain = material('visillo', (0.35, 0.34, 0.32), 0.9)
black = material('interior', (0.012, 0.013, 0.015), 0.9)
glass = material('cristal', (0.02, 0.026, 0.03), 0.03)
gn = glass.node_tree
gb = gn.nodes['Principled BSDF']
gb.inputs['Specular IOR Level'].default_value = 1.0
# Vidrio antiguo, no del todo plano: cada hoja refleja un trozo distinto del cielo.
wave = gn.nodes.new('ShaderNodeTexNoise')
wave.inputs['Scale'].default_value = 1.7
wavy = gn.nodes.new('ShaderNodeBump')
wavy.inputs['Distance'].default_value = 0.35
gn.links.new(wave.outputs[0], wavy.inputs['Height'])
gn.links.new(wavy.outputs[0], gb.inputs['Normal'])


def box(col, row, x, z, w, h, y0, y1, m, bevel=0.008, tilt=0.0):
    """Caja del módulo (col, fila): x,z = esquina inferior izquierda en metros; y = saliente hacia la calle."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.scale = (w, y1 - y0, h)
    bpy.ops.object.transform_apply(scale=True, location=False, rotation=False)
    o.location = (col * 3 + x + w / 2, -(y0 + y1) / 2, row * 3 + z + h / 2)
    o.rotation_euler = (tilt, 0, 0)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL')
        b.width, b.segments = min(bevel, w / 3, h / 3, abs(y1 - y0) / 3), 2
    o.data.materials.append(m)
    return o


def wall(col, row, holes):
    """Pared de 3×3 con huecos reales: se compone de paños alrededor de cada hueco."""
    xs = sorted({0, 3, *(v for x, _, w, _ in holes for v in (x, x + w))})
    zs = sorted({0, 3, *(v for _, z, _, h in holes for v in (z, z + h))})
    for a, b in zip(xs, xs[1:]):
        for c, d in zip(zs, zs[1:]):
            if any(x <= a and b <= x + w and z <= c and d <= z + h for x, z, w, h in holes):
                continue
            box(col, row, a, c, b - a, d - c, -0.25, 0, plaster, bevel=0)


def panes(col, row, x, z, w, h, frame, leaves=2, bars=1, depth=-0.14, drape=True):
    box(col, row, x, z, w, h, depth - 0.12, depth - 0.1, black, 0)
    if drape:
        for s in (0, 1):
            for k in range(3):
                box(col, row, x + (0.04 + k * 0.08 if s == 0 else w - 0.12 - k * 0.08), z, 0.075, h, depth - 0.08, depth - 0.05, curtain, 0.03)
    box(col, row, x, z, w, h, depth - 0.03, depth - 0.02, glass, 0)
    t = 0.065
    for a in (x, x + w - t):
        box(col, row, a, z, t, h, depth - 0.04, depth + 0.03, frame)
    for a in (z, z + h - t):
        box(col, row, x + 0.002, a, w - 0.004, t, depth - 0.04, depth + 0.026, frame)
    for i in range(1, leaves):
        box(col, row, x + w * i / leaves - 0.05, z, 0.1, h, depth - 0.04, depth + 0.035, frame)
    for i in range(1, bars + 1):
        box(col, row, x, z + h * i / (bars + 1) - 0.018, w, 0.036, depth - 0.035, depth + 0.02, frame)


def shutter(col, row, x, z, w, h, m):
    box(col, row, x, z, w, h, 0.012, 0.035, m)
    for a in (x, x + w - 0.07):
        box(col, row, a, z, 0.07, h, 0.02, 0.06, m)
    for a in (z, z + h * 0.48, z + h - 0.08):
        box(col, row, x + 0.002, a, w - 0.004, 0.08, 0.02, 0.056, m)
    n = int(h / 0.062)
    for i in range(n):
        box(col, row, x + 0.065, z + 0.02 + i * h / n, w - 0.13, 0.05, 0.028, 0.045, m, 0.004, tilt=0.5)


def surround(col, row, x, z, w, h, sill=True):
    t = 0.13
    for a in (x - t, x + w):
        box(col, row, a, z - (t if sill else 0), t, h + t * (2 if sill else 1), 0, 0.035, stone, 0.012)
    box(col, row, x - t, z + h, w + 2 * t, t + 0.03, 0, 0.05, stone, 0.012)
    if sill:
        box(col, row, x - t - 0.05, z - t, w + 2 * t + 0.1, 0.09, -0.1, 0.11, stone, 0.015)


def pot(col, row, x, z, y=0.07):
    rng = np.random.default_rng(int(x * 100 + col * 7))
    box(col, row, x, z, 0.17, 0.15, y - 0.07, y + 0.07, clay, 0.03)
    for _ in range(26):
        a, b, c = rng.normal(0, 0.075), abs(rng.normal(0, 0.09)), rng.normal(0, 0.04)
        o = box(col, row, x + 0.07 + a, z + 0.13 + b, 0.055, 0.04, y + c, y + c + 0.012, flower if rng.random() < 0.3 else leaf, 0)
        o.rotation_euler = tuple(rng.uniform(-1, 1, 3))


# Planta baja (fila 0): puerta, ventana con reja, garaje y ventana con contraventanas.
wall(0, 0, [(0.95, 0, 1.1, 2.25)])
surround(0, 0, 0.95, 0, 1.1, 2.25, sill=False)
box(0, 0, 0.95, 0, 1.1, 2.25, -0.2, -0.13, tea)
for i in (0, 1):
    for z, h in ((0.14, 0.62), (0.88, 0.62), (1.62, 0.5)):
        box(0, 0, 1.01 + i * 0.54, z, 0.44, h, -0.14, -0.105, dark_tea, 0.02)
        box(0, 0, 1.07 + i * 0.54, z + 0.07, 0.32, h - 0.14, -0.12, -0.085, tea, 0.02)
box(0, 0, 1.49, 0, 0.02, 2.25, -0.14, -0.1, dark_tea)
box(0, 0, 1.56, 1.0, 0.03, 0.16, -0.1, -0.03, iron, 0.01)
box(0, 0, 0.75, 0, 1.5, 0.08, -0.05, 0.22, stone, 0.015)
box(0, 0, 2.4, 1.45, 0.26, 0.36, 0, 0.09, white, 0.012)
box(0, 0, 0.52, 1.95, 0.12, 0.2, 0, 0.13, iron, 0.02)

wall(1, 0, [(0.9, 0.95, 1.2, 1.3)])
surround(1, 0, 0.9, 0.95, 1.2, 1.3)
panes(1, 0, 0.9, 0.95, 1.2, 1.3, dark_tea)
for i in range(9):
    box(1, 0, 0.98 + i * 0.13, 0.93, 0.018, 1.34, 0.045, 0.063, iron, 0.004)
for z in (1.05, 1.6, 2.14):
    box(1, 0, 0.88, z, 1.24, 0.025, 0.04, 0.068, iron, 0.004)

wall(2, 0, [(0.35, 0, 2.3, 2.3)])
box(2, 0, 0.22, 2.3, 2.56, 0.16, 0, 0.05, stone, 0.012)
for i in range(23):
    box(2, 0, 0.35, i * 0.1, 2.3, 0.096, -0.17, -0.13, zinc, 0.018)
for a in (0.35, 2.59):
    box(2, 0, a, 0, 0.06, 2.3, -0.17, -0.09, iron)
box(2, 0, 1.42, 0.12, 0.16, 0.04, -0.13, -0.08, iron)

wall(3, 0, [(1.0, 0.95, 1.0, 1.25)])
surround(3, 0, 1.0, 0.95, 1.0, 1.25)
panes(3, 0, 1.0, 0.95, 1.0, 1.25, white)
for x in (0.37, 2.13):
    shutter(3, 0, x, 0.95, 0.5, 1.25, green)
box(3, 0, 2.72, 0, 0.07, 3, 0, 0.08, white, 0.03)

# Planta alta (fila 1): contraventanas, balcón canario, barandilla de hierro y paño casi ciego.
wall(0, 1, [(1.0, 0.95, 1.0, 1.25)])
surround(0, 1, 1.0, 0.95, 1.0, 1.25)
panes(0, 1, 1.0, 0.95, 1.0, 1.25, green)
for x in (0.37, 2.13):
    shutter(0, 1, x, 0.95, 0.5, 1.25, green)
pot(0, 1, 1.15, 0.92)
pot(0, 1, 1.62, 0.92)

wall(1, 1, [(1.0, 0.2, 1.0, 2.05)])
panes(1, 1, 1.0, 0.2, 1.0, 2.05, dark_tea, bars=3)
box(1, 1, 0.2, 0.06, 2.6, 0.13, 0, 0.62, dark_tea, 0.012)
for x in (0.3, 0.98, 1.92, 2.6):
    box(1, 1, x, -0.0, 0.1, 0.09, 0, 0.55, tea, 0.01)
    box(1, 1, x, 0.19, 0.1, 2.25, 0.5, 0.6, dark_tea, 0.012)
box(1, 1, 0.2, 1.06, 2.6, 0.09, 0.49, 0.63, dark_tea, 0.015)
for i in range(19):
    x = 0.42 + i * 0.12
    box(1, 1, x, 0.26, 0.045, 0.8, 0.53, 0.575, tea, 0.014)
    box(1, 1, x - 0.012, 0.58, 0.069, 0.09, 0.52, 0.585, tea, 0.02)
box(1, 1, 0.2, 0.2, 2.6, 0.09, 0.5, 0.61, dark_tea)
box(1, 1, 0.12, 2.4, 2.76, 0.1, 0, 0.7, dark_tea, 0.012)
for i in range(14):
    box(1, 1, 0.16 + i * 0.195, 2.5, 0.15, 0.1, 0, 0.78, clay, 0.05)
pot(1, 1, 0.62, 1.15, 0.56)
pot(1, 1, 2.2, 1.15, 0.56)

wall(2, 1, [(1.0, 0.12, 1.0, 2.13)])
surround(2, 1, 1.0, 0.12, 1.0, 2.13, sill=False)
panes(2, 1, 1.0, 0.12, 1.0, 2.13, white, bars=2)
box(2, 1, 0.75, 0.02, 1.5, 0.1, 0, 0.34, stone, 0.015)
for i in range(13):
    box(2, 1, 0.79 + i * 0.117, 0.12, 0.018, 0.92, 0.3, 0.318, iron, 0.004)
for z in (0.2, 1.02):
    box(2, 1, 0.76, z, 1.48, 0.03, 0.29, 0.33, iron, 0.004)
pot(2, 1, 0.95, 0.13, 0.2)

wall(3, 1, [(1.2, 1.2, 0.6, 0.75)])
surround(3, 1, 1.2, 1.2, 0.6, 0.75)
panes(3, 1, 1.2, 1.2, 0.6, 0.75, dark_tea, leaves=1, drape=False)
box(3, 1, 2.15, 1.9, 0.62, 0.42, 0.04, 0.3, white, 0.02)
box(3, 1, 2.21, 1.95, 0.36, 0.32, 0.29, 0.305, iron, 0.0)
box(3, 1, 2.72, 0, 0.07, 3, 0, 0.08, white, 0.03)

sc.render.engine = 'CYCLES'
c = sc.cycles
c.samples, c.use_denoising, c.max_bounces = 40, False, 4
sc.render.threads_mode, sc.render.threads = 'FIXED', 4
sc.render.resolution_x, sc.render.resolution_y = CELL * 4, CELL * 2
sc.view_settings.view_transform = 'Raw'
sc.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'
sc.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
sc.render.filepath = str(TMP)
vl = sc.view_layers[0]
vl.use_pass_normal = vl.use_pass_material_index = True
world = sc.world = bpy.data.worlds.new('cielo')
nt = world.node_tree
bg = nt.nodes['Background']
geo = nt.nodes.new('ShaderNodeTexCoord')
sep = nt.nodes.new('ShaderNodeSeparateXYZ')
ramp = nt.nodes.new('ShaderNodeValToRGB')
half = nt.nodes.new('ShaderNodeMapRange')
half.inputs['From Min'].default_value = -1
# Calle en sombra abajo, horizonte claro y cielo azul arriba: es lo que reflejan los cristales.
e = ramp.color_ramp.elements
e[0].position, e[0].color = 0.42, (0.5, 0.46, 0.4, 1)
e[1].position, e[1].color = 0.56, (1.25, 1.25, 1.25, 1)
e.new(0.8).color = (0.95, 1.05, 1.2, 1)
nt.links.new(geo.outputs['Generated'], sep.inputs[0])
nt.links.new(sep.outputs['Z'], half.inputs['Value'])
nt.links.new(half.outputs[0], ramp.inputs[0])
nt.links.new(ramp.outputs[0], bg.inputs['Color'])
cam = bpy.data.cameras.new('c')
cam.type, cam.ortho_scale = 'ORTHO', 12
co = bpy.data.objects.new('c', cam)
co.location, co.rotation_euler = (6, -20, 3), (math.pi / 2, 0, 0)
sc.collection.objects.link(co)
sc.camera = co
bpy.ops.render.render(write_still=True)
ch = {k: v.pixels.astype(np.float32) for p in OpenEXR.File(str(TMP), separate_channels=True).parts for k, v in p.channels.items()}
TMP.unlink()
find = lambda end: next(v for k, v in ch.items() if k.endswith(end))
rgb = np.stack([find(f'Combined.{k}') for k in 'RGB'], -1)
mask = find('Material Index.X') if any(k.endswith('Material Index.X') for k in ch) else next(v for k, v in ch.items() if 'ndex' in k)
n = np.stack([find(f'Normal.{k}') for k in 'XYZ'], -1)
print('pared, claridad media', rgb[mask > 0.5].mean(0).round(3))
# La pared se deja casi blanca (cada casa pone su color) y con manchas suaves; lo demás conserva su tono.
wall_ = rgb @ (0.2126, 0.7152, 0.0722)
wall_ = wall_ / wall_[mask > 0.5].mean()
wall_ = np.minimum(0.72 * (wall_ * 0.6 + 0.4), 1)[..., None] * (1.01, 1.0, 0.98)
k = mask.clip(0, 1)[..., None]
rgb = wall_ * k + rgb * 1.5 * (1 - k)
save = lambda a, name, q: Image.fromarray((a.clip(0, 1) * 255 + 0.5).astype('uint8')).save(OUT / name, quality=q, method=6)
save(rgb.clip(0, 1) ** (1 / 2.2), 'fachada.webp', 82)
save(np.stack([n[..., 0] * 0.5 + 0.5, n[..., 2] * 0.5 + 0.5, mask.clip(0, 1)], -1), 'fachada_n.webp', 82)
