#!/usr/bin/env python3
"""Modela en Blender las plantas canarias que no existen escaneadas: palmera canaria y cardón.

Uso: python canarias.py CARPETA_ESCANEOS   → palmera/palmera.blend y cardon/cardon.blend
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


palm()
cardon('cardon', 62, 5)
cardon('cardon_b', 34, 8)
