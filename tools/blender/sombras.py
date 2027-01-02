#!/usr/bin/env python3
"""Hornea en Blender (Cycles) la oclusión ambiental de cada carrocería.

Uso: python sombras.py coches.json  (de coches.ts) → public/coches/NOMBRE.webp
Ilumina el coche un cielo uniforme sobre el suelo: se oscurecen los bajos, bajo el alerón y junto a las aletas.
"""
import json, math, sys
from pathlib import Path
import bpy
import numpy as np
from PIL import Image
from scipy import ndimage as nd

OUT = Path(__file__).resolve().parents[2] / 'public' / 'coches'
OUT.mkdir(parents=True, exist_ok=True)
W, H = 512, 724


def mesh(name, d):
    p = np.array(d['p']).reshape(-1, 3)[:, [0, 2, 1]] * (1, -1, 1)  # de y arriba a z arriba
    keys, idx = np.unique(p.round(4), axis=0, return_inverse=True)
    me = bpy.data.meshes.new(name)
    tri = idx.reshape(-1, 3)
    ok = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    me.from_pydata(keys.tolist(), [], tri[ok].tolist())
    me.uv_layers.new(name='uv').uv.foreach_set('vector', np.array(d['u']).reshape(-1, 3, 2)[ok].ravel().astype(np.float32))
    me.shade_smooth()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def bake(o):
    img = bpy.data.images.new('ao', W, H, float_buffer=True, alpha=True)
    img.generated_color = (0, 0, 0, 0)
    mat = bpy.data.materials.new('m')
    node = mat.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = img
    mat.node_tree.nodes.active = node
    o.data.materials.clear()
    o.data.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type='AO', margin=0, use_clear=True)
    px = np.empty(W * H * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(H, W, 4)[::-1]
    return px[..., 0], px[..., 3] > 0.5


for name, c in json.loads(Path(sys.argv[1]).read_text()).items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 96
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = 4
    sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = 1.6
    bpy.ops.mesh.primitive_plane_add(size=20)
    for z in (c['wb'], -c['wb']):
        for s in (1, -1):
            bpy.ops.mesh.primitive_cylinder_add(radius=c['wheel'], depth=0.2, location=(s * (c['half'] - 0.12), -z, c['wheel']), rotation=(0, math.pi / 2, 0))
    w = c['wing']
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -w['z'], w['y']))
    bpy.context.object.scale = (w['span'], w['chord'], 0.02)
    shell, flares = mesh('chapa', c['shell']), mesh('aletas', c['flares'])
    # La chapa que tapan las aletas quedaría negra: cada pieza se hornea con sus propios puntos del plano.
    fa, fm = bake(flares)
    flares.hide_render = True
    a, m = bake(shell)
    flares.hide_render = False
    a = np.where(fm, fa, a)
    m = m | fm
    i = nd.distance_transform_edt(~m, return_distances=False, return_indices=True)
    a = nd.gaussian_filter(a[i[0], i[1]], 0.8)
    Image.fromarray((a.clip(0, 1) * 255).astype('uint8')).save(OUT / f'{name}.webp', quality=78, method=6)
    print(name, 'media', a[m].mean().round(2), 'mín', a[m].min().round(2), (OUT / f'{name}.webp').stat().st_size // 1024, 'KB', flush=True)
