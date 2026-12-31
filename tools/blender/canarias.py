#!/usr/bin/env python3
"""Modela en Blender las plantas canarias que no existen escaneadas.

Uso: python canarias.py CARPETA_ESCANEOS [nombre…]   → NOMBRE/NOMBRE.blend; sin nombres, todas.
"""
import math, sys
from pathlib import Path
import bpy
import numpy as np

OUT = Path(sys.argv[1])
rng = np.random.default_rng(12)


class Mesh:
    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], 0

    def add(self, v, f, c):
        v = np.asarray(v, float)
        c = np.broadcast_to(np.asarray(c, float), (len(v), 3))
        self.v.append(v)
        self.c.append(c)
        self.f += [tuple(i + self.n for i in face) for face in f]
        self.n += len(v)

    def build(self, name, rough, translucent):
        me = bpy.data.meshes.new(name)
        me.from_pydata(np.concatenate(self.v), [], self.f)
        me.validate()
        col = me.color_attributes.new('color', 'FLOAT_COLOR', 'POINT')
        c = np.concatenate(self.c)
        col.data.foreach_set('color', np.concatenate([c, np.ones((len(c), 1))], 1).astype(np.float32).ravel())
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        m = bpy.data.materials.new(name)
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        at = nt.nodes.new('ShaderNodeAttribute')
        at.attribute_name = 'color'
        p = nt.nodes.new('ShaderNodeBsdfPrincipled')
        p.inputs['Roughness'].default_value = rough
        nt.links.new(at.outputs['Color'], p.inputs['Base Color'])
        last = p
        if translucent:
            t = nt.nodes.new('ShaderNodeBsdfTranslucent')
            nt.links.new(at.outputs['Color'], t.inputs['Color'])
            last = nt.nodes.new('ShaderNodeMixShader')
            last.inputs[0].default_value = translucent
            nt.links.new(p.outputs[0], last.inputs[1])
            nt.links.new(t.outputs[0], last.inputs[2])
        nt.links.new(last.outputs[0], out.inputs['Surface'])
        me.materials.append(m)
        return o


def tube(path, radius, sides, twist=0.0):
    """Tubo a lo largo de `path`; radius(i, ángulo) da el radio."""
    path = np.asarray(path, float)
    v, f = [], []
    side = np.array([1.0, 0, 0])
    for i, p in enumerate(path):
        d = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        d /= np.linalg.norm(d)
        side = side - d * (side @ d)
        side /= np.linalg.norm(side)
        up = np.cross(d, side)
        for k in range(sides):
            a = 2 * math.pi * k / sides
            r = radius(i, a)
            b = a + twist * i
            v.append(p + (side * math.cos(b) + up * math.sin(b)) * r)
    for i in range(len(path) - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            f.append((a, b, b + sides, a + sides))
    return np.array(v), f


def start():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def save(name):
    objs = [o for o in bpy.data.objects if o.type == 'MESH']
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, selected_objects=objs):
        bpy.ops.object.join()
    objs[0].name = name
    (OUT / name).mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / name / f'{name}.blend'))
    print(name, len(objs[0].data.polygons), 'caras')


