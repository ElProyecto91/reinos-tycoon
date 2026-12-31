#!/usr/bin/env python3
"""Fotografía plantas escaneadas desde varios ángulos con Blender (Cycles) para usarlas en el juego.

Uso: python arboles.py CARPETA_ESCANEOS SALIDA nombre [nombre…]
     (Python con el módulo `bpy`; escaneos .blend de Poly Haven, CC0)

De cada planta salen 8 fotos ortográficas alrededor del tronco, guardadas en SALIDA/NOMBRE.npz:
  c  color con la sombra propia de la copa (luz de cielo uniforme) y transparencia
  n  relieve: normales en el espacio de la cámara, para que el sol del juego la ilumine
Después, laminas.py las junta en los archivos que carga el juego.
"""
import json, math, os, random, re, sys, time
from pathlib import Path
import bpy
import numpy as np
import OpenEXR
from mathutils import Vector

VIEWS = 8
SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
# nombre → (escaneo, objeto que contiene, celda ancho, alto)
PLANTS = json.loads((Path(__file__).parent / 'plantas.json').read_text())


def load(scan, pick):
    """Abre el escaneo y deja solo el objeto pedido."""
    bpy.ops.wm.open_mainfile(filepath=str(SRC / scan / f'{scan}.blend'), use_scripts=False)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    names = sorted(o.name for o in meshes)
    keep = [o for o in meshes if not pick or re.search(pick + '$', o.name)]
    for o in list(bpy.data.objects):
        if o not in keep:
            bpy.data.objects.remove(o)
    scene = bpy.data.scenes.new('fotos')
    bpy.context.window.scene = scene
    for o in keep:
        scene.collection.objects.link(o)
        o.hide_render = o.hide_viewport = False
        o.hide_set(False)
        o.location = (0, 0, 0)
    return keep, names


def tuft(objs, spec):
    """Reparte copias de varias matas pequeñas en un corro: más densas y altas en el centro."""
    rand = random.Random(spec['semilla'])
    out = []
    for _ in range(spec['matas']):
        o = rand.choice(objs)
        c = bpy.data.objects.new('mata', o.data)
        r, a = spec['radio'] * rand.random() ** 0.7, rand.random() * 2 * math.pi
        size = rand.uniform(0.75, 1.25) * (1.25 - 0.5 * r / spec['radio'])
        c.location = (math.cos(a) * r, math.sin(a) * r, 0)
        c.rotation_euler = (rand.uniform(-0.15, 0.15), rand.uniform(-0.15, 0.15), rand.random() * 6.283)
        c.scale = (size, size, size)
        bpy.context.scene.collection.objects.link(c)
        out.append(c)
    for o in objs:
        bpy.data.objects.remove(o)
    return out


def bounds(objs):
    bpy.context.view_layer.update()
    pts = []
    for o in objs:
        co = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get('co', co)
        m = np.array(o.matrix_world)
        pts.append(co.reshape(-1, 3)[:: max(1, len(co) // 600000)] @ m[:3, :3].T + m[:3, 3])
    return np.concatenate(pts)


def shoot(name, spec):
    objs, names = load(spec['escaneo'], spec.get('objeto'))
    if not objs:
        print('objetos:', names)
        return
    if 'matas' in spec:
        objs = tuft(objs, spec)
    pts = bounds(objs)
    base = pts[pts[:, 2] < pts[:, 2].min() + 0.06 * np.ptp(pts[:, 2])]
    cx, cy = np.median(base[:, 0]), np.median(base[:, 1])
    z0, z1 = float(np.percentile(pts[:, 2], 0.05)), float(pts[:, 2].max())
    r = float(np.percentile(np.hypot(pts[:, 0] - cx, pts[:, 1] - cy), 99.9)) * 1.02
    h = (z1 - z0) * 1.02
    # Vistas desde arriba, las matas de delante quedan por debajo del centro: se baja el encuadre.
    if 'matas' in spec:
        low = r * spec['picado'] * 0.8
        z0, h = z0 - low, h + low
    w, hh = spec['celda']
    # La celda se ajusta a la planta sin deformarla.
    span = max(2 * r, h * w / hh)
    tall = span * hh / w
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    c = sc.cycles
    c.samples = spec.get('muestras', 48)
    c.use_denoising = False
    c.use_adaptive_sampling = True
    c.max_bounces = 6
    c.diffuse_bounces = 3
    c.transparent_max_bounces = 48
    c.transmission_bounces = 3
    sc.render.film_transparent = True
    c.pixel_filter_type = 'BLACKMAN_HARRIS'
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = int(os.environ.get("HILOS", 4))
    sc.render.use_persistent_data = True
    sc.render.resolution_x, sc.render.resolution_y = w, hh
    sc.view_settings.view_transform = 'Raw'
    sc.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'
    sc.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
    sc.render.image_settings.color_depth = '16'
    sc.view_layers[0].use_pass_normal = True
    world = bpy.data.worlds.new('cielo')
    # Cielo uniforme arriba y rebote tenue del suelo: solo sombra propia, sin dirección.
    nt = world.node_tree
    bg = nt.nodes['Background']
    bg.inputs['Color'].default_value = (1, 1, 1, 1)
    geo = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    ramp = nt.nodes.new('ShaderNodeMapRange')
    ramp.inputs['From Min'].default_value = -0.3
    ramp.inputs['From Max'].default_value = 0.3
    ramp.inputs['To Min'].default_value = 0.35
    ramp.inputs['To Max'].default_value = 1.1
    nt.links.new(geo.outputs['Generated'], sep.inputs[0])
    nt.links.new(sep.outputs['Z'], ramp.inputs['Value'])
    nt.links.new(ramp.outputs[0], bg.inputs['Strength'])
    sc.world = world
    cam = bpy.data.cameras.new('c')
    cam.type = 'ORTHO'
    cam.ortho_scale = max(span, tall)
    cam.clip_end = 500
    co = bpy.data.objects.new('c', cam)
    sc.collection.objects.link(co)
    sc.camera = co
    colour, normal = [], []
    path = OUT / f'_{name}.exr'
    sc.render.filepath = str(path)
    began = time.time()
    for k in range(VIEWS):
        a = 2 * math.pi * k / VIEWS
        d = Vector((math.sin(a), -math.cos(a), spec.get('picado', 0.1)))
        co.location = Vector((cx, cy, z0 + tall / 2)) + d * 100
        co.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        bpy.context.view_layer.update()
        bpy.ops.render.render(write_still=True)
        ch = {c: v.pixels.astype(np.float32) for part in OpenEXR.File(str(path), separate_channels=True).parts for c, v in part.channels.items()}
        find = lambda end: next(v for c, v in ch.items() if c.endswith(end))
        colour.append(np.stack([find(f'Combined.{x}') for x in 'RGBA'], -1))
        n = np.stack([find(f'Normal.{x}') for x in 'XYZ'], -1)
        normal.append(n @ np.array(co.matrix_world.to_3x3()))  # de mundo a cámara
    path.unlink()
    np.savez_compressed(OUT / f'{name}.npz', c=np.stack(colour).astype(np.float16), n=np.stack(normal).astype(np.float16), size=np.array([span, tall]))
    print(f'{name}: {span:.2f}×{tall:.2f} m, planta de {h:.2f} m, {time.time() - began:.0f} s', flush=True)


OUT.mkdir(parents=True, exist_ok=True)
for n in sys.argv[3:]:
    shoot(n, PLANTS[n])
