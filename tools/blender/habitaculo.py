#!/usr/bin/env python3
"""Modela en Blender el interior del coche: baquets, salpicadero, mandos y una tripulación de verdad.

Uso: python habitaculo.py CARPETA_ROCKETBOX → public/coches/interior.{json,bin,webp}
Los cuerpos salen de la biblioteca Rocketbox de Microsoft (MIT): se sientan, se visten con mono, guantes, HANS y
arnés, y llevan un casco modelado aquí. Medidas en metros: x hacia la izquierda, y altura desde el suelo, z adelante.
Cada vértice guarda quién lo mueve (volante, cabeza del piloto, cabeza del copiloto) para animarlo en el juego.
"""
import json, math, sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from PIL import Image, ImageDraw, ImageFilter, ImageFont

import salpicaderos
import subida

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]).resolve() / 'Assets/Avatars/Professions/Construction_Male_02'
OUT = ROOT / 'public' / 'coches'
FONT = ROOT / 'node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff2'
SIZE = 1024
CELL = {
    'mono': (0, 0, 512, 512), 'cabeza': (512, 0, 256, 256), 'baquet': (768, 0, 256, 256), 'casco': (512, 256, 512, 256),
    'carbono': (768, 512, 256, 256), 'notas': (512, 512, 256, 256),
    'alisio': (0, 640, 256, 64), 'cumbre': (256, 640, 256, 64), 'rally': (0, 704, 256, 64), 'bandera': (256, 704, 96, 64),
    'aro': (0, 512, 128, 64), 'claxon': (128, 512, 128, 128), 'centro': (256, 512, 128, 128), 'reloj': (384, 512, 128, 128),
    'botones': (0, 768, 512, 64), 'rotulos': (0, 832, 512, 64), 'placa': (512, 768, 384, 58), 'puerta': (512, 832, 384, 128), 'jaula': (0, 896, 256, 48),
    'blanco': (1000, 1000, 24, 24),
}
V = lambda *a: np.array(a, float)
unit = lambda v: v / max(1e-9, np.linalg.norm(v))

# ---------------------------------------------------------------- piezas: (vértices, caras, uv por esquina, color, mov, tipo)
parts = []
#: Tipos: 0 mate, 1 mono, 2 casco (barniz), 3 metal, 4 pantalla con luz propia, 5 piel, 6 flocado, 7 vinilo, 8 carbono, 9 espuma, 10 pintura, 11 cinta, 12 espejo.
#: Cada pieza es de los tres habitáculos (−1) o de uno, y puede ser fina: esas solo se dibujan con la cámara dentro.
TAG = dict(variant=-1, fine=False)


def tag(variant=None, fine=None):
    if variant is None and fine is None:
        TAG.update(variant=-1, fine=False)
    if variant is not None:
        TAG.update(variant=variant, fine=False)
    if fine is not None:
        TAG['fine'] = fine


def cell_uv(cell, u, v):
    x, y, w, h = CELL[cell]
    return (x + 1 + np.clip(u, 0, 1) * (w - 2)) / SIZE, 1 - (y + 1 + (1 - np.clip(v, 0, 1)) * (h - 2)) / SIZE


BONES = [f'{w} {b}' for w in 'AB' for b in subida.PEOPLE_BONES] + subida.EXTRA
BONE = {b: i for i, b in enumerate(BONES)}


def add(co, faces, uv=None, cell='blanco', colour=(1, 1, 1), mov=None, kind=0, sharp=0.7, rig=None):
    """`uv`: función (vértice, posición) → (u, v), o lista por cara y esquina; `mov`: pesos por vértice (volante, cabeza 1, cabeza 2);
    `rig`: hueso que lo lleva en la subida al coche, o pesos por vértice."""
    co = np.asarray(co, float)
    w = np.zeros((len(co), len(BONES)), np.float32)
    if isinstance(rig, str):
        w[:, BONE[rig]] = 1
    elif rig is not None:
        w[:] = rig
    parts.append(dict(rig=w, co=co, faces=faces, uv=uv, cell=cell, colour=colour, mov=np.zeros((len(co), 3)) if mov is None else np.asarray(mov, float), kind=kind, sharp=sharp, **TAG))