def palm():
    start()
    stem, green = Mesh(), Mesh()
    H = 5.4
    # Estípite con las cicatrices romboidales de las hojas viejas y la «piña» bajo la copa.
    rows, sides = 420, 96
    def r(i, a):
        z = H * i / rows
        base = 0.33 + 0.07 * math.exp(-z * 3) + 0.17 * math.exp(-((z - H) / 0.42) ** 2)
        k = 13
        u = a * k / (2 * math.pi)
        w = z / 0.105
        d = abs(((u + w * 0.5) % 1) - 0.5) + abs(((u - w * 0.5) % 1) - 0.5)
        return base * (1 + 0.075 * (0.5 - d)) + 0.012 * (w % 1)
    v, f = tube([(0.05 * math.sin(i / rows * 2.5), 0, H * i / rows - 0.05) for i in range(rows + 1)], r, sides)
    shade = 0.75 + 0.5 * ((np.hypot(v[:, 0], v[:, 1]) - 0.3) / 0.12).clip(0, 1)
    stem.add(v, f, np.array([0.17, 0.125, 0.085]) * (shade * rng.uniform(0.8, 1.2, len(v)))[:, None])
    # Unas cien hojas pinnadas de 3 m con foliolos de verdad.
    N = 118
    for n in range(N):
        t = n / (N - 1)
        yaw = n * 2.39996 + rng.normal(0, 0.08)
        lift = 1.42 - 2.25 * t ** 1.15 + rng.normal(0, 0.05)
        L = 2.75 + 0.6 * math.sin(t * math.pi) + rng.normal(0, 0.12)
        old = max(0.0, (t - 0.93) / 0.07)
        colour = np.array([0.075, 0.135, 0.028]) * (1.5 - 0.65 * t) * (1 - old) + np.array([0.30, 0.20, 0.085]) * old
        colour = colour * rng.uniform(0.85, 1.2)
        segs = 26
        p = np.array([0.0, 0.0, 0.0])
        spine = [p.copy()]
        el = lift
        for k in range(segs):
            el -= (0.030 + 0.055 * (k / segs) ** 1.5) * (1.0 + 0.5 * math.cos(lift))
            p = p + np.array([math.cos(el), 0, math.sin(el)]) * L / segs
            spine.append(p.copy())
        spine = np.array(spine) + [0.13, 0, H + 0.02 - 0.42 * t]
        c, s = math.cos(yaw), math.sin(yaw)
        turn = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
        v, f = tube(spine, lambda i, a: 0.022 * (1 - i / segs) + 0.004, 5)
        green.add(v @ turn.T, f, colour * 1.7 + [0.03, 0.02, 0])
        roll = rng.normal(0, 0.25)
        for k in range(150):
            q = 0.1 + 0.9 * k / 149
            i = min(segs - 1, int(q * segs))
            w = q * segs - i
            base = spine[i] * (1 - w) + spine[i + 1] * w
            along = spine[i + 1] - spine[i]
            along /= np.linalg.norm(along)
            up = np.cross(along, [0, 1.0, 0])
            up = up if up[2] > 0 else -up
            length = 0.52 * math.sin(math.pi * min(1, q * 0.86 + 0.13)) ** 0.6 + 0.04
            for side in (-1, 1):
                out = np.array([0, side * 1.0, 0]) * math.cos(roll * side) + up * (0.42 + rng.normal(0, 0.10)) + along * (0.62 + 0.5 * q) 
                out /= np.linalg.norm(out)
                width = np.cross(out, up * 0.6 + along * 0.8)
                width /= np.linalg.norm(width)
                droop = np.array([0, 0, -1]) * length * (0.10 + 0.22 * rng.random())
                pts = []
                for e, wd in ((0, 0.35), (0.35, 1.0), (0.7, 0.8), (1.0, 0.05)):
                    m = base + out * length * e + droop * e * e
                    pts += [m - width * 0.014 * wd, m + width * 0.014 * wd]
                tint = colour * rng.uniform(0.75, 1.3)
                green.add(np.array(pts) @ turn.T, [(0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 7, 6)], tint)
    # Racimos de támaras.
    for n in range(5):
        yaw = rng.random() * 6.28
        for k in range(130):
            q = rng.random()
            d = 0.55 + 0.35 * q + rng.normal(0, 0.05)
            a = yaw + rng.normal(0, 0.16)
            p = np.array([math.cos(a) * d, math.sin(a) * d, H - 0.25 - 0.75 * q + rng.normal(0, 0.05)])
            v, f = tube([p, p + [0, 0, 0.02], p + [0, 0, 0.04]], lambda i, a: (0.006, 0.014, 0.006)[i], 5)
            green.add(v, f, [0.42, 0.20, 0.03])
    stem.build('tronco', 0.95, 0)
    green.build('hojas', 0.5, 0.3)
    save('palmera')


