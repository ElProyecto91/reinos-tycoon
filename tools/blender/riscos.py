#!/usr/bin/env python3
"""Riscos y peñascos escaneados (Poly Haven, CC0) aligerados en Blender.

Uso: python riscos.py CARPETA_ESCANEOS   → public/materiales/riscos.json, risco_a.webp, risco_a_n.webp, …
El modelo ligero conserva las coordenadas de textura del original: el detalle va en el mapa de relieve.
"""
import json, sys
from pathlib import Path
import bpy
import numpy as np
from PIL import Image

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / 'public' / 'materiales'
out = {}
for key, scan, lod, tris, size in (
    ('risco_a', 'namaqualand_cliff_02', 2, (3600, 900), None),
    ('risco_b', 'namaqualand_cliff_01', 2, (2400, 600), None),
    ('pena_a', 'namaqualand_boulder_03', 3, (700, 160), 2.1),
    ('pena_b', 'namaqualand_boulder_02', 3, (600, 140), 2.1),
):
    levels = []
    for target in tris:
        bpy.ops.wm.open_mainfile(filepath=str(SRC / scan / f'{scan}.blend'), use_scripts=False)
        o = bpy.data.objects[f'{scan}_LOD{lod}']
        dec = o.modifiers.new('aligerar', 'DECIMATE')
        tri = o.modifiers.new('tri', 'TRIANGULATE')
        dec.ratio = target / sum(len(p.vertices) - 2 for p in o.data.polygons)
        scene = bpy.data.scenes.new('x')
        bpy.context.window.scene = scene
        scene.collection.objects.link(o)
        o.hide_viewport = False
        o.hide_set(False)
        me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        uv = me.uv_layers.active.data
        # Los peñascos se llevan a un largo común y se centran; los riscos conservan su medida real.
        co = np.array([v.co for v in me.vertices])
        k = size / np.ptp(co, 0).max() if size else 1
        mid = [*(co.min(0) + co.max(0))[:2] / 2, 0] if size else [0, 0, 0]
        co = (co - mid) * k
        seen, p, n, u, idx = {}, [], [], [], []
        for loop in me.loops:
            v = me.vertices[loop.vertex_index]
            t = tuple(round(c, 4) for c in uv[loop.index].uv)
            key_ = (loop.vertex_index, t)
            if key_ not in seen:
                seen[key_] = len(seen)
                # De Blender (z arriba) a la escena del juego (y arriba); el frente mira a +z.
                x, y, z = co[loop.vertex_index]
                p += [round(float(x), 3), round(float(z), 3), round(float(-y), 3)]
                n += [round(v.normal.x, 2), round(v.normal.z, 2), round(-v.normal.y, 2)]
                u += t
            idx.append(seen[key_])
        levels.append({'p': p, 'n': n, 'u': u, 'i': idx})
        q = np.array(p).reshape(-1, 3)
        print(key, len(idx) // 3, 'triángulos', len(seen), 'vértices', q.min(0), q.max(0))
    out[key] = levels
    tex = SRC / scan / 'textures'
    diff = next(tex.glob('*diff*'))
    Image.open(diff).convert('RGB').resize((768 if size else 1536,) * 2, Image.LANCZOS).save(OUT / f'{key}.webp', quality=80, method=6)
    nor = bpy.data.images.load(str(next(tex.glob('*nor_gl*'))))
    px = np.empty(nor.size[0] * nor.size[1] * 4, np.float32)
    nor.pixels.foreach_get(px)
    px = (px.reshape(nor.size[1], nor.size[0], 4)[::-1, :, :3].clip(0, 1) * 255).astype('uint8')
    Image.fromarray(px).resize((512 if size else 1024,) * 2, Image.LANCZOS).save(OUT / f'{key}_n.webp', quality=82, method=6)
(OUT / 'riscos.json').write_text(json.dumps(out, separators=(',', ':')))
