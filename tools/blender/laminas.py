#!/usr/bin/env python3
"""Junta las fotos de arboles.py en las láminas que carga el juego (public/plantas).

Uso: python laminas.py CARPETA_FOTOS nombre [nombre…]
  NOMBRE_c.webp  color de las 8 vistas (4×2), con el borde de las hojas extendido hacia fuera
  NOMBRE_n.webp  R,B = inclinación de la superficie; G = transparencia
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / 'public' / 'plantas'
OUT.mkdir(parents=True, exist_ok=True)
index = json.loads((OUT / 'plantas.json').read_text()) if (OUT / 'plantas.json').exists() else {}


def sheet(x):
    return np.concatenate([np.concatenate(list(x[:4]), 1), np.concatenate(list(x[4:]), 1)], 0)


for name in sys.argv[2:]:
    d = np.load(SRC / f'{name}.npz')
    c, n = d['c'].astype(np.float32), d['n'].astype(np.float32)
    # Las copas densas salen muy oscuras: se reparten por todo el rango para no perder matices al comprimir.
    opaque = c[..., 3] > 0.9
    c[..., :3] *= 0.8 / np.percentile(c[..., :3].max(-1)[opaque], 98.5)
    colour, extra = [], []
    for k in range(8):
        a = c[k, ..., 3].clip(0, 1)
        rgb = c[k, ..., :3]
        # Color propio de la hoja: se quita el fondo y se rellena alrededor con el píxel opaco más cercano.
        solid = a > 0.5
        full = rgb / np.maximum(a, 1e-3)[..., None]
        i = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True)
        full = full[i[0], i[1]]
        # Y se suaviza lejos del borde para que comprima bien y los niveles pequeños no tiren a negro.
        soft = nd.gaussian_filter(full, (6, 6, 0))
        near = nd.gaussian_filter(solid.astype(np.float32), 3).clip(0, 1)
        full = np.where(solid[..., None], full, full * near[..., None] + soft * (1 - near[..., None]))
        colour.append(np.clip(full, 0, 1) ** (1 / 2.2))
        nn = n[k][i[0], i[1]]
        nn = nn / np.maximum(np.linalg.norm(nn, axis=-1, keepdims=True), 1e-3)
        nn[~solid] = nd.gaussian_filter(nn, (3, 3, 0))[~solid]
        extra.append(np.stack([nn[..., 0] * 0.5 + 0.5, a, nn[..., 1] * 0.5 + 0.5], -1))
    to = lambda x: Image.fromarray((sheet(np.stack(x)).clip(0, 1) * 255 + 0.5).astype('uint8'))
    to(colour).save(OUT / f'{name}_c.webp', quality=82, method=6)
    to(extra).save(OUT / f'{name}_n.webp', quality=80, method=6, use_sharp_yuv=True)
    w, h = (float(v) for v in d['size'])
    # Altura real de la planta dentro de la foto y brillo medio (para igualar el tono en el juego).
    alpha = c[..., 3]
    top = np.flatnonzero(alpha.max((0, 2)) > 0.3)[0] / alpha.shape[1]
    mean = float((np.minimum(c[..., :3], 1).sum((0, 1, 2)) / alpha.sum()) @ (0.2126, 0.7152, 0.0722))
    index[name] = {'w': round(w, 3), 'h': round(h, 3), 'alto': round(float(h * (1 - top)), 3), 'tono': round(mean, 4)}
    print(name, index[name], [(OUT / f'{name}_{s}.webp').stat().st_size // 1024 for s in 'cn'], 'KB')
(OUT / 'plantas.json').write_text(json.dumps(index, separators=(',', ':')))