def cardon(name, stems, seed):
    global rng
    rng = np.random.default_rng(seed)
    start()
    body, thorn = Mesh(), Mesh()
    for n in range(stems):
        out = math.sqrt((n + 0.4) / stems)
        yaw = n * 2.39996 + rng.normal(0, 0.15)
        h = (1.95 - 0.95 * out ** 1.6) * rng.uniform(0.8, 1.12)
        reach = 0.95 * out * rng.uniform(0.85, 1.1)
        ribs = int(rng.choice([4, 5, 5]))
        steps = int(h / 0.018)
        path = []
        for i in range(steps + 1):
            t = i / steps
            path.append((math.cos(yaw) * reach * (1 - (1 - t) ** 2.6), math.sin(yaw) * reach * (1 - (1 - t) ** 2.6), h * t ** 1.05 - 0.05))
        path = np.array(path) + np.stack([0.012 * np.sin(np.arange(steps + 1) * 0.05 + n), 0.012 * np.cos(np.arange(steps + 1) * 0.043 + n * 2), np.zeros(steps + 1)], 1)
        R = rng.uniform(0.046, 0.062)
        sides = ribs * 8
        def radius(i, a, steps=steps, R=R, ribs=ribs):
            t = i / steps
            edge = abs(math.cos(a * ribs / 2)) ** 1.6
            tip = min(1.0, math.sqrt(max(0.0, (1 - t) * h / 0.05))) * 0.98 + 0.02
            return R * tip * (0.60 + 0.52 * edge) * (1 + 0.045 * edge * math.sin(i * 1.05)) * (1 + 0.05 * math.sin(i * 0.11 + n))
        v, f = tube(path, radius, sides)
        t = np.repeat(np.arange(steps + 1) / steps, sides)
        a = np.tile(np.arange(sides) * 2 * math.pi / sides, steps + 1)
        edge = np.abs(np.cos(a * ribs / 2)) ** 5
        young = np.clip((t - 0.72) / 0.28, 0, 1)[:, None]
        wood = np.clip(1 - t / 0.16, 0, 1)[:, None]
        c = np.array([0.085, 0.125, 0.050]) * (1 - young) + np.array([0.135, 0.205, 0.062]) * young
        c = c * (1 - wood) + np.array([0.16, 0.135, 0.10]) * wood
        c = c * (1 - 0.55 * edge[:, None]) + np.array([0.24, 0.17, 0.11]) * 0.55 * edge[:, None]
        body.add(v, f, c * rng.uniform(0.85, 1.15) * rng.uniform(0.9, 1.1, (len(v), 1)))
        # Pares de espinas en cada costilla.
        for i in range(3, steps - 1, 3):
            ring = v[i * sides:(i + 1) * sides]
            for k in range(ribs):
                p = ring[k * 8]
                d = p - path[i]
                d /= np.linalg.norm(d)
                for s in (-1, 1):
                    e = np.cross(d, [0, 0, 1]) * s * 0.7 + d * 0.8 + [0, 0, -0.1]
                    e /= np.linalg.norm(e)
                    w = np.array([0, 0, 0.0014])
                    thorn.add([p - w, p + w, p + e * 0.011], [(0, 1, 2)], [0.30, 0.24, 0.18])
        # Botones rojizos en la punta.
        for _ in range(9):
            a = rng.random() * 6.28
            p = path[-1 - int(rng.integers(2, 9))] + np.array([math.cos(a), math.sin(a), 0.1]) * R * 0.8
            q, f = tube([p, p + [0, 0, 0.007], p + [0, 0, 0.014]], lambda i, a: (0.003, 0.0075, 0.003)[i], 5)
            body.add(q, f, [0.30, 0.055, 0.03])
    body.build('tallos', 0.6, 0)
    thorn.build('espinas', 0.7, 0)
    save(name)


def reseed(n):
    global rng
    rng = np.random.default_rng(n)
    start()


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def leaves(mesh, base, along, length, width, colour, bend=0.25, fold=0.0):
    """Muchas hojas de una vez: cada una, dos tramos que se arquean. Todo son matrices de N filas."""
    n = len(base)
    along = unit(along)
    ref = unit(rng.normal(size=(n, 3)) + [0, 0, 0.6])
    side = unit(np.cross(along, ref))
    up = np.cross(side, along)
    length = np.broadcast_to(length, n)[:, None] * rng.uniform(0.75, 1.2, (n, 1))
    width = np.broadcast_to(width, n)[:, None] * rng.uniform(0.8, 1.2, (n, 1))
    mid = base + along * length * 0.5 + up * length * bend * 0.12
    tip = base + along * length - up * length * bend * 0.35 + [0, 0, 0]
    tip[:, 2] -= length[:, 0] * bend * 0.25
    v = np.stack([base, mid - side * width / 2 + up * width * fold, mid + side * width / 2 + up * width * fold, tip], 1).reshape(-1, 3)
    c = np.repeat(np.broadcast_to(colour, (n, 3)) * rng.uniform(0.72, 1.28, (n, 1)), 4, 0)
    i = np.arange(n) * 4
    mesh.add(v, np.stack([i, i + 1, i + 3, i + 2], 1).tolist(), c)


def branch(mesh, a, b, ra, rb, colour, sides=6, sag=0.0, steps=5):
    t = np.linspace(0, 1, steps + 1)
    path = a + (b - a) * t[:, None]
    path[:, 2] -= sag * np.sin(t * math.pi)
    v, f = tube(path, lambda i, k: ra + (rb - ra) * i / steps, sides)
    mesh.add(v, f, np.asarray(colour) * rng.uniform(0.8, 1.2, (len(v), 1)))
    return path


def sphere(n):
    return unit(rng.normal(size=(n, 3)))


def tabaiba():
    """Tabaiba: cúpula de tallos grises que se bifurcan y un penacho de hojas en cada punta."""
    reseed(21)
    stem, green = Mesh(), Mesh()
    tips = []

    def grow(p, d, r, length, level):
        q = p + d * length
        q[2] = max(q[2], p[2] + 0.02, 0.08)
        branch(stem, p, q, r, r * 0.78, [0.33, 0.28, 0.215], 6, 0, 3)
        if level == 0:
            tips.append((q, d))
            return
        for _ in range(3 if rng.random() < 0.45 else 2):
            e = unit(d + rng.normal(0, 0.52, 3) + [0, 0, 0.16])
            grow(q, e, r * 0.76, length * rng.uniform(0.72, 0.95), level - 1)

    for n in range(8):
        a = n * 2.4 + rng.normal(0, 0.2)
        grow(np.array([math.cos(a) * 0.05, math.sin(a) * 0.05, -0.02]), unit([math.cos(a) * 0.95, math.sin(a) * 0.95, rng.uniform(0.35, 1.3)]), 0.034, 0.31, 5)
    for q, d in tips:
        k = 20
        out = unit(sphere(k) * 0.95 + d * 0.75)
        young = rng.random() < 0.3
        leaves(green, np.repeat([q], k, 0), out, 0.075, 0.015, [0.29, 0.36, 0.10] if young else [0.17, 0.245, 0.085], 0.3)
    stem.build('tallos', 0.9, 0)
    green.build('hojas', 0.55, 0.25)
    save('tabaiba')


