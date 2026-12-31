#!/usr/bin/env python3
"""Dibuja el desgaste del asfalto: public/materiales/grietas.webp (se repite sin costura).

  R  grietas: piel de cocodrilo en las rodadas, longitudinales y transversales
  G  sellados de betún: cordones negros y brillantes que tapan grietas viejas
  B  manchas suaves de aceite y goma
Cubre 6,6 m de ancho por 13,2 m de largo.
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.spatial import cKDTree

OUT = Path(__file__).resolve().parents[2] / 'public' / 'materiales'
W, H = 768, 1536
rng = np.random.default_rng(4)


def noise(sigma):
    n = nd.gaussian_filter(rng.normal(size=(H, W)), sigma, mode='wrap')
    return n / n.std()


y, x = np.mgrid[0:H, 0:W].astype(np.float32)
wx, wy = x + noise(9) * 5 + noise(3) * 1.6, y + noise(9) * 5 + noise(3) * 1.6


def cells(n):
    """Bordes de celdas de Voronoi deformadas: distancia al borde más cercano, en píxeles."""
    p = rng.random((n, 2)) * [H, W]
    every = np.concatenate([p + [a * H, b * W] for a in (-1, 0, 1) for b in (-1, 0, 1)])
    d, _ = cKDTree(every).query(np.stack([wy.ravel(), wx.ravel()], 1), k=2, workers=-1)
    return ((d[:, 1] - d[:, 0]) / 2).reshape(H, W)


line = lambda d, w: np.clip(1.25 - np.abs(d) / w, 0, 1)
rut = np.exp(-((x / W - 0.27) / 0.07) ** 2) + np.exp(-((x / W - 0.73) / 0.07) ** 2)
fine = line(cells(5200), 0.85) * np.clip(rut * 1.3 + noise(45) * 0.55 - 0.75, 0, 1)
coarse = line(cells(150), 1.15) * np.clip(noise(70) * 0.7 + 0.25, 0, 1)
crack, seal = fine * 0.9 + coarse, np.zeros((H, W), np.float32)
# Longitudinales junto al eje y al borde: vagan pero cierran al repetirse.
for at, amp, wide, into in ((0.505, 5, 1.5, 'c'), (0.12, 9, 1.2, 'c'), (0.885, 9, 1.2, 'c'), (0.4, 20, 4.4, 's')):
    w = nd.gaussian_filter1d(rng.normal(size=H), 28 if into == 'c' else 90, mode='wrap')
    w = w / w.std() * amp + nd.gaussian_filter1d(rng.normal(size=H), 4, mode='wrap') * 3
    on = nd.gaussian_filter1d(rng.normal(size=H), 60 if into == 'c' else 150, mode='wrap')
    on = np.clip(on / on.std() * 2 + (0.6 if into == 'c' else 0.3), 0, 1)
    v = line(x - at * W - w[:, None], wide) * on[:, None]
    crack, seal = (np.maximum(crack, v), seal) if into == 'c' else (crack, np.maximum(seal, v))
for at in (0.13, 0.47, 0.81):
    w = nd.gaussian_filter1d(rng.normal(size=W), 16, mode='wrap')
    w = w / w.std() * 6 + nd.gaussian_filter1d(rng.normal(size=W), 3, mode='wrap') * 3
    v = line(y - at * H - w[None, :], 4.6 if at == 0.47 else 1.4)
    crack, seal = (crack, np.maximum(seal, v)) if at == 0.47 else (np.maximum(crack, v), seal)
stain = np.clip(noise(26) * 0.22 + noise(9) * 0.1 + 0.45, 0, 1)
crack, seal = nd.gaussian_filter(crack.clip(0, 1), 0.5, mode='wrap'), nd.gaussian_filter(seal, 0.7, mode='wrap')
out = np.stack([crack, seal, stain], -1)
Image.fromarray((out.clip(0, 1) * 255).astype('uint8')).save(OUT / 'grietas.webp', quality=72, method=6, use_sharp_yuv=True)
print((OUT / 'grietas.webp').stat().st_size // 1024, 'KB')
