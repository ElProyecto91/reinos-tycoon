#!/usr/bin/env python3
"""Corrige las islas del logo y saca de él los iconos de la app.

  original.webp  Dibujo recibido. Traía una isla inventada entre Gran Canaria y Fuerteventura y le faltaba La Graciosa.
  costa.json     Costa real de las ocho islas (Natural Earth 1:10m, dominio público), en grados.

Uso:  pip install pillow numpy scipy && python tools/logo/logo.py
"""
import json, math, os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage, sparse
from scipy.sparse.linalg import spsolve

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'icons')
SS = 8                                # sobremuestreo del dibujo de las islas
BOX = (838, 96, 1122, 234)            # recuadro de las islas en el original
WEST, EAST, MID_Y = 840, 1112, 171    # de la punta de La Palma a la de Lanzarote, y altura del centro
DARK = (11, 13, 16)                   # el fondo de la app


def sky(rgb):
    """Borra las islas viejas y su sombra: rellena con el degradado del cielo que las rodea."""
    x0, y0, x1, y1 = BOX
    part = rgb[y0 - 20:y1 + 20, x0 - 20:x1 + 20].astype(float)
    strong = (part[..., 0] > 170) & (part[..., 1] > 130) & (part[..., 2] < 90)
    label, _ = ndimage.label(strong)
    hole = np.zeros(strong.shape, bool)
    for i, where in enumerate(ndimage.find_objects(label), 1):
        # Lo que toca el borde del recuadro es el arco, que se queda; las motas sueltas son sus puntas.
        if (label[where] == i).sum() > 60 and where[0].start > 0 and where[0].stop < strong.shape[0] and where[1].start > 0 and where[1].stop < strong.shape[1]:
            hole |= label == i
    arc = ndimage.binary_dilation(strong & ~hole, iterations=4)
    hole = ndimage.binary_dilation(hole, iterations=13) & ~arc
    hole[[0, -1]] = hole[:, [0, -1]] = False
    idx = -np.ones(hole.shape, int)
    idx[hole] = np.arange(hole.sum())
    ys, xs = np.nonzero(hole)
    a = sparse.lil_matrix((len(ys), len(ys)))
    b = np.zeros((len(ys), 3))
    for k, (y, x) in enumerate(zip(ys, xs)):
        a[k, k] = 4
        for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0)):
            j = idx[y + dy, x + dx]
            if j >= 0:
                a[k, j] = -1
            else:
                b[k] += part[y + dy, x + dx]
    a = a.tocsr()
    for c in range(3):
        part[..., c][hole] = spsolve(a, b[:, c])
    out = rgb.copy()
    out[y0 - 20:y1 + 20, x0 - 20:x1 + 20] = np.clip(part, 0, 255)
    return out


def islands(size):
    """Máscara de las islas a su sitio y escala reales entre sí."""
    coast = json.load(open(os.path.join(HERE, 'costa.json')))
    flat = [[(x * math.cos(math.radians(28.4)), -y) for x, y in p] for p in coast]
    xs = [x for p in flat for x, _ in p]
    ys = [y for p in flat for _, y in p]
    k = (EAST - WEST) / (max(xs) - min(xs))
    mid = (max(ys) + min(ys)) / 2
    mask = Image.new('L', (size[0] * SS, size[1] * SS))
    d = ImageDraw.Draw(mask)
    for p in flat:
        q = [((WEST + (x - min(xs)) * k) * SS, (MID_Y + (y - mid) * k) * SS) for x, y in p]
        if max(y for _, y in p) < -29.2:
            # A este tamaño, La Graciosa se pegaría a Lanzarote y apenas se vería: un poco más al norte y más gruesa.
            q = [(x - SS, y - 3.5 * SS) for x, y in q]
            d.line(q + q[:1], fill=255, width=round(1.6 * SS), joint='curve')
        d.polygon(q, fill=255)
    return mask.resize(size, Image.LANCZOS)


def frame(rgb):
    """Silueta del marco amarillo, medida fila a fila: fuera queda transparente."""
    gold = ndimage.binary_opening(rgb[..., 0] > 120, iterations=1)   # alrededor todo es casi negro
    rows = [y for y in range(len(gold)) if gold[y].sum() > 8]
    left = np.array([np.argmax(gold[y]) for y in rows], float)
    right = np.array([gold.shape[1] - np.argmax(gold[y, ::-1]) for y in rows], float)
    left, right = (ndimage.median_filter(v, 5, mode='nearest') for v in (left, right))
    k = 4
    edge = [((x + 0.5) * k, (y + 0.5) * k) for x, y in zip(left, rows)] + [((x - 0.5) * k, (y + 0.5) * k) for x, y in zip(right[::-1], rows[::-1])]
    size = (gold.shape[1], gold.shape[0])
    mask = Image.new('L', (size[0] * k, size[1] * k))
    ImageDraw.Draw(mask).polygon(edge, fill=255)
    return mask.resize(size, Image.LANCZOS), (int(left.min()), rows[0], int(right.max()), rows[-1])


def main():
    src = Image.open(os.path.join(HERE, 'original.webp')).convert('RGB')
    im = Image.fromarray(sky(np.asarray(src)))
    mask = islands(im.size)
    shade = mask.filter(ImageFilter.GaussianBlur(4)).point(lambda v: min(150, int(v * 0.9)))
    im = Image.composite(Image.new('RGB', im.size, (3, 22, 52)), im, shade)
    im = Image.composite(Image.new('RGB', im.size, (254, 205, 12)), im, mask)
    cut = im.convert('RGBA')
    outline, (x0, y0, x1, y1) = frame(np.asarray(src))
    cut.putalpha(outline)
    side = max(x1 - x0, y1 - y0) + 2
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    cut = cut.crop((cx - side // 2, cy - side // 2, cx - side // 2 + side, cy - side // 2 + side))

    def icon(name, px, scale=1.0, solid=False):
        inner = round(px * scale)
        art = cut.resize((inner, inner), Image.LANCZOS)
        if px <= 192:
            art = art.filter(ImageFilter.UnsharpMask(0.6, 60, 2))
        page = Image.new('RGBA', (px, px), (*DARK, 255) if solid else (*DARK, 0))
        page.alpha_composite(art, ((px - inner) // 2, (px - inner) // 2))
        page = page.convert('RGB') if solid else page
        page.save(os.path.join(OUT, name), **({'quality': 90, 'method': 6} if name.endswith('webp') else {'optimize': True}))

    icon('logo.webp', 720)
    icon('logo-48.png', 48)
    icon('logo-192.png', 192)
    icon('logo-512.png', 512)
    icon('logo-apple-180.png', 180, 0.96, True)
    # Android recorta en círculo: así el rótulo entero cae dentro de la zona que nunca se corta.
    icon('logo-recortable-512.png', 512, 0.76, True)
    im.save(os.path.join(HERE, 'logo.webp'), quality=95, method=6)


main()