def pad(mesh, base, up, normal, h, w, colour):
    """Pala de tunera: óvalo grueso con el borde redondeado."""
    side = unit(np.cross(up, normal))
    rows, sides = 9, 14
    v, f = [], []
    for i in range(rows + 1):
        t = i / rows
        half = w / 2 * (math.sin(math.pi * min(1, t * 0.93 + 0.055)) ** 0.62) * (0.62 + 0.5 * t if t < 0.75 else 1.0)
        for k in range(sides):
            a = 2 * math.pi * k / sides
            v.append(base + up * (h * t) + side * math.cos(a) * half + normal * math.sin(a) * min(0.018, half * 0.45))
    for i in range(rows):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            f.append((a, b, b + sides, a + sides))
    f.append(tuple(range(rows * sides, (rows + 1) * sides)))
    mesh.add(np.array(v), f, np.asarray(colour) * rng.uniform(0.85, 1.15) * rng.uniform(0.86, 1.14, (len(v), 1)))
    return side


def tunera():
    reseed(33)
    body, extra = Mesh(), Mesh()

    def grow(base, up, level, size):
        a = rng.random() * 6.283
        normal = unit(np.cross(up, [math.cos(a), math.sin(a), 0.15]))
        h, w = 0.34 * size * rng.uniform(0.85, 1.15), 0.225 * size * rng.uniform(0.85, 1.1)
        old = level >= 5
        side = pad(body, base, up, normal, h, w, [0.23, 0.215, 0.12] if old else [0.155, 0.225, 0.095] if level > 1 else [0.20, 0.30, 0.105])
        # Cochinilla: motas blancas en las palas.
        for _ in range(16):
            u, t = rng.uniform(-0.3, 0.3), rng.uniform(0.25, 0.85)
            for s in (-1, 1):
                leaves(extra, (base + up * h * t + side * w * u + normal * s * 0.0185)[None], (up + normal * s * 0.1)[None], 0.012, 0.011, [0.62, 0.60, 0.54], 0)
        if level == 0:
            for t in np.linspace(-0.9, 0.9, 6):
                if rng.random() < 0.55:
                    p = base + up * h * (0.96 - 0.25 * t * t) + side * w * 0.42 * t
                    d = unit(up + side * t)
                    v, f = tube([p, p + d * 0.02, p + d * 0.045, p + d * 0.062], lambda i, a: (0.011, 0.019, 0.02, 0.011)[i], 7)
                    extra.add(v, f, [0.42, 0.055, 0.045] if rng.random() < 0.6 else [0.44, 0.25, 0.05])
            return
        for _ in range(int(rng.choice([1, 2, 2, 3]))):
            t = rng.uniform(-1, 1)
            grow(base + up * h * (0.97 - 0.3 * t * t) + side * w * 0.4 * t, unit(up * 0.8 + side * t * 0.75 + normal * rng.normal(0, 0.35) + [0, 0, 0.32]), level - 1, size * 0.97)

    for n in range(9):
        a, r = n * 2.4, 0.42 * math.sqrt((n + 0.3) / 9)
        grow(np.array([math.cos(a) * r, math.sin(a) * r, -0.04]), unit([math.cos(a) * 0.65, math.sin(a) * 0.65, 1.0]), 5, 1.0)
    body.build('palas', 0.55, 0)
    extra.build('fruto', 0.6, 0)
    save('tunera')


def blade(mesh, spine, half, colour, tilt=0.45, cuts=0.0):
    """Hoja ancha a lo largo de un nervio; `cuts` la rasga en tiras, como hace el viento en la platanera."""
    n = len(spine) - 1
    for side in (-1, 1):
        drop = 0.0
        for i in range(n):
            if rng.random() < cuts:
                drop = rng.uniform(0, 0.55)
            d = unit(spine[i + 1] - spine[i])
            out = np.cross(d, [0, 0, 1.0])
            out = unit(out + 1e-6) * side
            up = np.cross(out, d) * side
            up = up if up[2] > 0 else -up
            pts = []
            for q, e in ((i, 0.0), (i + 1, -0.004 if cuts else 0)):
                w = half(q / n)
                mid = spine[q] + out * w * 0.55 + up * w * tilt * 0.55
                end = spine[q] + out * w * (1 - drop * 0.35) + up * w * (tilt * 0.75 - drop * 1.25)
                pts += [spine[q] + d * e, mid + d * e, end + d * e]
            c = np.asarray(colour) * rng.uniform(0.86, 1.14)
            mesh.add(np.array(pts), [(0, 1, 4, 3), (1, 2, 5, 4)], np.stack([c * 1.25, c, c, c * 1.25, c, c * 1.0]))