def from_blender(o, bevel=0.0, levels=0, ratio=None):
    if bevel:
        b = o.modifiers.new('b', 'BEVEL')
        b.width, b.segments, b.limit_method, b.angle_limit = bevel, 2, 'ANGLE', 0.6
    if levels:
        s = o.modifiers.new('s', 'SUBSURF')
        s.levels = s.render_levels = levels
    if ratio:
        o.modifiers.new('d', 'DECIMATE').ratio = ratio
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    m = np.array(o.matrix_world)
    co = np.array([v.co for v in me.vertices]) @ m[:3, :3].T + m[:3, 3]
    faces = [list(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(o)
    return co, faces


def rot(axis, a):
    return np.array(Matrix.Rotation(a, 3, Vector(axis)))


def box(c, size, colour, tilt=0.0, yaw=0.0, bevel=0.0, **k):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True, location=False, rotation=False)
    co, f = from_blender(o, bevel)
    add(co @ (rot((0, 1, 0), yaw) @ rot((1, 0, 0), tilt)).T + V(*c), f, colour=colour, **k)


def tube(points, r, colour, n=8, closed=False, caps=True, **k):
    """Tubo que sigue los puntos dados."""
    p = np.array(points, float)
    m = len(p)
    if closed:
        t = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    else:
        t = np.gradient(p, axis=0)
    rs = np.broadcast_to(np.asarray(r, float), (m,))
    side = unit(np.cross(t[0], (0.3, 0.9, 0.31)))
    co = []
    for i in range(m):
        d = unit(t[i])
        side = unit(side - d * side.dot(d))
        up = np.cross(d, side)
        co += [p[i] + rs[i] * (math.cos(a) * side + math.sin(a) * up) for a in np.linspace(0, math.tau, n, endpoint=False)]
    f = [[i * n + j, i * n + (j + 1) % n, ((i + 1) % m) * n + (j + 1) % n, ((i + 1) % m) * n + j] for i in range(m if closed else m - 1) for j in range(n)]
    if caps and not closed:
        f += [list(range(n))[::-1], [(m - 1) * n + j for j in range(n)]]
    mov = k.pop('mov', None)
    if callable(mov):
        mov = np.array([mov(v) for v in co])
    elif mov is not None:
        mov = np.tile(mov, (len(co), 1))
    add(co, f, colour=colour, mov=mov, **k)


def curve(points, n=20):
    p = np.array(points, float)
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for t in np.linspace(0, len(p) - 1, n):
        i = min(int(t), len(p) - 2)
        s = t - i
        a, b, c, d = q[i:i + 4]
        out.append(0.5 * (2 * b + (c - a) * s + (2 * a - 5 * b + 4 * c - d) * s * s + (3 * b - a - 3 * c + d) * s ** 3))
    return np.array(out)


def grid(fn, nu, nv, thick=0.0, back=None, flip=False, **k):
    """Superficie paramétrica fn(u, v) → punto, con u y v de 0 a 1; `thick` le da grosor hacia atrás."""
    us, vs = np.linspace(0, 1, nu), np.linspace(0, 1, nv)
    co = np.array([fn(u, v) for v in vs for u in us])
    f = [[j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i] for j in range(nv - 1) for i in range(nu - 1)]
    if flip:
        f = [q[::-1] for q in f]
    uvs = [[(us[i % nu], vs[i // nu]) for i in q] for q in f]
    add(co, f, uv=uvs, **k)
    if not thick:
        return
    normal = np.zeros_like(co)
    for q in f:
        normal[q] += np.cross(co[q[1]] - co[q[0]], co[q[2]] - co[q[0]])
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-12
    behind = co - normal * thick
    rim = [i for i in range(nu)] + [j * nu + nu - 1 for j in range(1, nv)] + [(nv - 1) * nu + i for i in range(nu - 2, -1, -1)] + [j * nu for j in range(nv - 2, 0, -1)]
    n = len(co)
    g = [q[::-1] for q in f]
    edge = [[rim[i], rim[(i + 1) % len(rim)], n + rim[(i + 1) % len(rim)], n + rim[i]] for i in range(len(rim))]
    if not flip:
        edge = [e[::-1] for e in edge]
    add(np.vstack([co, behind]), [[i + n for i in q] for q in g] + edge, colour=back or k.get('colour', (1, 1, 1)), kind=k.get('kind', 0), rig=k.get('rig') if isinstance(k.get('rig'), str) else None)


# ---------------------------------------------------------------- lámina de texturas
def shrink(im, w, h):
    """Reduce color y alfa por separado: aquí el alfa no es transparencia, marca lo que se tiñe."""
    return Image.merge('RGBA', [c.resize((w, h), Image.LANCZOS) for c in im.split()])


def sheet():
    im = Image.new('RGBA', (SIZE, SIZE), (255, 255, 255, 0))
    font = lambda s: ImageFont.truetype(str(FONT), s)
    tx = SRC / 'Textures'
    n = np.asarray(Image.open(tx / 'm101_body_normal.tga').convert('RGB').resize((1024, 1024), Image.LANCZOS), np.float32) / 127.5 - 1
    fold = np.gradient(n[..., 0], axis=1) - np.gradient(n[..., 1], axis=0)
    a = np.asarray(Image.open(tx / 'm101_body_color.tga').convert('RGB').resize((1024, 1024), Image.LANCZOS), np.float32) / 255
    lum = a @ V(0.3, 0.59, 0.11)
    blue = np.clip((a[..., 2] - a[..., 0] - 0.12) / 0.12, 0, 1)
    skin = np.clip((a[..., 0] - a[..., 2] - 0.12) / 0.1, 0, 1) * (np.arange(1024)[:, None] > 800)
    out = np.empty((1024, 1024, 4), np.float32)
    light = np.clip(1 - fold * 2.6, 0.55, 1.25)
    cloth = np.clip((lum / 0.36) ** 0.8, 0.35, 1.25) * light * 0.86
    out[..., :3] = np.clip(lum[..., None] * light[..., None] * 1.25, 0, 1)  # cuello ignífugo claro
    out[..., :3] = out[..., :3] * (1 - blue[..., None]) + np.clip(cloth, 0, 1)[..., None] * blue[..., None]
    # Guantes: negros con costuras; botas: negras con ribete claro.
    glove = np.clip(0.4 + (lum - 0.62) * 0.5, 0.22, 0.55) * np.clip(light, 0.8, 1.1)
    out[..., :3] = out[..., :3] * (1 - skin[..., None]) + glove[..., None] * skin[..., None]
    boots = np.zeros((1024, 1024), bool)
    boots[750:, 200:820] = True
    boots &= blue < 0.3
    belt = np.zeros_like(boots)
    belt[790:890, 330:690] = True
    out[boots & ~belt, :3] = np.clip(lum[boots & ~belt, None] * 0.35, 0.03, 0.4)
    out[..., 3] = blue
    out[belt & (blue < 0.5), 3] = 1  # el cinturón del mono, del mismo color
    # La pechera que asomaba por el cuello pasa a ser parte del mono, con su cremallera.
    chest = np.zeros_like(boots)
    chest[430:630, 440:585] = True
    chest &= blue < 0.5
    out[chest, :3] = np.clip(lum[chest, None] * 1.0, 0.25, 0.85)
    out[chest, 3] = 1
    # Franjas claras de equipo en mangas y perneras, que siguen los pliegues.
    for u0, u1, v0, v1, tone in ((0.105, 0.135, 0.47, 0.83, (0.93, 0.93, 0.9)), (0.138, 0.146, 0.47, 0.83, (0.85, 0.1, 0.07)), (0.105, 0.135, 0.0, 0.44, (0.93, 0.93, 0.9)), (0.138, 0.146, 0.0, 0.44, (0.85, 0.1, 0.07))):
        for m in (False, True):
            a0, a1 = (1 - u1, 1 - u0) if m else (u0, u1)
            sl = (slice(int(v0 * 1024), int(v1 * 1024)), slice(int(a0 * 1024), int(a1 * 1024)))
            k = (blue[sl] > 0.4)[..., None]
            shade_ = np.clip(cloth[sl] * 1.25, 0.2, 1.1)[..., None] * V(*tone)
            out[sl][..., :3] = np.where(k, shade_, out[sl][..., :3])
            out[sl][..., 3:] = np.where(k, 0, out[sl][..., 3:])
    im.paste(shrink(Image.fromarray((out.clip(0, 1) * 255).astype(np.uint8), 'RGBA'), 512, 512), CELL['mono'][:2])
    # Cara: solo se ve la franja de los ojos; el resto, verdugo ignífugo.
    h = np.asarray(Image.open(tx / 'm101_head_color.tga').convert('RGB').resize((512, 512), Image.LANCZOS), np.float32) / 255
    y, x = np.mgrid[0:512, 0:512] / 512
    eyes = np.clip((1 - ((x - 0.5) / 0.19) ** 2 - ((y - 0.27) / 0.085) ** 2) * 6, 0, 1)
    eyes = np.maximum(eyes, ((y > 0.58) & (x < 0.36)).astype(float))
    knit = 0.8 + 0.05 * np.sin(x * 512 * 1.6) * np.sin(y * 512 * 1.6)
    h = h * eyes[..., None] + knit[..., None] * V(0.93, 0.93, 0.9) * (1 - eyes[..., None])
    im.paste(Image.fromarray((h.clip(0, 1) * 255).astype(np.uint8)).resize((256, 256), Image.LANCZOS), CELL['cabeza'][:2])
    im.paste(0, CELL['cabeza'][:2], Image.new('L', (256, 256), 0))
    rng = np.random.default_rng(3)

    def paint(cell, fn, k=4):
        x, y, w, hh = CELL[cell]
        c = Image.new('RGBA', (w * k, hh * k), (0, 0, 0, 0))
        fn(c, ImageDraw.Draw(c), w * k, hh * k, k)
        im.paste(shrink(c, w, hh), (x, y))

    def text(d, xy, s, size, fill, anchor='mm'):
        d.text(xy, s, font=font(size), fill=fill, anchor=anchor)

    # Casco: base del color elegido (alfa 1) con franjas, rótulos y bandera. u = vuelta (0,5 = frente), v = altura.
    def helmet(c, d, w, h, k):
        d.rectangle((0, 0, w, h), fill=(255, 255, 255, 255))
        for s in (0, 1):
            fx = lambda u: u * w if s else (1 - u) * w
            d.polygon([(fx(0.5), h * 0.1), (fx(0.68), h * 0.2), (fx(0.99), h * 0.42), (fx(0.99), h * 0.56), (fx(0.7), h * 0.36), (fx(0.5), h * 0.22)], fill=(200, 26, 20, 0))
            d.polygon([(fx(0.5), h * 0.24), (fx(0.7), h * 0.385), (fx(0.99), h * 0.59), (fx(0.99), h * 0.62), (fx(0.7), h * 0.42), (fx(0.5), h * 0.27)], fill=(18, 20, 24, 0))
            cx = fx(0.72)
            text(d, (cx, h * 0.66), 'ALISIO', 26 * k // 2, (18, 20, 24, 0))
            for i, col in enumerate([(245, 245, 245, 0), (7, 104, 169, 0), (252, 209, 22, 0)]):
                a0 = fx(0.86) + (i - 1.5) * 7 * k
                d.rectangle((a0, h * 0.72, a0 + 7 * k, h * 0.79), fill=col)
        text(d, (w * 0.5, h * 0.06), 'RALLY CANARIAS', 9 * k, (18, 20, 24, 0))
    paint('casco', helmet)

    # Baquet: tejido técnico con acolchado cosido y rótulo en el cabezal.
    def seat(c, d, w, h, k):
        g = rng.normal(0, 5, (h, w)) + 30 + 5 * ((np.mgrid[0:h, 0:w][0] // 3 + np.mgrid[0:h, 0:w][1] // 3) % 2)
        c.paste(Image.fromarray(np.dstack([g, g, g * 1.06, g * 0]).clip(0, 255).astype(np.uint8), 'RGBA'))
        d = ImageDraw.Draw(c)
        for i in range(1, 13):
            d.line((w * 0.24, h * (0.2 + i * 0.058), w * 0.76, h * (0.2 + i * 0.058)), fill=(12, 12, 13, 0), width=5)
        for x in (0.24, 0.76):
            d.line((w * x, h * 0.2, w * x, h), fill=(190, 24, 20, 0), width=4)
        text(d, (w / 2, h * 0.1), 'BARRANCO', 22 * k, (225, 225, 225, 0))
    paint('baquet', seat)

    # Libro de notas: dos columnas a lápiz, con el código real del copiloto.
    def notes(c, d, w, h, k):
        d.rectangle((0, 0, w, h), fill=(244, 240, 226, 0))
        lines = ['80 I5', '> D3-', '40 I4 no corta', '!! 60', 'D2 cierra', '> I3 larga', '120 rasante', 'D5 abre', '30 I2 !', '> D4', '70 muro ext', 'I3+ 50']
        for i, s in enumerate(lines):
            y0 = h * (0.075 + i * 0.077)
            d.line((w * 0.06, y0 + h * 0.034, w * 0.94, y0 + h * 0.034), fill=(180, 190, 205, 0), width=2)
            d.text((w * (0.1 + 0.03 * (i % 3)), y0), s, font=font(17 * k), fill=(26, 34, 84, 0) if '!' not in s else (190, 20, 20, 0), anchor='lm')
    paint('notas', notes)

    def weave(c, d, w, h, k):
        yy, xx = np.mgrid[0:h, 0:w] // 16
        g = 30 + 18 * (((xx + yy) % 4) < 2)
        c.paste(Image.fromarray(np.dstack([g, g, g + 2, g * 0]).astype(np.uint8), 'RGBA'))
    paint('carbono', weave)
    for cell, s, bg, fg in (('alisio', 'ALISIO', (245, 245, 242, 0), (200, 26, 20, 0)), ('cumbre', 'CUMBRE LUBRICANTES', (252, 209, 22, 0), (16, 18, 22, 0)), ('rally', 'RALLY CANARIAS', (18, 20, 24, 0), (245, 245, 242, 0))):
        paint(cell, lambda c, d, w, h, k, s=s, bg=bg, fg=fg: (d.rectangle((0, 0, w, h), fill=bg), text(d, (w / 2, h / 2), s, (54 if len(s) < 8 else 36 if len(s) < 15 else 29) * k, fg)))
    paint('bandera', lambda c, d, w, h, k: [d.rectangle((w * i / 3, 0, w * (i + 1) / 3, h), fill=col) for i, col in enumerate([(245, 245, 245, 0), (7, 104, 169, 0), (252, 209, 22, 0)])])
    # Aro: ante con costura cruzada por dentro (v = vuelta del tubo).
    def ring(c, d, w, h, k):
        d.rectangle((0, 0, w, h), fill=(34, 34, 37, 0))
        y = h * 0.5
        d.line((0, y, w, y), fill=(14, 14, 15, 0), width=3 * k)
        for i in range(6):
            x = w * (i + 0.5) / 6
            d.line((x - 5 * k, y - 4 * k, x + 5 * k, y + 4 * k), fill=(196, 36, 28, 0), width=int(1.6 * k))
    paint('aro', ring)

    def horn(c, d, w, h, k):
        d.rectangle((0, 0, w, h), fill=(16, 16, 17, 0))
        d.ellipse((w * 0.06, h * 0.06, w * 0.94, h * 0.94), fill=(236, 178, 22, 0))
        d.ellipse((w * 0.13, h * 0.13, w * 0.87, h * 0.87), outline=(18, 18, 20, 0), width=3 * k)
        d.arc((w * 0.3, h * 0.32, w * 0.7, h * 0.72), 200, 340, fill=(18, 18, 20, 0), width=8 * k)
        text(d, (w / 2, h * 0.68), 'RC', 26 * k, (18, 18, 20, 0))
    paint('claxon', horn)

    def boss(c, d, w, h, k):
        d.rectangle((0, 0, w, h), fill=(18, 18, 20, 0))
        d.ellipse((w * 0.05, h * 0.05, w * 0.95, h * 0.95), outline=(200, 26, 20, 0), width=5 * k)
        text(d, (w / 2, h * 0.46), 'RC', 56 * k, (240, 240, 238, 0))
        for i, col in enumerate([(245, 245, 245, 0), (7, 104, 169, 0), (252, 209, 22, 0)]):
            d.rectangle((w * (0.32 + i * 0.12), h * 0.73, w * (0.44 + i * 0.12), h * 0.79), fill=col)
    paint('centro', boss)

    # Reloj auxiliar: presión de aceite.
    def gauge(c, d, w, h, k):
        d.rectangle((0, 0, w, h), fill=(10, 10, 11, 0))
        r0 = w * 0.44
        for i in range(21):
            a = math.radians(-130 + i * 13)
            long = i % 5 == 0
            q = lambda r: (w / 2 + r * math.sin(a), h / 2 - r * math.cos(a))
            d.line((*q(r0), *q(r0 * (0.76 if long else 0.86))), fill=(238, 238, 232, 0) if i < 17 else (214, 40, 28, 0), width=(4 if long else 2) * k)
        for i, s in enumerate('02468'):
            a = math.radians(-130 + i * 65)
            text(d, (w / 2 + r0 * 0.56 * math.sin(a), h / 2 - r0 * 0.56 * math.cos(a)), s, 17 * k, (238, 238, 232, 0))
        a = math.radians(28)
        d.line((w / 2 - 8 * k * math.sin(a), h / 2 + 8 * k * math.cos(a), w / 2 + r0 * 0.84 * math.sin(a), h / 2 - r0 * 0.84 * math.cos(a)), fill=(255, 106, 24, 0), width=4 * k)
        d.ellipse((w * 0.43, h * 0.43, w * 0.57, h * 0.57), fill=(40, 40, 43, 0))
        text(d, (w / 2, h * 0.74), 'BAR', 12 * k, (190, 190, 184, 0))
    paint('reloj', gauge)

    # Dibujos de los pulsadores: luces, faros auxiliares, limpia, ventilador, bomba, intermitencia, bocina y arranque.
    def keys(c, d, w, h, k):
        d.rectangle((0, 0, w, h), fill=(20, 20, 22, 0))
        ink, lw = (232, 232, 226, 0), 4 * k
        for i in range(8):
            cx, cy, r = h * (i + 0.5), h / 2, h * 0.3
            e = lambda x0, y0, x1, y1: (cx + x0 * r, cy + y0 * r, cx + x1 * r, cy + y1 * r)
            if i in (0, 1):
                d.pieslice(e(-0.9, -0.7, 0.5, 0.7), 270, 90, outline=ink, width=lw)
                for y in (-0.5, 0, 0.5):
                    d.line(e(-0.35, y, -1.05, y + (0.25 if i else 0)), fill=ink, width=lw)
            elif i == 2:
                d.arc(e(-1, -0.6, 1, 1.4), 200, 340, fill=ink, width=lw)
                d.line(e(0, 0.8, 0.55, -0.45), fill=ink, width=lw)
            elif i == 3:
                for a in range(3):
                    t = math.radians(a * 120)
                    x, y = math.sin(t) * 0.55, -math.cos(t) * 0.55
                    d.ellipse(e(x - 0.36, y - 0.36, x + 0.36, y + 0.36), outline=ink, width=lw)
                d.ellipse(e(-0.16, -0.16, 0.16, 0.16), fill=ink)
            elif i == 4:
                d.rectangle(e(-0.6, -0.8, 0.2, 0.9), outline=ink, width=lw)
                d.line(e(-0.4, -0.35, 0, -0.35), fill=ink, width=lw)
                d.arc(e(0.05, -0.5, 0.8, 0.7), 270, 90, fill=ink, width=lw)
            elif i == 5:
                d.polygon([(cx, cy - r), (cx + r, cy + r * 0.75), (cx - r, cy + r * 0.75)], outline=(226, 48, 34, 0), width=lw)
                d.polygon([(cx, cy - r * 0.35), (cx + r * 0.45, cy + r * 0.45), (cx - r * 0.45, cy + r * 0.45)], outline=(226, 48, 34, 0), width=lw)
            elif i == 6:
                d.polygon([(cx - r * 0.9, cy - r * 0.2), (cx - r * 0.3, cy - r * 0.2), (cx + r * 0.6, cy - r * 0.8), (cx + r * 0.6, cy + r * 0.8), (cx - r * 0.3, cy + r * 0.2), (cx - r * 0.9, cy + r * 0.2)], outline=ink, width=lw)
            else:
                d.ellipse(e(-1.05, -1.05, 1.05, 1.05), outline=(226, 48, 34, 0), width=lw)
                text(d, (cx, cy), 'START', 13 * k, ink)
    paint('botones', keys)

    def words(c, d, w, h, k):
        d.rectangle((0, 0, w, h), fill=(14, 14, 15, 0))
        for j, row in enumerate((('LUCES', 'FAROS', 'LIMPIA', 'VENT', 'BOMBA', 'BAT'), ('MAPA', 'INTER', 'BOCINA', 'LUNETA', 'AUX', 'ARR'))):
            for i, s in enumerate(row):
                text(d, (w * (i + 0.5) / 6, h * (0.25 + j * 0.5)), s, 21 * k, (236, 236, 230, 0) if s not in ('BAT', 'ARR') else (240, 60, 44, 0))
    paint('rotulos', words)

    def plate(c, d, w, h, k):
        d.rectangle((0, 0, w, h), fill=(22, 22, 24, 0))
        d.rectangle((3 * k, 3 * k, w - 3 * k, h - 3 * k), outline=(150, 150, 152, 0), width=2 * k)
        text(d, (w * 0.42, h / 2), 'RALLY CANARIAS', 34 * k, (238, 238, 234, 0))
        for i, col in enumerate([(245, 245, 245, 0), (7, 104, 169, 0), (252, 209, 22, 0)]):
            d.rectangle((w * (0.84 + i * 0.04), h * 0.28, w * (0.88 + i * 0.04), h * 0.72), fill=col)
    paint('placa', plate)
    # Alfa 255 = color propio; 100 = se tiñe con el mono o el casco elegidos (nunca 0, que borraría el color).
    im.putalpha(im.getchannel('A').point(lambda a: 255 - a * 155 // 255))
    im.save(OUT / 'interior.webp', quality=86, alpha_quality=80, method=6, exact=True)


# ---------------------------------------------------------------- cuerpos
def body():
    """Malla de Rocketbox en reposo, en ejes del juego: posiciones, caras, uv, material, pesos y huesos."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(SRC / 'Export' / f'{SRC.name}.fbx'))
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    o = next(o for o in bpy.data.objects if o.type == 'MESH')
    g = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)
    bones, parent = {}, {}
    for b in arm.data.bones:
        bones[b.name] = g @ np.array(arm.matrix_world @ b.head_local)
        parent[b.name] = b.parent.name if b.parent else None
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    me = o.data
    w = np.array(o.matrix_world)
    co = (np.array([v.co for v in me.vertices]) @ w[:3, :3].T + w[:3, 3]) @ g.T
    names = [v.name for v in o.vertex_groups]
    weights = [{names[x.group]: x.weight for x in v.groups} for v in me.vertices]
    uv = me.uv_layers.active.data
    mats = [m.name for m in me.materials]
    faces = [(list(p.vertices), [tuple(uv[l].uv) for l in p.loop_indices], mats[p.material_index]) for p in me.polygons]
    return co, faces, weights, bones, parent


class Pose:
    """Esqueleto que se coloca girando huesos alrededor de su articulación, en ejes del mundo."""

    def __init__(self, bones, parent):
        self.rest, self.parent = bones, parent
        self.kids = {b: [c for c in bones if self.under(c, b)] for b in bones}
        self.m = {b: np.eye(4) for b in bones}

    def under(self, c, b):
        while c:
            if c == b:
                return True
            c = self.parent[c]
        return False

    def head(self, b):
        return (self.m[b] @ np.append(self.rest[b], 1))[:3]

    def turn(self, b, r):
        h = self.head(b)
        t = np.eye(4)
        t[:3, :3], t[:3, 3] = r, h - r @ h
        for c in self.kids[b]:
            self.m[c] = t @ self.m[c]

    def move(self, d):
        for b in self.m:
            self.m[b] = self.m[b].copy()
            self.m[b][:3, 3] += d

    def aim(self, b, child, target):
        a, c = unit(self.head(child) - self.head(b)), unit(target - self.head(b))
        axis = np.cross(a, c)
        s = np.linalg.norm(axis)
        if s > 1e-6:
            self.turn(b, rot(axis / s, math.atan2(s, a.dot(c))))

    def reach(self, a, b, c, target, pole):
        """Dos huesos hacia un punto, con el codo o la rodilla hacia `pole`."""
        p = self.head(a)
        l1, l2 = np.linalg.norm(self.head(b) - p), np.linalg.norm(self.head(c) - self.head(b))
        d = target - p
        L = min(np.linalg.norm(d), (l1 + l2) * 0.995)
        d = unit(d)
        k = (l1 * l1 - l2 * l2 + L * L) / (2 * L)
        side = unit(pole - d * pole.dot(d))
        self.aim(a, b, p + d * k + side * math.sqrt(max(0, l1 * l1 - k * k)))
        self.aim(b, c, p + d * L)

    def grip(self, s, fingers, thumb, curl):
        """Orienta la mano (dedos, pulgar) y la cierra."""
        h = f'Bip01 {s} '
        f = unit(self.head(h + 'Finger2') - self.head(h + 'Hand'))
        up = self.head(h + 'Finger1') - self.head(h + 'Finger4')
        up = unit(up - f * up.dot(f))
        now = np.stack([f, up, np.cross(f, up)], 1)
        f2 = unit(np.array(fingers, float))
        u2 = np.array(thumb, float)
        u2 = unit(u2 - f2 * u2.dot(f2))
        self.turn(h + 'Hand', np.stack([f2, u2, np.cross(f2, u2)], 1) @ now.T)
        way = 1 if s == 'L' else -1
        for i in '1234':
            for j, a in (('', 0.85), ('1', 1.0), ('2', 0.7)):
                if h + f'Finger{i}{j}' in self.m:
                    self.turn(h + f'Finger{i}{j}', rot(u2, way * -a * curl))
        for j, a in (('0', 0.35), ('01', 0.5), ('02', 0.4)):
            if h + f'Finger{j}' in self.m:
                self.turn(h + f'Finger{j}', rot(f2, 0) @ rot(u2, way * -a * curl))


def skin(co, weights, pose):
    out = np.zeros_like(co)
    h = np.c_[co, np.ones(len(co))]
    for i, w in enumerate(weights):
        s = sum(w.values()) or 1
        m = sum(pose.m[b] * (x / s) for b, x in w.items() if b in pose.m)
        out[i] = (m @ h[i])[:3]
    return out


SEATS = {'piloto': (0.36, 0), 'copiloto': (-0.36, 1)}
HIP = V(0, 0.415, -0.1)
LEAN = 0.33
WHEEL = V(0.36, 0.79, 0.25)
WHEEL_TILT = 0.42  # el aro mira hacia el piloto y algo hacia arriba
WHEEL_R = 0.166
AXIS = V(0, math.sin(WHEEL_TILT), -math.cos(WHEEL_TILT))
NOTES = V(-0.36, 0.665, 0.2)
NECK = {}
SAT = {}


def crew(raw):
    co, faces, weights, bones, parent = raw
    for name, (x, idx) in SEATS.items():
        drive = idx == 0
        rim = lambda a: WHEEL + WHEEL_R * (math.sin(a) * V(1, 0, 0) + math.cos(a) * V(0, math.cos(WHEEL_TILT), math.sin(WHEEL_TILT)))
        sat = dict(hip=HIP + (x, 0, 0), lean=-LEAN, head=0.04 if drive else -0.12, foot={}, wrist={}, elbow={}, grip={}, curl={}, cinto={}, punta={})
        for s, k in (('L', 1), ('R', -1)):
            sat['foot'][s] = V(x + k * 0.1, 0.33, 0.7) if drive else V(x + k * 0.1, 0.36, 0.68)
            sat['wrist'][s] = rim(k * 1.45) + V(k * 0.032, -0.012, -0.088) if drive else NOTES + V(k * 0.14, -0.065, -0.105)
            sat['elbow'][s] = V(k * 0.55, -1, -0.1) if drive else V(k * 0.7, -1, -0.1)
            sat['grip'][s] = ((-k * 0.12, 0.12, 1), (-k * 0.1, 1, 0.35)) if drive else ((-k * 0.25, 0.35, 1), (-k * 0.45, 1, -0.2))
            sat['curl'][s] = 1.0 if drive else 0.62

        def place(p, nod=0.0, yaw=0.0, arms='LR', sat=sat):
            p.move(sat['hip'] - bones['Bip01 Pelvis'])
            p.turn('Bip01 Pelvis', rot((1, 0, 0), sat['lean']))
            for b, a in (('Bip01 Spine1', 0.1), ('Bip01 Spine2', 0.1), ('Bip01 Neck', 0.16 + nod), ('Bip01 Head', sat['head'])):
                p.turn(b, rot((1, 0, 0), a))
            if yaw:
                p.turn('Bip01 Head', rot((0, 1, 0), yaw))
            for s, k in (('L', 1), ('R', -1)):
                p.turn(f'Bip01 {s} Clavicle', rot((0, 1, 0), -k * 0.18))
                p.reach(f'Bip01 {s} Thigh', f'Bip01 {s} Calf', f'Bip01 {s} Foot', sat['foot'][s], V(k * 0.12, 1, 0.1))
                p.aim(f'Bip01 {s} Foot', f'Bip01 {s} Toe0', p.head(f'Bip01 {s} Foot') + V(k * 0.02, 0.09, 0.12))
                if s in arms:
                    p.reach(f'Bip01 {s} UpperArm', f'Bip01 {s} Forearm', f'Bip01 {s} Hand', sat['wrist'][s], sat['elbow'][s])
                    p.grip(s, *sat['grip'][s], sat['curl'][s])
        sat['place'] = place
        p = Pose(bones, parent)
        place(p)
        sat['mats'] = {b: m.copy() for b, m in p.m.items()}
        SAT[name] = sat
        pos = skin(co, weights, p)
        head = np.array([sum(v for b, v in w.items() if p.under(b, 'Bip01 Head')) / (sum(w.values()) or 1) for w in weights])
        neck = p.head('Bip01 Neck')
        NECK[name] = neck
        elbow = {s: p.head(f'Bip01 {s} Forearm') for s in 'LR'}
        wrist = {s: p.head(f'Bip01 {s} Hand') for s in 'LR'}
        mov = np.zeros((len(co), 3))
        mov[:, 1 + idx] = head
        if drive:
            for i, w in enumerate(weights):
                for s in 'LR':
                    if any(b.startswith(f'Bip01 {s} ') and ('Forearm' in b or 'Hand' in b or 'Finger' in b or 'ForeTwist' in b) for b in w):
                        d = wrist[s] - elbow[s]
                        mov[i, 0] = max(mov[i, 0], np.clip((pos[i] - elbow[s]).dot(d) / d.dot(d), 0, 1))
        # Pesos del esqueleto, para la subida al coche. Lo que no tiene hueso propio va con el de más arriba.
        who = 'AB'[idx]
        rig = np.zeros((len(co), len(BONES)))
        for i, w in enumerate(weights):
            for b, v in w.items():
                while b and f'{who} {b[6:]}' not in BONE:
                    b = parent.get(b)
                if b:
                    rig[i, BONE[f'{who} {b[6:]}']] += v
        rig /= np.maximum(rig.sum(1, keepdims=True), 1e-6)
        # Malla de trabajo: sin casco de obra; reducida, con sus pesos.
        for part, target in (('body', 2900), ('head', 900 if drive else 560)):
            pick = [f for f in faces if part in f[2]]
            used = sorted({v for f in pick for v in f[0]})
            at = {v: i for i, v in enumerate(used)}
            me = bpy.data.meshes.new(part)
            me.from_pydata([Vector(pos[v]) for v in used], [], [[at[v] for v in f[0]] for f in pick])
            lay = me.uv_layers.new(name='uv')
            lay.uv.foreach_set('vector', np.array([c for f in pick for c in f[1]], np.float32).ravel())
            o = bpy.data.objects.new(part, me)
            bpy.context.scene.collection.objects.link(o)
            groups = [o.vertex_groups.new(name=str(i)) for i in range(3 + len(BONES))]
            for v in used:
                for i in range(3):
                    if mov[v, i] > 0.002:
                        groups[i].add([at[v]], float(mov[v, i]), 'REPLACE')
                for i in np.flatnonzero(rig[v] > 0.01):
                    groups[3 + i].add([at[v]], float(rig[v, i]), 'REPLACE')
            total = sum(len(f[0]) - 2 for f in pick)
            d = o.modifiers.new('d', 'DECIMATE')
            d.ratio = min(1, target / total)
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            m2 = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
            mv = np.zeros((len(m2.vertices), 3 + len(BONES)))
            for i, v in enumerate(m2.vertices):
                for g in v.groups:
                    mv[i, g.group] = g.weight
            mv, rg = mv[:, :3], mv[:, 3:]
            uvl = m2.uv_layers.active.data
            f2 = [list(q.vertices) for q in m2.polygons]
            u2 = [[tuple(uvl[l].uv) for l in q.loop_indices] for q in m2.polygons]
            add([v.co for v in m2.vertices], f2, uv=u2, cell='mono' if part == 'body' else 'cabeza', mov=mv, kind=1 if part == 'body' else 5, sharp=3.2, rig=rg)
            if part == 'body':
                tree = BVHTree.FromPolygons([v.co for v in m2.vertices], f2)
                cloth = (np.array([v.co for v in m2.vertices]), rg)
            else:
                pts = pos[[v for v in used if head[v] > 0.9]]
            bpy.data.objects.remove(o)
        kit(name, x, idx, p, tree, pts, cloth)


def onto(tree, q, d, lift=0.006, far=0.6):
    """Punto de la ropa que se ve desde `q` mirando hacia `d`."""
    hit = tree.ray_cast(Vector(q), Vector(unit(d)), far)
    return None if hit[0] is None else np.array(hit[0]) - unit(d) * lift


def kit(name, x, idx, p, tree, pts, cloth):
    """Casco, HANS, arnés y parches sobre el cuerpo ya sentado."""
    drive, who = idx == 0, 'AB'[idx]
    first = len(parts)
    mv = [0, 0, 0]
    mv[1 + idx] = 1
    lo, hi = pts.min(0), pts.max(0)
    top = hi[1]
    # Inclinación de la cabeza: el casco se modela recto y se gira con ella.
    r = p.m['Bip01 Head'][:3, :3]
    neck = p.head('Bip01 Head')
    rest = (pts - neck) @ r  # en ejes de la cabeza
    c = (rest.min(0) + rest.max(0)) / 2
    c = V(0, rest.max(0)[1] - 0.112, c[2] + 0.004)
    RX, RY, RZ = 0.126, 0.139, 0.158

    def shell(az, el, grow=0.0):
        ce, se = math.cos(el), math.sin(el)
        q = 2.35
        n = (abs(math.sin(az) * ce) ** q + abs(se) ** q + abs(math.cos(az) * ce) ** q) ** (-1 / q)
        v = V(math.sin(az) * ce * (RX + grow), se * (RY + grow), math.cos(az) * ce * (RZ + grow)) * n
        front = max(0, math.cos(az)) ** 1.5 * max(0, min(1, (-se + 0.02) / 0.5))
        v[2] += 0.022 * front  # mentonera
        if v[1] < 0:
            v[0] *= 1 + 0.1 * v[1] / RY
            back = max(0, -math.cos(az)) * -v[1] / RY
            v[2] += 0.03 * back
        return v

    nu, nv, low = 44, 20, -1.02
    grid_at = [(math.tau * i / nu, low + (math.pi / 2 - low) * j / nv) for j in range(nv) for i in range(nu)]
    co = [shell(*g) for g in grid_at] + [shell(0, math.pi / 2)]
    f = [[j * nu + i, j * nu + (i + 1) % nu, (j + 1) * nu + (i + 1) % nu, (j + 1) * nu + i] for j in range(nv - 1) for i in range(nu)] + [[(nv - 1) * nu + i, (nv - 1) * nu + (i + 1) % nu, nv * nu] for i in range(nu)]
    me = bpy.data.meshes.new('casco')
    me.from_pydata([Vector(v) for v in co], [], f)
    o = bpy.data.objects.new('casco', me)
    bpy.context.scene.collection.objects.link(o)
    s = o.modifiers.new('s', 'SOLIDIFY')
    s.thickness, s.offset = 0.02, -1
    # Hueco de la visera: perfil redondeado que atraviesa el casco de lado a lado.
    prof = []
    for (zz, yy, a0, a1, rr) in ((0.035, -0.012, math.pi, 1.5 * math.pi, 0.03), (0.4, -0.022, 1.5 * math.pi, 2 * math.pi, 0.001), (0.4, 0.052, 0, 0.5 * math.pi, 0.001), (0.045, 0.022, 0.5 * math.pi, math.pi, 0.036)):
        prof += [(zz + rr * math.cos(a), yy + rr * math.sin(a)) for a in np.linspace(a0, a1, 7)]
    n = len(prof)
    cut = bpy.data.meshes.new('hueco')
    cut.from_pydata([(sx, y, z) for sx in (-0.3, 0.3) for z, y in prof], [], [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [list(range(n))[::-1], list(range(n, 2 * n))])
    co_ = bpy.data.objects.new('hueco', cut)
    bpy.context.scene.collection.objects.link(co_)
    import bmesh
    for m in (cut,):
        bm = bmesh.new()
        bm.from_mesh(m)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(m)
    b = o.modifiers.new('b', 'BOOLEAN')
    b.object, b.operation, b.solver = co_, 'DIFFERENCE', 'EXACT'
    hc, hf = from_blender(o)
    bpy.data.objects.remove(co_)
    place = lambda v: (np.asarray(v, float) + c) @ r.T + neck
    SAT[name]['casco'] = place(V(0, 0, 0))
    outer = np.array([np.linalg.norm(v / (RX, RY, RZ)) for v in hc])
    outside, inside = [], []
    for q in hf:
        m = hc[q].mean(0)
        nrm = np.cross(hc[q[1]] - hc[q[0]], hc[q[2]] - hc[q[0]])
        (outside if nrm.dot(m) > 0.55 * np.linalg.norm(nrm) * np.linalg.norm(m) else inside).append(q)
    uvs = []
    for q in outside:
        az = [math.atan2(hc[i][0], hc[i][2]) for i in q]
        if max(az) - min(az) > math.pi:
            az = [a + math.tau if a < 0 else a for a in az]
        uvs.append([(0.5 + a / math.tau, 0.08 + 0.9 * (math.asin(np.clip(hc[i][1] / RY, -1, 1)) / math.pi + 0.5)) for a, i in zip(az, q)])
    w3 = lambda k: np.tile(mv, (k, 1))
    add(place(hc), outside, uv=uvs, cell='casco', mov=w3(len(hc)), kind=2, sharp=0.9)
    add(place(hc), inside, colour=(0.018, 0.018, 0.02), mov=w3(len(hc)), sharp=0.6)

    def on(az, el, grow=0.0):
        return place(shell(az, el, grow))
    # Ribete del hueco, visera corta, tornillos, tomas de aire y micrófono.
    lips = []
    for side in (1, -1):
        for z, y in prof[21:] + prof[:7]:
            if z < 0.2:
                # Punto del casco a esa altura y profundidad.
                el = math.asin(np.clip(y / RY, -1, 1))
                best = min((abs(shell(a, el)[2] - z), a) for a in np.linspace(0.2, 2.4, 160))
                lips.append((side, best[1] * side, el))
    left = [on(a, e, 0.002) for s_, a, e in lips if s_ > 0]
    tube(curve(left, 18), 0.004, (0.02, 0.02, 0.022), n=6, mov=mv)
    right = [on(a, e, 0.002) for s_, a, e in lips if s_ < 0]
    tube(curve(right, 18), 0.004, (0.02, 0.02, 0.022), n=6, mov=mv)

    def peak(u, v):
        az = (u - 0.5) * 2.3
        q = shell(az, 0.46, 0.002)
        out = V(math.sin(az) * 0.4, 0.06, math.cos(az))
        return place(q + out * v * 0.052 * math.cos((u - 0.5) * 2.6) ** 0.7)
    grid(peak, 15, 4, thick=0.004, colour=(0.02, 0.021, 0.024), kind=2, back=(0.02, 0.021, 0.024), flip=True, mov=w3(60))
    parts[-1]['mov'] = w3(len(parts[-1]['co']))
    for sx in (1, -1):
        a = sx * 1.52
        o0, o1 = on(a, 0.12, -0.003), on(a, 0.12, 0.008)
        tube([o0, o1], 0.014, (0.05, 0.05, 0.055), n=12, kind=3, mov=mv)
        tube([on(sx * 0.42, 0.98, -0.004), on(sx * 0.42, 1.12, 0.004), on(sx * 0.42, 1.3, 0.0)], [0.013, 0.012, 0.004], (0.02, 0.02, 0.022), n=8, mov=mv)
        # Pasador del HANS y su tirante.
        pin = on(sx * 2.15, -0.42, 0.002)
        anchor = p.head('Bip01 Neck') + V(sx * 0.085, 0.045, -0.1)
        tube(curve([pin, (pin + anchor) / 2 + V(0, -0.012, -0.012), anchor], 7), 0.0055, (0.45, 0.03, 0.02), n=6, mov=lambda v, a_=anchor, b_=pin: [(m * float(np.clip((np.asarray(v) - a_).dot(b_ - a_) / (b_ - a_).dot(b_ - a_), 0, 1))) for m in mv])
    for k in range(4):
        tube([on(-0.12 + 0.08 * k, -0.62, 0.0), on(-0.12 + 0.08 * k, -0.5, 0.0)], 0.007, (0.015, 0.015, 0.016), n=6, mov=mv)
    tube(curve([on(1.35, -0.3, 0.004), on(0.95, -0.45, 0.03), on(0.45, -0.42, 0.02)], 9), 0.0045, (0.02, 0.02, 0.02), n=6, mov=mv)

    for q in parts[first:]:
        q['rig'][:, BONE['casco' if drive else 'B Head']] = 1
    first = len(parts)
    # HANS: collar de carbono sobre los hombros, tras el casco.
    base = p.head('Bip01 Neck')
    path = curve([base + V(-0.088, -0.13, 0.115), base + V(-0.098, -0.03, 0.06), base + V(-0.095, 0.028, -0.03), base + V(-0.06, 0.055, -0.1), base + V(0, 0.062, -0.118), base + V(0.06, 0.055, -0.1), base + V(0.095, 0.028, -0.03), base + V(0.098, -0.03, 0.06), base + V(0.088, -0.13, 0.115)], 33)
    for i, q in enumerate(path):
        hit = onto(tree, q + V(0, 0.3, 0.12), V(0, -0.3, -0.12), 0.012, 0.42)
        if hit is not None and abs(i - 16) > 6 and hit[1] < base[1] + 0.06:
            path[i] = hit
    path[1:-1] = (path[:-2] + path[1:-1] * 2 + path[2:]) / 4

    def hans(u, v):
        i = u * 32
        k = min(int(i), 31)
        q = path[k] * (1 - i + k) + path[k + 1] * (i - k)
        back = math.sin(u * math.pi) ** 6
        side = V(1, 0, 0) * (1 - back) + V(0, 1, 0.2) * back
        return q + side * (v - 0.5) * (0.052 + 0.03 * back) + V(0, 0.004, 0)
    grid(hans, 33, 4, thick=0.008, cell='carbono', kind=2, back=(0.02, 0.02, 0.022))

    for q in parts[first:]:
        q['rig'][:, BONE[f'{who} Spine2']] = 1
    # Arnés de seis puntos, pegado a la ropa.
    RED = (0.42, 0.018, 0.012) if idx == 0 else (0.02, 0.05, 0.3)
    buckle = onto(tree, V(x, 0.53, 0.3), V(0, -0.15, -1), 0.012)
    hipL = p.head('Bip01 Pelvis')

    def strap(points, width, across, shift=0.012, rig=None):
        q = curve(points, 26)

        def fn(u, v):
            i = u * 25
            k = min(int(i), 24)
            a = q[k] * (1 - i + k) + q[k + 1] * (i - k) + np.array(across) * (v - 0.5) * width
            return a
        co = []
        for u in np.linspace(0, 1, 26):
            for v in (0, 0.5, 1):
                a = fn(u, v)
                d = unit(V(0, -0.35, -1)) if u > 0.3 else unit(V(0, -1, -0.45))
                h = onto(tree, a - d * 0.2, d, shift, 0.36)
                co.append(a if h is None else h)
        co = np.array(co).reshape(26, 3, 3)
        co[1:-1] = (co[:-2] + 2 * co[1:-1] + co[2:]) / 4
        fc = [[i * 3 + j, i * 3 + j + 1, i * 3 + j + 4, i * 3 + j + 3] for i in range(25) for j in range(2)]
        add(co.reshape(-1, 3), fc + [q_[::-1] for q_ in fc], colour=RED, sharp=1.2, rig=rig, kind=11)
        return co
    sh = p.head('Bip01 Neck')
    for s, k in (('L', 1), ('R', -1)):
        belt = f'cinto{s}' if drive else None
        strap([sh + V(k * 0.075, -0.02, -0.2), sh + V(k * 0.092, 0.03, -0.06), sh + V(k * 0.092, -0.05, 0.1), V(x + k * 0.075, 0.68, buckle[2] + 0.02), buckle + V(k * 0.022, 0.02, 0)], 0.052, (1, 0, 0), 0.018, rig=belt)
        SAT[name]['cinto'][s], SAT[name]['punta'][s] = sh + V(k * 0.092, 0.03, -0.06), buckle + V(k * 0.022, 0.02, 0)
        # Rama ventral y ajustador metálico.
        q = curve([V(x + k * 0.21, 0.36, -0.13), V(x + k * 0.17, 0.44, -0.0), buckle + V(k * 0.02, 0, 0)], 12)
        co = np.array([[a + V(0, d, 0) for d in (-0.022, 0.022)] for a in q]).reshape(-1, 3)
        for i, a in enumerate(co):
            h = onto(tree, V(a[0] * 1.0 + 0, a[1] + 0.06, 0.4), V(0, -0.15, -1), 0.012, 0.8)
            if h is not None and i > 5:
                co[i] = h
        fc = [[i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2] for i in range(11)]
        add(co, fc + [z[::-1] for z in fc], colour=RED, sharp=1.2, rig='cierre' if drive else None, kind=11)
        m = onto(tree, V(x + k * 0.08, 0.74, 0.3), V(0, -0.2, -1), 0.024)
        if m is not None:
            box(m, (0.062, 0.03, 0.006), (0.5, 0.5, 0.52), tilt=-0.35, kind=3, rig=belt)
    tube([buckle - V(0, 0, 0.004), buckle + V(0, 0.004, 0.016)], 0.034, (0.32, 0.32, 0.34), n=16, kind=3, rig='cierre' if drive else None)
    tube([buckle + V(0, 0.004, 0.014), buckle + V(0, 0.006, 0.021)], 0.02, (0.55, 0.02, 0.015), n=12, rig='cierre' if drive else None)

    # Parches cosidos.
    def patch(cx, cy, w, h, cell, d, right, up, start):
        g = []
        for v in np.linspace(0, 1, 4):
            for u in np.linspace(0, 1, 6):
                q = np.array(start) + np.array(right) * (u - 0.5) * w + np.array(up) * (v - 0.5) * h
                z = onto(tree, q, d, 0.004)
                if z is None:
                    return
                g.append(z)
        f = [[j * 6 + i, j * 6 + i + 1, (j + 1) * 6 + i + 1, (j + 1) * 6 + i] for j in range(3) for i in range(5)]
        a = np.cross(g[1] - g[0], g[6] - g[0])
        if a.dot(d) > 0:
            f = [q[::-1] for q in f]
        add(g, f, uv=[[((i % 6) / 5, (i // 6) / 3) for i in q] for q in f], cell=cell, sharp=2, rig=cloth[1][[int(np.argmin(((cloth[0] - q) ** 2).sum(1))) for q in g]])
    patch(0, 0, 0.13, 0.032, 'rally', V(0, -0.2, -1), (1, 0, 0), (0, 1, 0), (x, 0.735, 0.35))
    for k in (1, -1):
        e, h = p.head(f"Bip01 {'L' if k > 0 else 'R'} UpperArm"), p.head(f"Bip01 {'L' if k > 0 else 'R'} Forearm")
        along = unit(h - e)
        out = unit(V(k, 0.25, 0) - along * along.dot(V(k, 0.25, 0)))
        mid = e + (h - e) * 0.45 + out * 0.2
        right = np.cross(out, -along) * -1
        patch(0, 0, 0.075, 0.03, 'alisio' if k > 0 else 'cumbre', -out, np.cross(-along, out), -along, mid)
        patch(0, 0, 0.045, 0.03, 'bandera', -out, np.cross(-along, out), -along, mid - along * 0.045)


# ---------------------------------------------------------------- habitáculo
SCREENS = []
BLACK, DARK, GREY, ALU, RED = (0.02, 0.02, 0.022), (0.05, 0.051, 0.055), (0.06, 0.061, 0.066), (0.42, 0.43, 0.45), (0.5, 0.02, 0.014)


def cabin():
    for name, (x, idx) in SEATS.items():
        # Baquet: una sola lámina que sube de la banqueta al cabezal, con sus aletas.
        hip = HIP + (x, 0, 0)
        up = V(0, math.cos(LEAN), -math.sin(LEAN))
        back = V(0, -math.sin(LEAN), -math.cos(LEAN))
        line = curve([hip + V(0, -0.045, 0.36), hip + V(0, -0.095, 0.2), hip + V(0, -0.125, 0.02), hip + back * 0.14 + up * 0.02, hip + back * 0.145 + up * 0.25, hip + back * 0.13 + up * 0.45, hip + back * 0.125 + up * 0.62, hip + back * 0.125 + up * 0.8], 26)
        half = np.interp(np.linspace(0, 7, 26), range(8), [0.22, 0.225, 0.22, 0.21, 0.225, 0.25, 0.185, 0.15])
        wing = np.interp(np.linspace(0, 7, 26), range(8), [0.05, 0.1, 0.13, 0.12, 0.12, 0.15, 0.13, 0.15])
        tang = np.gradient(line, axis=0)

        def seat(u, v):
            i = min(int(v * 25), 24)
            k = v * 25 - i
            q, t = line[i] * (1 - k) + line[i + 1] * k, unit(tang[i] * (1 - k) + tang[i + 1] * k)
            nrm = unit(np.cross(t, V(1, 0, 0)))
            s = (u - 0.5) * 2
            h = half[i] * (1 - k) + half[i + 1] * k
            w = wing[i] * (1 - k) + wing[i + 1] * k
            r = max(0, abs(s) - 0.5) / 0.5
            return q + V(1, 0, 0) * math.copysign(min(abs(s) * 1.25, 1), s) * h - nrm * w * r ** 1.7
        grid(seat, 13, 26, thick=0.022, cell='baquet', back=(0.022, 0.022, 0.025), kind=6)
        box((x, 0.27, -0.06), (0.42, 0.05, 0.4), GREY, bevel=0.008)
    # Lo propio de cada habitáculo: salpicadero, volante, mandos y puertas.
    SCREENS[:] = salpicaderos.build(dict(add=add, tube=tube, grid=grid, box=box, curve=curve, rot=rot, tag=tag, parts=parts, WHEEL=WHEEL, WHEEL_R=WHEEL_R, WHEEL_TILT=WHEEL_TILT, AXIS=AXIS))
    # Pedales y reposapiés.
    tag(fine=True)
    for x in (0.27, 0.36, 0.45):
        box((x, 0.36, 0.76), (0.055, 0.1, 0.012), ALU, tilt=-0.5, kind=3)
        tube([V(x, 0.38, 0.77), V(x, 0.56, 0.84)], 0.008, GREY, n=6, kind=3)
    box((-0.36, 0.34, 0.77), (0.4, 0.22, 0.012), ALU, tilt=-0.7, kind=3)
    box((0.36, 0.25, 0.62), (0.44, 0.008, 0.34), ALU, tilt=-0.12, kind=3)
    tag()
    # Libro de notas abierto en manos del copiloto.
    n = rot((1, 0, 0), 0.62)
    SAT['copiloto']['notas'] = {'centro': NOTES, 'giro': n}
    for k in (1, -1):
        def leaf(u, v, k=k):
            s = (u if k > 0 else u - 1) * 0.115
            return NOTES + n @ V(-s, (v - 0.5) * 0.21, -0.014 * math.sin(min(1, abs(s) / 0.115) * 2.4))
        grid(leaf, 7, 4, thick=0.007, cell='notas', back=(0.03, 0.03, 0.035))
        if k > 0:  # la hoja que se pasa
            grid(lambda u, v: leaf(u, v) + n @ V(0, 0, -0.004), 7, 4, thick=0.0012, cell='notas', back=(0.72, 0.7, 0.62), rig='hoja')
    tube([NOTES + n @ V(0, y, -0.004) for y in np.linspace(-0.108, 0.108, 9)], 0.005, ALU, n=6, kind=3)
    # Suelo, mamparo, extintor, caja de intercomunicador, cableado, rueda de repuesto y paneles de puerta.
    box((0, 0.235, -0.3), (1.34, 0.02, 2.3), DARK)
    box((0, 0.55, 0.97), (1.36, 0.62, 0.02), DARK)
    box((0, 0.46, -1.0), (1.2, 0.46, 0.02), GREY)
    tube([V(-0.2, 0.33, -0.62), V(-0.19, 0.33, -0.62), V(0.2, 0.33, -0.62), V(0.24, 0.33, -0.62), V(0.27, 0.33, -0.62)], [0.03, 0.068, 0.068, 0.04, 0.018], (0.5, 0.014, 0.01), n=16, kind=2)
    for x in (-0.1, 0.1):
        tube([V(x + d, 0.33, -0.62) for d in (-0.012, 0.012)], 0.071, ALU, n=16, kind=3)
    box((0, 0.9, -0.52), (0.14, 0.09, 0.05), RED, bevel=0.008)
    for k in (1, -1):
        tube(curve([V(k * 0.05, 0.86, -0.5), V(k * 0.12, 0.7, -0.42), V(k * 0.22, 0.82, -0.44), V(k * 0.33, 0.98, -0.42)], 14), 0.006, BLACK, n=5)
    tube([V(0, 0.42 + d, -1.35) for d in (0, 0.02, 0.17, 0.19)], [0.24, 0.31, 0.31, 0.24], (0.014, 0.014, 0.015), n=26)
    tube([V(0, 0.6, -1.35), V(0, 0.615, -1.35)], 0.2, ALU, n=20, kind=3)

# ---------------------------------------------------------------- unir, hornear y guardar
def join(pick):
    """Une las piezas elegidas; devuelve el objeto y a qué pieza pertenece cada cara."""
    me = bpy.data.meshes.new('interior')
    some = [parts[i] for i in pick]
    co = np.vstack([p['co'] for p in some])
    faces, base = [], 0
    for p in some:
        faces += [[i + base for i in f] for f in p['faces']]
        base += len(p['co'])
    me.from_pydata(co.tolist(), [], faces)
    owner = np.concatenate([[i] * len(p['faces']) for i, p in zip(pick, some)]).astype(int)
    lay = me.uv_layers.new(name='uv').uv
    colour = me.color_attributes.new('col', 'FLOAT_COLOR', 'CORNER')
    uvs, cols = [], []
    for p in some:
        for i, f in enumerate(p['faces']):
            for j in range(len(f)):
                u, v = p['uv'][i][j] if p['uv'] else (0.5, 0.5)
                if p['cell'] in ('mono', 'cabeza'):
                    u, v = u % 1 if not 0 <= u <= 1 else u, v % 1 if not 0 <= v <= 1 else v
                uvs.append(cell_uv(p['cell'], u, v))
                cols.append((*p['colour'], 1))
    lay.foreach_set('vector', np.array(uvs, np.float32).ravel())
    colour.data.foreach_set('color', np.array(cols, np.float32).ravel())
    me.update()
    o = bpy.data.objects.new('interior', me)
    bpy.context.scene.collection.objects.link(o)
    # Aristas vivas según el ángulo admitido en cada pieza.
    me.shade_smooth()
    ek = {tuple(sorted(e.vertices)): e.index for e in me.edges}
    around = {}
    for pl in me.polygons:
        for k in pl.edge_keys:
            around.setdefault(tuple(sorted(k)), []).append(pl.index)
    sharp = np.zeros(len(me.edges), bool)
    normal = np.array([pl.normal for pl in me.polygons])
    for k, fs in around.items():
        if len(fs) == 2:
            a = math.acos(np.clip(normal[fs[0]].dot(normal[fs[1]]), -1, 1))
            sharp[ek[k]] = a > parts[owner[fs[0]]]['sharp']
    att = me.attributes.new('sharp_edge', 'BOOLEAN', 'EDGE')
    att.data.foreach_set('value', sharp)
    return o, owner


def shell():
    """Carrocería para el cálculo de luz: techo, montantes, costados, trasera y vano motor, con sus ventanas abiertas."""
    out = []

    def quad(*q):
        me = bpy.data.meshes.new('casco')
        me.from_pydata([Vector(v) for v in q], [], [[0, 1, 2, 3]])
        o = bpy.data.objects.new('casco', me)
        bpy.context.scene.collection.objects.link(o)
        out.append(o)
    quad((-0.62, 1.42, 0.2), (0.62, 1.42, 0.2), (0.62, 1.4, -1.25), (-0.62, 1.4, -1.25))
    quad((-0.62, 1.42, 0.2), (0.62, 1.42, 0.2), (0.62, 1.36, 0.27), (-0.62, 1.36, 0.27))
    quad((-0.78, 0.92, 0.97), (0.78, 0.92, 0.97), (0.78, 0.9, 1.6), (-0.78, 0.9, 1.6))
    quad((-0.78, 0.2, 1.0), (0.78, 0.2, 1.0), (0.78, 0.92, 1.0), (-0.78, 0.92, 1.0))
    quad((-0.78, 0.2, -1.75), (0.78, 0.2, -1.75), (0.7, 0.98, -1.75), (-0.7, 0.98, -1.75))
    quad((-0.78, 0.2, -1.8), (0.78, 0.2, -1.8), (0.78, 0.2, 1.1), (-0.78, 0.2, 1.1))
    for k in (1, -1):
        quad((k * 0.76, 0.2, -1.8), (k * 0.76, 0.2, 1.1), (k * 0.755, 0.92, 1.1), (k * 0.755, 0.92, -1.8))
        quad((k * 0.755, 0.92, 0.97), (k * 0.755, 0.92, 0.82), (k * 0.62, 1.42, 0.12), (k * 0.62, 1.42, 0.27))
        quad((k * 0.755, 0.92, -0.45), (k * 0.755, 0.92, -0.6), (k * 0.62, 1.42, -0.6), (k * 0.62, 1.42, -0.45))
        quad((k * 0.755, 0.92, -1.3), (k * 0.755, 0.92, -1.8), (k * 0.62, 1.42, -1.25), (k * 0.62, 1.42, -1.0))
    return out


def bake(variant):
    """Luz de cada habitáculo: cuánto cielo llega a cada punto por las ventanas. Devuelve filas por esquina y triángulos."""
    pick = [i for i, p in enumerate(parts) if p['variant'] in (-1, variant)]
    o, owner = join(pick)
    walls = shell()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 96
    sc.world = sc.world or bpy.data.worlds.new('w')
    sc.world.light_settings.distance = 4
    me = o.data
    ao = me.color_attributes.new('ao', 'FLOAT_COLOR', 'CORNER')
    me.color_attributes.active_color = ao
    me.materials.append(bpy.data.materials.new('m'))
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    sc.render.bake.target = 'VERTEX_COLORS'
    bpy.ops.object.bake(type='AO')
    me.calc_loop_triangles()
    n = len(me.loops)
    get = lambda src, prop, k: (lambda a: (src.foreach_get(prop, a), a.reshape(-1, k))[1])(np.empty(n * k, np.float32))
    col = get(me.color_attributes['col'].data, 'color', 4)[:, :3]
    occ = get(me.color_attributes['ao'].data, 'color', 4)[:, 0]
    nor = get(me.corner_normals, 'vector', 3)
    uv = get(me.uv_layers['uv'].uv, 'vector', 2)
    vi = np.empty(n, np.int32)
    me.loops.foreach_get('vertex_index', vi)
    pos = np.array([v.co for v in me.vertices])[vi]
    # La media por vértice evita manchas de triángulo.
    acc = np.zeros(len(me.vertices)); cnt = np.zeros(len(me.vertices))
    np.add.at(acc, vi, occ); np.add.at(cnt, vi, 1)
    occ = (acc / np.maximum(cnt, 1))[vi]
    some = [parts[i] for i in pick]
    mov = np.vstack([p['mov'] for p in some])[vi]
    rig = np.vstack([p['rig'] for p in some])[vi]
    best = np.argsort(-rig, axis=1, kind='stable')[:, :4]
    load = np.take_along_axis(rig, best, 1)
    load = (load / np.maximum(load.sum(1, keepdims=True), 1e-6) * 255).round()
    best[load == 0] = 0
    face = np.repeat(np.arange(len(me.polygons)), [len(p.vertices) for p in me.polygons])
    who = owner[face]
    kind = np.array([p['kind'] for p in parts])[who]
    tris = np.array([t.loops[:] for t in me.loop_triangles])
    for q in (o, *walls):
        bpy.data.objects.remove(q)
    return dict(pos=pos, nor=nor, uv=uv, col=col, occ=occ, mov=mov, kind=kind, best=best, load=load, tris=tris, who=who)


def save():
    lit = [bake(v) for v in range(3)]
    # Lo común se toma del primero; de los otros dos, solo lo suyo.
    variant = np.array([p['variant'] for p in parts])
    fine = np.array([p['fine'] for p in parts])
    keep = [np.ones(len(b['who']), bool) if v == 0 else variant[b['who']] == v for v, b in enumerate(lit)]
    cat = lambda k: np.concatenate([b[k][m] for b, m in zip(lit, keep)])
    tris, base = [], 0
    for b, m in zip(lit, keep):
        at = np.cumsum(m) - 1 + base
        tris.append(at[b['tris'][m[b['tris'][:, 0]]]])
        base += int(m.sum())
    tris = np.concatenate(tris)
    pos, nor, uv, col, occ, mov, kind, best, load, who = (cat(k) for k in ('pos', 'nor', 'uv', 'col', 'occ', 'mov', 'kind', 'best', 'load', 'who'))
    lo, hi = pos.min(0), pos.max(0)
    rgb = np.sqrt(np.clip(col, 0, 1)) * 255  # se eleva al cuadrado en el juego: más detalle en lo oscuro
    rows = np.concatenate([((pos - lo) / (hi - lo) * 65535).round(), (nor * 60).round() * 2, (uv * 65535).round(), rgb.round(), (255 * np.sqrt(np.clip(occ, 0, 1)))[:, None].round(), (mov * 255).round(), kind[:, None] * 20, best, load], 1).astype(np.int32)
    uniq, idx = np.unique(rows, axis=0, return_inverse=True)
    idx = idx.ravel()
    owner = who[tris[:, 0]]
    tri = idx[tris]
    good = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    tri, owner = tri[good], owner[good]
    assert len(uniq) < 65536, len(uniq)
    # Capas: lo común, lo propio de cada habitáculo, y las piezas finas de ambos.
    layer = (variant[owner] + 1) + 4 * fine[owner]
    order = np.argsort(layer, kind='stable')
    tri, layer = tri[order], layer[order]
    layers = [[int(np.searchsorted(layer, k) * 3), int((layer == k).sum() * 3)] for k in range(8)]
    # Orden de uso, para que la caché de vértices trabaje.
    seq = tri.ravel()
    _, first = np.unique(seq, return_index=True)
    want = seq[np.sort(first)]
    order = np.full(len(uniq), -1)
    order[want] = np.arange(len(want))
    uniq, tri = uniq[want], order[tri]
    blob = bytearray()
    put = lambda a: (blob.extend(b'\0' * (-len(blob) % 4)), len(blob), blob.extend(a.tobytes()))[1]
    meta = {
        'vertices': len(uniq), 'indices': int(tri.size), 'min': lo.round(4).tolist(), 'max': hi.round(4).tolist(),
        'pos': put(uniq[:, :3].astype('<u2')), 'normal': put(uniq[:, 3:6].astype('i1')), 'uv': put(uniq[:, 6:8].astype('<u2')),
        'color': put(uniq[:, 8:12].astype('u1')), 'mov': put(uniq[:, 12:16].astype('u1')), 'hueso': put(uniq[:, 16:20].astype('u1')), 'peso': put(uniq[:, 20:24].astype('u1')), 'tris': put(tri.astype('<u2')),
        # Tramos del índice: común, moderno, de serie y clásico; y las cuatro mismas en sus piezas finas.
        'capas': layers,
        'subida': {'cada': 1 / subida.FPS, 'huesos': len(BONES), 'fotogramas': FILM.shape[1], 'datos': put(FILM), 'bisagra': subida.HINGE.tolist(), 'abierta': subida.OPEN, 'momentos': subida.TIMES},
        # Pantallas que el juego dibuja en directo: centro, inclinación, ancho y alto, y cuál es. Dos por habitáculo.
        'pantallas': [SCREENS[i * 2:i * 2 + 2] for i in range(3)],
        'volante': {'centro': WHEEL.round(4).tolist(), 'eje': AXIS.round(4).tolist()},
        'cuellos': [NECK[k].round(4).tolist() for k in ('piloto', 'copiloto')],
    }
    (OUT / 'interior.bin').write_bytes(blob)
    (OUT / 'interior.json').write_text(json.dumps(meta, separators=(',', ':')))
    print('triángulos por capa', [n // 3 for _, n in layers], 'vértices', len(uniq), 'KB', len(blob) // 1024, (OUT / 'interior.webp').stat().st_size // 1024)


def film(raw):
    """Fotogramas de la subida: por hueso, giro (cuaternión) y traslación respecto a la postura de conducir, en cuartos."""
    _, _, _, bones, parent = raw
    inv = {k: {b: np.linalg.inv(m) for b, m in SAT[k]['mats'].items()} for k in SAT}
    out = np.zeros((round(subida.SECONDS * subida.FPS) + 1, len(BONES), 7))
    out[:, :, 3] = 1
    for f in range(len(out)):
        for name, (x, idx) in SEATS.items():
            p = Pose(bones, parent)
            extra = subida.solve(p, SAT[name], f / subida.FPS, x, idx == 0)
            mats = {f"{'AB'[idx]} {b}": p.m[f'Bip01 {b}'] @ inv[name][f'Bip01 {b}'] for b in subida.PEOPLE_BONES}
            for b, m in {**mats, **extra}.items():
                i = BONE[b]
                if m is None:
                    out[f, i] = 0  # aún no está a la vista
                    continue
                q = Matrix(m[:3, :3].tolist()).to_quaternion()
                q = np.array([q.x, q.y, q.z, q.w])
                if f and out[f - 1, i, :4].dot(q) < 0:
                    q = -q
                out[f, i] = (*q, *(m[:3, 3] / 4))
    print('salto al volante', np.abs(out[-1, :, :3]).max().round(4), np.abs(out[-1, :, 4:]).max().round(4), 'alcance', np.abs(out[:, :, 4:]).max().round(2))
    return (out * 32767).clip(-32767, 32767).round().astype('<i2').transpose(1, 0, 2).copy()


sheet()
if '--lamina' in sys.argv:
    sys.exit()
raw = body()
bpy.ops.wm.read_factory_settings(use_empty=True)
crew(raw)
cabin()
FILM = film(raw)
save()
if '--ver' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index('--ver') + 1])
