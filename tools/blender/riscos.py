#!/usr/bin/env python3
"""Riscos y peñascos escaneados (Poly Haven, CC0) aligerados en Blender.

Uso: python riscos.py CARPETA_ESCANEOS   → public/materiales/riscos.json, risco_a.webp, risco_a_n.webp, …
El modelo ligero conserva las coordenadas de textura del original: el detalle va en el mapa de relieve.
Solo rehace los escaneos que encuentra en la carpeta; los demás se quedan como estaban.
Las columnas de basalto (`risco_d`) no son un escaneo: se levantan aquí, con la textura de roca del terreno.
"""
import json, math, sys
from pathlib import Path
import bpy
import numpy as np
from PIL import Image

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / 'public' / 'materiales'
JSON = OUT / 'riscos.json'
out = json.loads(JSON.read_text()) if JSON.exists() else {}
# La laja dentada se escaneó a plomo: recostada, se apoya en el talud en vez de colgar sobre el arcén.
LEAN = {'risco_c': math.radians(27)}
for key, scan, lod, tris, size, px_color, px_rel in (
    ('risco_a', 'namaqualand_cliff_02', 2, (3600, 900), None, 1536, 1024),
    ('risco_b', 'namaqualand_cliff_01', 2, (2400, 600), None, 1536, 1024),
    ('pena_a', 'namaqualand_boulder_03', 3, (700, 160), 2.1, 768, 512),
    ('pena_b', 'namaqualand_boulder_02', 3, (600, 140), 2.1, 768, 512),
    ('risco_c', 'mountainside', 3, (3600, 900), None, 1024, 768),
    ('pena_c', 'boulder_01', 3, (900, 180), 2.1, 512, 384),
    ('pena_d', 'rock_07', 3, (500, 120), 2.1, 512, 384),
):
    if not (SRC / scan).exists():
        continue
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
        a = LEAN.get(key, 0)
        turn = np.array([[1, 0, 0], [0, math.cos(a), math.sin(a)], [0, -math.sin(a), math.cos(a)]])
        co = co @ turn.T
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
                nx, ny, nz = turn @ np.array(v.normal)
                n += [round(float(nx), 2), round(float(nz), 2), round(float(-ny), 2)]
                u += t
            idx.append(seen[key_])
        levels.append({'p': p, 'n': n, 'u': u, 'i': idx})
        q = np.array(p).reshape(-1, 3)
        print(key, len(idx) // 3, 'triángulos', len(seen), 'vértices', q.min(0), q.max(0))
    out[key] = levels
    tex = SRC / scan / 'textures'
    diff = next(tex.glob('*diff*'))
    Image.open(diff).convert('RGB').resize((px_color,) * 2, Image.LANCZOS).save(OUT / f'{key}.webp', quality=80 if px_color > 1024 else 72, method=6)
    nor = bpy.data.images.load(str(next(tex.glob('*nor_gl*'))))
    px = np.empty(nor.size[0] * nor.size[1] * 4, np.float32)
    nor.pixels.foreach_get(px)
    px = (px.reshape(nor.size[1], nor.size[0], 4)[::-1, :, :3].clip(0, 1) * 255).astype('uint8')
    Image.fromarray(px).resize((px_rel,) * 2, Image.LANCZOS).save(OUT / f'{key}_n.webp', quality=82 if px_rel > 768 else 74, method=6)


def columns(cell, rows, drums, seed=7):
    """Colada de basalto en columnas: prismas que encajan entre sí, partidos en tambores y rotos a distinta altura."""
    rand = np.random.default_rng(seed)
    L, H = 9.0, 5.2
    dx, dz = cell * math.sqrt(3), cell * 1.5
    jitter = {}

    def corner(x, z):
        # Cada vértice se comparte con sus vecinas: por mucho que se muevan, no quedan rendijas.
        k = (round(x, 2), round(z, 2))
        if k not in jitter:
            jitter[k] = rand.uniform(-0.2, 0.2, 2) * cell
        return x + jitter[k][0], z + jitter[k][1]

    p, n, u, idx = [], [], [], []

    # Relieve ancho de la coronación: la colada se ha ido rompiendo por zonas, no columna a columna.
    wave = rand.uniform(0, 6.3, 3)
    brow = lambda x: 0.66 + 0.2 * math.sin(x * 0.9 + wave[0]) + 0.12 * math.sin(x * 2.1 + wave[1]) + 0.05 * math.sin(x * 4.7 + wave[2])

    def quad(pts, uvs, hub=None):
        a, b, c = (np.array(q) for q in pts[:3])
        nn = np.cross(b - a, c - a)
        nn = nn / (np.linalg.norm(nn) or 1)
        k = len(p) // 3
        for q, t in zip(pts, uvs):
            p.extend(round(float(v), 2) for v in q)
            # Aristas gastadas: la normal se abre un poco hacia fuera en cada canto.
            m = nn
            if hub is not None:
                r = np.array([q[0] - hub[0], 0, q[2] - hub[1]])
                m = nn + 0.55 * r / (np.linalg.norm(r) or 1)
                m = m / np.linalg.norm(m)
            n.extend(round(float(v), 2) for v in m)
            u.extend(round(float(v), 2) for v in t)
        for i in range(1, len(pts) - 1):
            idx.extend((k, k + i, k + i + 1))

    for r in range(rows):
        cz = -r * dz + 0.55
        for c in range(int(L / dx) + 1):
            cx = -L / 2 + c * dx + (dx / 2 if r % 2 else 0)
            # Las de delante se han ido cayendo: quedan tocones; las de atrás llegan arriba.
            end = 1 - 0.55 * max(0, abs(cx) / (L / 2) - 0.55) / 0.45
            top = H * end * brow(cx) * min(1, 0.22 + 0.24 * r + rand.uniform(-0.12, 0.16))
            ring = [corner(cx + cell * math.sin(math.pi / 3 * i), cz + cell * math.cos(math.pi / 3 * i)) for i in range(6)]
            lean = 0.34
            cuts = [-0.8, *np.sort(rand.uniform(0.1, 0.92, drums - 1)) * top, top]
            off = rand.uniform(0, 1)
            for d in range(drums):
                y0, y1 = cuts[d], cuts[d + 1]
                k = 1 - rand.uniform(0, 0.07)
                pts = [(cx + (x - cx) * k, cz + (z - cz) * k) for x, z in ring]
                at = lambda q, y: (q[0], y, q[1] - lean * y)
                run = 0
                for i in range(6):
                    a, b = pts[i], pts[(i + 1) % 6]
                    w = math.dist(a, b)
                    if a[1] + b[1] > 2 * cz - cell * 0.9:
                        quad([at(a, y0), at(b, y0), at(b, y1), at(a, y1)], [((run + off * 3) / 1.8, y0 / 1.8 + off), ((run + w + off * 3) / 1.8, y0 / 1.8 + off), ((run + w + off * 3) / 1.8, y1 / 1.8 + off), ((run + off * 3) / 1.8, y1 / 1.8 + off)], (cx, cz - lean * (y0 + y1) / 2))
                    run += w
                tilt = rand.uniform(-0.25, 0.25, 2) if d == drums - 1 else (0, 0)
                quad([(q[0], y1 + (q[0] - cx) * tilt[0] + (q[1] - cz) * tilt[1], q[1] - lean * y1) for q in pts], [(q[0] / 1.8 + off, q[1] / 1.8) for q in pts])
    q = np.array(p).reshape(-1, 3)
    print('risco_d', len(idx) // 3, 'triángulos', len(q), 'vértices', q.min(0), q.max(0))
    return {'p': p, 'n': n, 'u': u, 'i': idx}


out['risco_d'] = [columns(0.34, 5, 3), columns(0.62, 3, 1)]
JSON.write_text(json.dumps(out, separators=(',', ':')))