def platanera():
    reseed(45)
    stem, green = Mesh(), Mesh()
    for px, py, size in ((0, 0, 1.0), (0.75, 0.3, 0.72), (-0.45, 0.6, 0.5)):
        H = 2.35 * size
        o = np.array([px, py, 0])
        v, f = tube([o + [0, 0, H * i / 30 - 0.05] for i in range(31)], lambda i, a: (0.15 - 0.075 * i / 30) * size * (1 + 0.05 * math.sin(a * 5 + i * 0.3)), 18)
        stem.add(v, f, np.array([0.235, 0.215, 0.085]) * (rng.uniform(0.6, 1.3, 31).repeat(18) * rng.uniform(0.85, 1.15, len(v)))[:, None])
        N = 11
        for n in range(N + 4):
            dead = n >= N
            t = min(1, n / (N - 1))
            yaw, el = n * 2.39996 + rng.normal(0, 0.15), 1.38 - 1.15 * t if not dead else -1.05
            L = (2.05 + 0.35 * math.sin(t * 3)) * size * (0.6 if dead else 1)
            p = o + [math.cos(yaw) * 0.05, math.sin(yaw) * 0.05, H - 0.25 * t * size - (0.35 * size if dead else 0)]
            spine = [p]
            for k in range(34):
                el -= (0.015 + 0.075 * (k / 34) ** 1.3) * (0.7 + t * 0.6) * (0.2 if dead else 1)
                p = p + np.array([math.cos(yaw) * math.cos(el), math.sin(yaw) * math.cos(el), math.sin(el)]) * L / 34
                spine.append(p)
            spine = np.array(spine)
            c = np.array([0.34, 0.23, 0.11]) if dead else np.array([0.135, 0.255, 0.045]) * (1.35 - 0.35 * t)
            v, f = tube(spine, lambda i, a: (0.026 * (1 - i / 35) + 0.004) * size, 5)
            green.add(v, f, c * 1.45 + [0.03, 0.03, 0.01])
            blade(green, spine[5:], lambda q: (0.12 if dead else 0.31) * size * math.sin(math.pi * min(1, q * 0.88 + 0.1)) ** 0.55, c, 0.35, 0.05 + 0.3 * t)
        if size == 1.0:
            # Piña de plátanos y su bellota morada.
            for i in range(9):
                for k in range(13):
                    a = k / 13 * 6.283
                    b = np.array([0.42 + math.cos(a) * 0.075, -0.12 + math.sin(a) * 0.075, H - 0.38 - i * 0.075])
                    d = np.array([math.cos(a), math.sin(a), 0.95])
                    v, f = tube([b, b + d * 0.045, b + d * [0.05, 0.05, 0.1]], lambda i, a: (0.012, 0.017, 0.007)[i], 5)
                    green.add(v, f, [0.22, 0.31, 0.075])
            branch(stem, np.array([0.05, 0, H - 0.05]), np.array([0.42, -0.12, H - 0.2]), 0.035, 0.03, [0.2, 0.25, 0.08], 6, -0.1)
            v, f = tube([(0.42, -0.12, H - 1.0 - 0.05 * i) for i in range(6)], lambda i, a: (0.012, 0.04, 0.055, 0.05, 0.03, 0.005)[i], 9)
            stem.add(v, f, [0.16, 0.035, 0.06])
    stem.build('tronco', 0.8, 0)
    green.build('hojas', 0.42, 0.35)
    save('platanera')


def drago():
    """Drago: tronco grueso, ramas que se parten en dos y copa de paraguas con rosetas de espadas."""
    reseed(52)
    stem, green = Mesh(), Mesh()
    tips = []

    def grow(p, d, r, length, level):
        q = p + d * length
        path = [p + (q - p) * t for t in np.linspace(0, 1, 9)]
        v, f = tube(path, lambda i, a: r * (1 - 0.18 * i / 8) * (1.16 if i in (0, 8) else 1.0) * (1 + 0.03 * math.sin(a * 3 + i)), 12)
        stem.add(v, f, np.array([0.33, 0.275, 0.21]) * (np.tile([1.0, 0.86], 5)[:9].repeat(12) * rng.uniform(0.85, 1.15, len(v)))[:, None])
        if level == 0:
            tips.append((q, d))
            return
        for k in range(3 if level > 2 or rng.random() < 0.35 else 2):
            e = unit(d * 0.85 + unit(rng.normal(0, 1, 3) * [1, 1, 0.25]) * 0.62 + [0, 0, 0.2])
            grow(q, e, r * 0.72, length * rng.uniform(0.72, 0.9), level - 1)

    v, f = tube([(0.03 * math.sin(i * 0.4), 0, 0.12 * i - 0.1) for i in range(20)], lambda i, a: 0.27 + 0.16 * math.exp(-i * 0.35) + 0.018 * math.sin(a * 5 + i * 0.5), 26)
    stem.add(v, f, np.array([0.34, 0.285, 0.22]) * rng.uniform(0.75, 1.15, (len(v), 1)))
    for n in range(6):
        a = n * 1.047 + rng.normal(0, 0.15)
        grow(np.array([math.cos(a) * 0.1, math.sin(a) * 0.1, 2.1]), unit([math.cos(a) * 0.8, math.sin(a) * 0.8, 0.95]), 0.15, 0.72, 4)
    for q, d in tips:
        k = 62
        out = unit(sphere(k) * [1, 1, 0.75] + d * 0.35 + [0, 0, 0.35])
        leaves(green, np.repeat([q], k, 0) + out * 0.02, out, 0.44, 0.034, [0.125, 0.20, 0.105], 0.35)
    stem.build('tronco', 0.9, 0)
    green.build('hojas', 0.45, 0.2)
    save('drago')


def aulaga():
    """Aulaga: bola de tallos finos en zigzag, casi sin hoja, con flores amarillas."""
    reseed(64)
    stem, flower = Mesh(), Mesh()

    def grow(p, d, r, length, level):
        for _ in range(3):
            q = p + unit(d + rng.normal(0, 0.55, 3)) * length
            q[2] = max(q[2], 0.02 + rng.random() * 0.05)
            v, f = tube([p, q], lambda i, a: r, 4)
            stem.add(v, f, np.array([0.30, 0.31, 0.13] if level < 3 else [0.32, 0.27, 0.175]) * rng.uniform(0.7, 1.25))
            if level:
                grow(q, unit(d + rng.normal(0, 0.8, 3) + [0, 0, 0.05]), r * 0.84, length * 0.9, level - 1)
            elif rng.random() < 0.05:
                leaves(flower, np.repeat([q], 7, 0), sphere(7) + d, 0.016, 0.009, [0.75, 0.5, 0.03], 0)
            p = q

    for n in range(26):
        a, o = n * 2.39996, math.sqrt((n + 0.5) / 26)
        grow(np.array([math.cos(a) * 0.05 * o, math.sin(a) * 0.05 * o, 0]), unit([math.cos(a) * o * 1.5, math.sin(a) * o * 1.5, 1.0 - 0.5 * o]), 0.0052, 0.085, 4)
    stem.build('tallos', 0.8, 0.1)
    flower.build('flor', 0.5, 0.3)
    save('aulaga')


def tajinaste():
    """Tajinaste rojo del Teide: roseta plateada y espiga de dos metros cuajada de flores."""
    reseed(71)
    green, flower = Mesh(), Mesh()
    for x, y, H in ((0, 0, 2.1), (0.55, 0.25, 1.55), (-0.35, 0.5, 1.8)):
        o = np.array([x, y, 0.0])
        k = 260
        a = rng.random(k) * 6.283
        out = np.stack([np.cos(a), np.sin(a), rng.uniform(-0.05, 1.5, k)], 1)
        leaves(green, np.repeat([o + [0, 0, 0.12]], k, 0), out, 0.42, 0.028, [0.31, 0.35, 0.235], 0.6)
        branch(green, o, o + [0, 0, H], 0.045, 0.01, [0.25, 0.26, 0.14], 8)
        k = 9000
        t = rng.random(k) ** 0.9
        r = 0.155 * np.minimum(1, (1 - t) * 1.6 + 0.12) * np.minimum(1, t * 9 + 0.5)
        a = rng.random(k) * 6.283
        d = np.stack([np.cos(a), np.sin(a), np.full(k, 0.25)], 1)
        base = o + np.stack([np.cos(a) * r, np.sin(a) * r, 0.28 + t * (H - 0.28)], 1)
        c = np.where(rng.random((k, 1)) < 0.2, [0.36, 0.30, 0.20], np.where(rng.random((k, 1)) < 0.35, [0.62, 0.13, 0.115], [0.47, 0.045, 0.05]))
        leaves(flower, base, d, 0.03, 0.019, c, 0)
    green.build('hojas', 0.6, 0.2)
    flower.build('flor', 0.6, 0.25)
    save('tajinaste')


def pitera(name, seed, stalk):
    reseed(seed)
    green = Mesh()
    N = 42
    for n in range(N):
        t = n / (N - 1)
        yaw, el = n * 2.39996, 1.48 - 1.35 * t ** 0.85
        L = 1.35 * (0.72 + 0.38 * math.sin(t * 2.4)) * rng.uniform(0.9, 1.1)
        p = np.array([math.cos(yaw) * 0.06, math.sin(yaw) * 0.06, 0.18 - 0.12 * t])
        spine = [p]
        for k in range(16):
            el -= 0.018 + 0.03 * t * (k / 16)
            p = p + np.array([math.cos(yaw) * math.cos(el), math.sin(yaw) * math.cos(el), math.sin(el)]) * L / 16
            spine.append(p)
        spine = np.array(spine)
        c = np.array([0.22, 0.285, 0.215]) * rng.uniform(0.85, 1.15)
        if n > N - 5:
            c = np.array([0.36, 0.26, 0.15])
        blade(green, spine, lambda q: 0.105 * (1 - q) ** 0.75 * (0.72 + 1.1 * q * (1 - q) * 2) + 0.002, c, 0.62)
        v, f = tube(spine, lambda i, a: 0.03 * (1 - i / 16) + 0.002, 5)
        green.add(v - [0, 0, 0.012], f, c)
    if stalk:
        H = 5.6
        branch(green, np.array([0, 0, 0.2]), np.array([0.12, 0.05, H]), 0.075, 0.022, [0.33, 0.26, 0.15], 9, 0, 14)
        for i in range(19):
            z = H * (0.56 + 0.43 * i / 19)
            a = i * 2.39996
            L = 0.75 * (1 - (i / 21) ** 1.6) + 0.1
            q = np.array([0.12 * z / H, 0.05 * z / H, z])
            e = q + [math.cos(a) * L, math.sin(a) * L, 0.18 * L]
            branch(green, q, e, 0.018, 0.012, [0.34, 0.26, 0.15], 5, 0.05)
            k = 150
            leaves(green, e + rng.normal(0, 1, (k, 3)) * [0.13, 0.13, 0.035] * (0.6 + L * 0.6), sphere(k) * [0.4, 0.4, 0.3] + [0, 0, 1], 0.09, 0.022, [0.40, 0.33, 0.12], 0)
    green.build('hojas', 0.55, 0.05)
    save(name)


def helecho():
    reseed(83)
    green = Mesh()
    for n in range(30):
        yaw, L = n * 2.39996, rng.uniform(0.75, 1.15)
        el = rng.uniform(0.75, 1.35)
        p = np.array([math.cos(yaw) * 0.05, math.sin(yaw) * 0.05, 0])
        spine = [p]
        for k in range(24):
            el -= 0.03 + 0.055 * k / 24
            p = p + np.array([math.cos(yaw) * math.cos(el), math.sin(yaw) * math.cos(el), math.sin(el)]) * L / 24
            spine.append(p)
        spine = np.array(spine)
        c = np.array([0.125, 0.225, 0.045]) * rng.uniform(0.8, 1.3) if rng.random() > 0.1 else np.array([0.33, 0.20, 0.075])
        v, f = tube(spine, lambda i, a: 0.0045, 4)
        green.add(v, f, c * 1.2)
        for q in np.linspace(0.12, 0.99, 30):
            i = min(23, int(q * 24))
            b, d = spine[i] + (spine[i + 1] - spine[i]) * (q * 24 - i), unit(spine[i + 1] - spine[i])
            out = unit(np.cross(d, [0, 0, 1.0]))
            size = 0.21 * math.sin(math.pi * min(1, q * 0.8 + 0.2)) ** 0.8 + 0.015
            for s in (-1, 1):
                axis = unit(out * s + d * 0.35 - [0, 0, 0.12])
                m = 9
                at = b + axis * size * np.linspace(0.05, 0.95, m)[:, None]
                for w in (-1, 1):
                    leaves(green, at, np.repeat([d * w + axis * 0.45], m, 0), size * 0.24 * (1.15 - np.linspace(0, 1, m)), size * 0.10, c, 0.15)
    green.build('hojas', 0.6, 0.35)
    save('helecho')


def crown(green, blobs, count, size, colour, inner=0.55):
    """Copa: hojas repartidas por la piel de varias bolas; las de abajo, más oscuras."""
    for c, r in blobs:
        k = int(count * r * r)
        d = sphere(k)
        q = c + d * [r, r, r * 0.8] * rng.uniform(inner, 1.0, (k, 1)) ** 0.4
        tone = np.asarray(colour) * (0.82 + 0.3 * d[:, 2:3]) * rng.uniform(0.85, 1.15)
        leaves(green, q, d + rng.normal(0, 0.7, (k, 3)) + [0, 0, 0.15], size, size * 0.42, tone, 0.3)


def laurel():
    """Árbol de monteverde: varios pies y copa cerrada y redonda, de verde oscuro y lustroso."""
    reseed(91)
    stem, green = Mesh(), Mesh()
    blobs = []
    for n in range(4):
        a = n * 1.7
        foot = np.array([math.cos(a) * 0.22, math.sin(a) * 0.22, -0.1])
        head = np.array([math.cos(a) * 0.95, math.sin(a) * 0.95, rng.uniform(3.4, 4.4)])
        path = branch(stem, foot, head, 0.15, 0.07, [0.042, 0.036, 0.028], 9, -0.2, 8)
        for k in range(19):
            b = k * 2.4 + n
            e = head + np.array([math.cos(b) * rng.uniform(0.5, 1.7), math.sin(b) * rng.uniform(0.5, 1.7), rng.uniform(-0.7, 2.5)])
            branch(stem, path[int(rng.integers(4, 9))], e, 0.05, 0.015, [0.042, 0.036, 0.028], 5, -0.1)
            blobs.append((e + rng.normal(0, 0.12, 3), rng.uniform(0.3, 0.78)))
    crown(green, blobs, 2300, 0.165, [0.085, 0.145, 0.036], 0.3)
    stem.build('tronco', 0.9, 0)
    green.build('hojas', 0.38, 0.22)
    save('laurel')


def vid():
    reseed(97)
    stem, green = Mesh(), Mesh()
    blobs = []
    for n in range(13):
        a = n * 2.39996
        r = 0.78 * math.sqrt((n + 0.4) / 13)
        e = np.array([math.cos(a) * r, math.sin(a) * r, 0.36 + 0.14 * rng.random() - r * 0.16])
        branch(stem, np.array([0, 0, 0.0]), e, 0.026, 0.009, [0.22, 0.16, 0.11], 5, -0.1)
        blobs.append((e, rng.uniform(0.2, 0.3)))
    crown(green, blobs, 5200, 0.10, [0.20, 0.30, 0.065], 0.3)
    stem.build('cepa', 0.9, 0)
    green.build('hojas', 0.55, 0.35)
    save('vid')


def pino(name, seed, H, low):
    """Pino canario: tronco rojizo recto y acículas largas y colgantes, en borlas separadas."""
    reseed(seed)
    stem, green = Mesh(), Mesh()
    v, f = tube([(0.12 * math.sin(i * 0.11 + seed), 0.1 * math.sin(i * 0.08), H * i / 40 - 0.1) for i in range(41)], lambda i, a: (0.27 * (1 - i / 41) ** 0.8 + 0.02) * (1 + 0.07 * math.sin(a * 6 + i * 1.7)), 20)
    stem.add(v, f, np.array([0.105, 0.06, 0.042]) * rng.uniform(0.55, 1.35, (len(v), 1)))
    tufts = []
    z = H * low
    while z < H * 0.985:
        t = (z - H * low) / (H * (1 - low))
        reach = H * 0.235 * (1 - t) ** 0.62 * (0.72 + 0.28 * min(1, t * 5)) + 0.25
        for _ in range(int(rng.integers(4, 7))):
            a = rng.random() * 6.283
            L = reach * rng.uniform(0.65, 1.12)
            o = np.array([0.12 * math.sin(z / H * 40 * 0.11 + seed), 0.1 * math.sin(z / H * 40 * 0.08), z])
            e = o + [math.cos(a) * L, math.sin(a) * L, L * (0.12 + 0.55 * t) + rng.normal(0, 0.15)]
            path = branch(stem, o, e, 0.035 + 0.02 * L, 0.013, [0.095, 0.06, 0.042], 5, L * 0.13)
            for q in np.linspace(0.32, 1, max(3, int(L * 4.2))):
                i = min(4, int(q * 5))
                b = path[i] + (path[i + 1] - path[i]) * (q * 5 - i)
                s = np.array([-math.sin(a), math.cos(a), 0]) * rng.normal(0, 0.42) * (0.45 + 0.6 * L * 0.4) + [0, 0, rng.uniform(0, 0.22)]
                branch(stem, b, b + s, 0.011, 0.007, [0.1, 0.065, 0.045], 4, 0, 1)
                tufts.append(b + s)
        z += H * 0.036 * rng.uniform(0.8, 1.2)
    tufts.append(np.array([0.12 * math.sin(4.4 + seed), 0, H]))
    for q in tufts:
        k = 95
        d = unit(sphere(k) + [0, 0, 0.45])
        young = rng.uniform(0.85, 1.3)
        leaves(green, np.repeat([q], k, 0) - d * 0.02, d, 0.40, 0.013, np.array([0.135, 0.195, 0.055]) * young, 0.9)
    print(name, len(tufts), 'borlas')
    stem.build('tronco', 0.95, 0)
    green.build('acículas', 0.5, 0.25)
    save(name)


ALL = {
    'palmera': palm,
    'cardon': lambda: cardon('cardon', 62, 5),
    'cardon_b': lambda: cardon('cardon_b', 34, 8),
    'tabaiba': tabaiba, 'tunera': tunera, 'platanera': platanera, 'drago': drago, 'aulaga': aulaga, 'tajinaste': tajinaste,
    'pitera': lambda: pitera('pitera', 77, False), 'pitera_flor': lambda: pitera('pitera_flor', 78, True),
    'helecho': helecho, 'laurel': laurel, 'vid': vid,
    'pino': lambda: pino('pino', 12, 15.5, 0.24), 'pino_alto': lambda: pino('pino_alto', 19, 19.0, 0.42),
}
for n in sys.argv[2:] or ALL:
    ALL[n]()
