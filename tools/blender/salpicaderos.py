"""Los tres habitáculos: moderno (Rally2 y similares), de serie (grupos N y A) y clásico (históricos).

Recibe las herramientas de habitaculo.py y añade las piezas marcadas con su variante. Las piezas finas (mandos, rótulos,
rejillas) van aparte para que el juego solo las dibuje cuando la cámara va dentro.
"""
import math
import numpy as np

V = lambda *a: np.array(a, float)
BLACK, DARK, GREY, ALU, RED = (0.012, 0.012, 0.014), (0.024, 0.025, 0.028), (0.06, 0.061, 0.066), (0.42, 0.43, 0.45), (0.5, 0.02, 0.014)
WHITE, AMBER, GREEN, BLUE = (0.7, 0.7, 0.68), (0.75, 0.42, 0.02), (0.02, 0.35, 0.06), (0.02, 0.12, 0.55)
# Materiales del sombreador (src/game/vehicles/interior.ts).
MATTE, METAL, LIGHT, FLOCK, VINYL, CARBON, FOAM, PAINT, WEB, MIRROR = 0, 3, 4, 6, 7, 8, 9, 10, 11, 12


def build(T):
    """`T`: herramientas (add, tube, grid, box, curve, rot, tag) y medidas (WHEEL, WHEEL_R, WHEEL_TILT, AXIS)."""
    add, tube, grid, box, curve, rot, tag = (T[k] for k in ('add', 'tube', 'grid', 'box', 'curve', 'rot', 'tag'))
    WHEEL, R, TILT, AXIS = T['WHEEL'], T['WHEEL_R'], T['WHEEL_TILT'], T['AXIS']
    screens = []

    class Face:
        """Plano de mandos: u hacia la derecha de quien mira, v hacia arriba, h hacia fuera."""

        def __init__(self, c, tilt=0.0, yaw=0.0):
            self.c, self.tilt, self.yaw = V(*c), tilt, yaw
            self.m = rot((0, 1, 0), yaw) @ rot((1, 0, 0), tilt)

        def at(self, u, v, h=0.0):
            return self.c + self.m @ V(-u, v, -h)

        def block(self, u, v, h, size, colour, **k):
            box(self.at(u, v, h), size, colour, tilt=self.tilt, yaw=self.yaw, **k)

        def rod(self, u, v, h0, h1, r, colour, n=10, **k):
            tube([self.at(u, v, h0), self.at(u, v, h1)], r, colour, n=n, **k)

        def decal(self, u, v, w, h, cell, lift=0.001, part=(0, 0, 1, 1), kind=MATTE, colour=(1, 1, 1)):
            q = [self.at(u + sx * w / 2, v + sy * h / 2, lift) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            a, b, c, d = part
            add(q, [[0, 1, 2, 3]], uv=[[(a, b), (c, b), (c, d), (a, d)]], cell=cell, kind=kind, colour=colour)

        def ring(self, u, v, r, t, colour, n=20, h=0.0, **k):
            tube([self.at(u + r * math.sin(a), v + r * math.cos(a), h) for a in np.linspace(0, math.tau, n, endpoint=False)], t, colour, n=5, closed=True, **k)

    def surface(profile, colour, kind, half=0.715, bow=0.045, bump=None, nu=31, nv=24, sharp=0.55):
        """Cuerpo del salpicadero: un perfil (z, y) del cristal hacia abajo, extendido de puerta a puerta."""
        p = curve(profile, nv)

        def fn(u, v):
            i = v * (nv - 1)
            k = min(int(i), nv - 2)
            z, y = p[k] * (1 - i + k) + p[k + 1] * (i - k)
            s = (u - 0.5) * 2
            dz, dy = bump(s * half, v) if bump else (0, 0)
            return V(s * half, y + dy, z + bow * s * s * max(0, 1 - v * 1.2) + dz)
        grid(fn, nu, nv, colour=colour, kind=kind, sharp=sharp)

    def hood(c, w, h, z0, z1, colour, kind, square=0.55, lift=0.0, n=19):
        """Visera sobre los relojes: arco que se hunde en el salpicadero hacia delante."""
        def fn(u, v):
            a = math.pi * (1 - u)
            f = lambda x: math.copysign(abs(x) ** square, x)
            k = 1 - 0.16 * v
            return V(c[0] + w * f(math.cos(a)) * k * -1, c[1] + h * f(math.sin(a)) * k * (1 - 0.35 * v * v), z0 + (z1 - z0) * v + lift * math.sin(a))
        grid(fn, n, 5, thick=0.007, colour=colour, kind=kind, back=colour, flip=True, sharp=0.9)

    def round_vent(f, u, v, r, rim):
        f.ring(u, v, r, 0.0045, rim, n=18, h=0.004, kind=METAL)
        f.rod(u, v, -0.012, 0.0, r * 0.98, (0.004, 0.004, 0.005), n=16)
        for d in (-0.5, 0, 0.5):
            w = math.sqrt(1 - d * d) * r * 1.85
            f.block(u, v + d * r, 0.002, (w, 0.0035, 0.012), DARK)

    def vent(f, u, v, w, h, slats=4, colour=DARK, kind=VINYL):
        f.block(u, v, -0.004, (w, h, 0.012), (0.004, 0.004, 0.005))
        for s in (1, -1):
            f.block(u, v + s * (h / 2), 0.003, (w + 0.012, 0.007, 0.014), colour, kind=kind)
            f.block(u + s * (w / 2), v, 0.003, (0.007, h, 0.014), colour, kind=kind)
        for i in range(slats):
            f.block(u, v + ((i + 0.5) / slats - 0.5) * h, 0.004, (w, 0.0025, 0.012), GREY)
        f.block(u + w * 0.1, v, 0.009, (0.008, h * 0.35, 0.006), GREY)

    def toggle(f, u, v, up, colour=ALU):
        f.rod(u, v, 0, 0.005, 0.0075, ALU, n=8, kind=METAL)
        tube([f.at(u, v, 0.004), f.at(u, v + (0.011 if up else -0.011), 0.024)], [0.0028, 0.0042], colour, n=6, kind=METAL if colour is ALU else MATTE)

    def key(f, u, v, i, led, w=0.03, h=0.024):
        """Pulsador con su dibujo y su testigo."""
        f.block(u, v, 0.004, (w, h, 0.012), (0.02, 0.02, 0.022), bevel=0.002, kind=FOAM)
        f.decal(u, v - 0.001, h * 0.86, h * 0.86, 'botones', lift=0.0107, part=(i / 8, 0, (i + 1) / 8, 1))
        f.block(u, v + h * 0.5 + 0.0045, 0.002, (w * 0.55, 0.0026, 0.004), led, kind=LIGHT)

    def dialrings(f, dials):
        for u, v, r, rim in dials:
            f.ring(u, v, r, 0.0028, rim, n=22, h=0.003, kind=METAL)

    # ------------------------------------------------ volantes
    e1, e2 = V(1, 0, 0), V(0, math.cos(TILT), math.sin(TILT))
    on = lambda a, r, h=0.0: WHEEL + r * (math.sin(a) * e1 + math.cos(a) * e2) + AXIS * h
    st = [1, 0, 0]

    def rim(thick, kind, colour, flat=False, stitch=True):
        rad = lambda a: R * (1 - (0.09 * max(0, math.cos(a - math.pi) - 0.8) / 0.2 if flat else 0))
        n, m = 44, 9
        co, uv, f = [], [], []
        for i in range(n):
            a = math.tau * i / n
            c, out = on(a, rad(a)), math.sin(a) * e1 + math.cos(a) * e2
            for j in range(m):
                b = math.tau * j / m
                # Más plano por detrás y con apoyo para los pulgares arriba.
                t = thick * (1 + 0.12 * max(0, math.cos(2 * (a - 1.1)) if a < math.pi else math.cos(2 * (a + 1.1))))
                co.append(c + out * math.cos(b) * t * 0.92 + AXIS * math.sin(b) * t * 1.08)
        for i in range(n):
            for j in range(m):
                f.append([((i + 1) % n) * m + j, ((i + 1) % n) * m + (j + 1) % m, i * m + (j + 1) % m, i * m + j])
                uv.append([(1, j / m), (1, (j + 1) / m), (0, (j + 1) / m), (0, j / m)])
        add(co, f, uv=uv if stitch else None, cell='aro' if stitch else 'blanco', colour=colour, kind=kind, mov=np.tile(st, (len(co), 1)), sharp=1.5)
        tube([on(a, R) for a in np.linspace(-0.085, 0.085, 5)], thick * 1.09, (0.75, 0.5, 0.02), n=9, kind=FLOCK, mov=st)

    def spoke(a, w0, w1, r0, r1, h0, h1, colour, kind, holes=0, thick=0.0055):
        """Radio de chapa, que se estrecha hacia el aro."""
        out, side = math.sin(a) * e1 + math.cos(a) * e2, math.cos(a) * e1 - math.sin(a) * e2
        co = []
        for t in np.linspace(0, 1, 6):
            r, w, h = r0 + (r1 - r0) * t, w0 + (w1 - w0) * (t - 0.35 * math.sin(t * math.pi)), h0 + (h1 - h0) * t ** 1.4
            for s, d in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
                co.append(WHEEL + out * r + side * w * 0.5 * s + AXIS * (h + d * thick * 0.5))
        f = [[i * 4 + j, i * 4 + (j + 1) % 4, i * 4 + 4 + (j + 1) % 4, i * 4 + 4 + j] for i in range(5) for j in range(4)]
        add(co, [q[::-1] for q in f] + f, colour=colour, kind=kind, mov=np.tile(st, (len(co), 1)), sharp=0.6)
        for i in range(holes):
            t = (i + 0.7) / holes * 0.8 + 0.08
            c = WHEEL + out * (r0 + (r1 - r0) * t) + AXIS * (h0 + (h1 - h0) * t ** 1.4 + thick * 0.55)
            r = (w0 + (w1 - w0) * t) * 0.27
            tube([c - AXIS * 0.001, c + AXIS * 0.0004], r, (0.003, 0.003, 0.003), n=12, mov=st)
            tube([c + r * (math.sin(b) * side + math.cos(b) * out) for b in np.linspace(0, math.tau, 12, endpoint=False)], 0.0012, colour, n=4, closed=True, kind=kind, mov=st)

    def disc(r, h, cell, kind=MATTE):
        n = 24
        co = [WHEEL + AXIS * h] + [on(math.tau * i / n, r, h) for i in range(n)]
        uv = [[(0.5, 0.5), (0.5 - 0.5 * math.sin(math.tau * i / n), 0.5 + 0.5 * math.cos(math.tau * i / n)), (0.5 - 0.5 * math.sin(math.tau * (i + 1) / n), 0.5 + 0.5 * math.cos(math.tau * (i + 1) / n))] for i in range(n)]
        f = [[0, i + 1, (i + 1) % n + 1] for i in range(n)]
        nrm = np.cross(co[1] - co[0], co[2] - co[0])
        if nrm.dot(AXIS) < 0:
            f, uv = [q[::-1] for q in f], [q[::-1] for q in uv]
        add(co, f, uv=uv, cell=cell, kind=kind, mov=np.tile(st, (len(co), 1)))

    def modern_wheel():
        rim(0.0162, FLOCK, (0.75, 0.75, 0.78), flat=True)
        for a in (1.5, -1.5):
            spoke(a, 0.062, 0.034, 0.03, R - 0.006, -0.026, -0.004, (0.02, 0.02, 0.022), PAINT)
        for a in (math.pi - 0.36, math.pi + 0.36):
            spoke(a, 0.026, 0.02, 0.04, R * 0.93 - 0.004, -0.026, -0.004, (0.02, 0.02, 0.022), PAINT)
        tag(fine=True)
        # Placa central de carbono con sus pulsadores.
        n = 28
        shape = lambda a: 0.052 + 0.026 * abs(math.sin(a)) ** 3
        co = [on(math.tau * i / n, shape(math.tau * i / n), h) for h in (-0.024, -0.014) for i in range(n)]
        add(co, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [[n + i for i in range(n)]], colour=(0.03, 0.03, 0.033), kind=CARBON, mov=np.tile(st, (2 * n, 1)), sharp=0.5)
        parts = T['parts']
        nr = np.cross(co[n + 1] - co[n], co[n + 2] - co[n])
        if nr.dot(AXIS) < 0:
            parts[-1]['faces'] = [q[::-1] for q in parts[-1]['faces']]
        disc(0.024, -0.0125, 'centro')
        tube([on(a, 0.026, -0.0125) for a in np.linspace(0, math.tau, 20, endpoint=False)], 0.0024, ALU, n=5, closed=True, kind=METAL, mov=st)
        for a, r, c in ((1.05, 0.062, RED), (1.5, 0.066, WHITE), (1.95, 0.062, GREEN), (-1.05, 0.062, AMBER), (-1.5, 0.066, BLUE), (-1.95, 0.062, (0.3, 0.3, 0.32))):
            tube([on(a, r, -0.016), on(a, r, -0.0115)], 0.0095, (0.03, 0.03, 0.033), n=12, kind=PAINT, mov=st)
            tube([on(a, r, -0.012), on(a, r, -0.0062)], [0.0072, 0.0066], c, n=12, kind=PAINT, mov=st)
        for i in range(6):
            a = math.tau * i / 6 + 0.5
            tube([on(a, 0.036, -0.014), on(a, 0.036, -0.0115)], 0.0032, ALU, n=6, kind=METAL, mov=st)
        for k in (1, -1):  # levas de carbono
            a = k * 1.28
            tube([on(a, 0.05, -0.055), on(a, 0.12, -0.05), on(a + k * 0.03, 0.148, -0.045)], [0.006, 0.015, 0.011], (0.03, 0.03, 0.033), n=8, kind=CARBON, mov=st)
        tag(fine=False)

    def sport_wheel(colour, silver, dish, cell, kind):
        rim(0.0155, kind, colour, stitch=True)
        for a in (math.pi / 2, -math.pi / 2, math.pi):
            spoke(a, 0.046, 0.03, 0.026, R - 0.004, -dish, -0.002, silver, METAL, holes=3)
        tag(fine=True)
        tube([WHEEL + AXIS * (-dish - 0.006), WHEEL + AXIS * (-dish + 0.006)], 0.042, silver, n=24, kind=METAL, mov=st)
        for i in range(6):
            a = math.tau * i / 6 + 0.26
            tube([on(a, 0.034, -dish + 0.004), on(a, 0.034, -dish + 0.0095)], 0.0036, ALU, n=6, kind=METAL, mov=st)
        tube([WHEEL + AXIS * (-dish), WHEEL + AXIS * (-dish + 0.014)], [0.027, 0.025], BLACK, n=20, mov=st)
        disc(0.0245, -dish + 0.0145, cell)
        tag(fine=False)

    def column(end=(0.36, 0.56, 0.78)):
        tube(curve([WHEEL + AXIS * -0.05, WHEEL + AXIS * -0.22, V(*end)], 5), [0.026, 0.024, 0.02, 0.02, 0.02], GREY, n=12, kind=PAINT)

    def stalks():
        for k, c in ((1, BLACK), (-1, BLACK)):
            a = WHEEL + AXIS * -0.09
            tube(curve([a, a + V(k * 0.07, 0.006, 0), a + V(k * 0.135, 0.022, -0.008)], 6), [0.006, 0.005, 0.005, 0.005, 0.007, 0.007], c, n=7)

    # ------------------------------------------------ cambio y freno de mano
    def lever(foot, top, r, colour, knob, kc):
        a, b = V(*foot), V(*top)
        tube(curve([a, (a + b) / 2 + V(-0.012, 0, 0.012), b], 7), r, colour, n=9, kind=METAL)
        if knob == 'bola':
            tube([b + (b - a) / np.linalg.norm(b - a) * d for d in (-0.02, -0.008, 0.006, 0.02, 0.028)], [0.009, 0.02, 0.0245, 0.017, 0.004], kc, n=12, kind=PAINT, sharp=1.2)
        else:
            tube([b + (b - a) / np.linalg.norm(b - a) * d for d in (-0.05, -0.04, 0.02, 0.034, 0.04)], [0.011, 0.0165, 0.019, 0.015, 0.004], kc, n=12, kind=FOAM, sharp=1.2)

    def bellows(c, r, h, colour=BLACK):
        zs = np.linspace(0, 1, 9)
        tube([V(*c) + V(0, h * t, -0.01 * t) for t in zs], [r * (1 - 0.72 * t) * (1.0 if i % 2 else 0.86) for i, t in enumerate(zs)], colour, n=14, kind=VINYL, sharp=1.0)

    # ------------------------------------------------ paneles de puerta
    def doors(kind, colour, trim, style):
        for k in (1, -1):
            own = 'puerta' if k > 0 else None
            x = lambda y, z: 0.722 - 0.016 * math.sin(min(1, max(0, (y - 0.28) / 0.62)) * math.pi) - 0.02 * max(0, z - 0.3) ** 2

            def card(u, v, k=k):
                z, y = -0.55 + u * 1.15, 0.28 + v * 0.6
                return V(k * x(y, z), y, z)
            grid(card, 9, 7, flip=k < 0, kind=kind, colour=colour, back=(0.02, 0.02, 0.02), thick=0.01, rig=own)
            # Remate superior acolchado, junto al cristal.
            tube([V(k * 0.722, 0.89, z) for z in np.linspace(-0.55, 0.6, 6)], 0.022, trim, n=8, kind=FLOCK if style == 'moderno' else VINYL, rig=own)

            def kick(u, v, k=k):  # lateral de los pies, fijo a la carrocería
                z, y = 0.6 + u * 0.36, 0.28 + v * (0.62 + 0.02 * u)
                return V(k * (x(y, 0.6) + 0.012), y, z)
            grid(kick, 3, 5, flip=k < 0, kind=PAINT, colour=(0.03, 0.03, 0.033))
            tag(fine=True)
            if style == 'moderno':
                box((k * 0.665, 0.7, 0.0), (0.05, 0.16, 0.34), (0.035, 0.036, 0.04), bevel=0.02, kind=FOAM, rig=own)
                tube(curve([V(k * 0.7, 0.8, 0.42), V(k * 0.664, 0.755, 0.36), V(k * 0.7, 0.7, 0.31)], 8), 0.009, RED, n=7, kind=WEB, rig=own)
            else:
                box((k * 0.672, 0.68, 0.0), (0.052, 0.045, 0.36), trim, bevel=0.014, kind=VINYL, rig=own)
                box((k * 0.7, 0.42, 0.05), (0.03, 0.14, 0.62), colour, bevel=0.012, kind=VINYL, rig=own)
                if style == 'clasico':
                    c = V(k * 0.69, 0.56, 0.3)
                    tube([c, c - V(k * 0.024, 0, 0)], 0.017, ALU, n=12, kind=METAL, rig=own)
                    tube([c - V(k * 0.022, 0, 0), c + V(-k * 0.03, 0.03, -0.075)], [0.006, 0.005], ALU, n=7, kind=METAL, rig=own)
                    tube([c + V(-k * 0.026, 0.03, -0.075), c + V(-k * 0.052, 0.03, -0.075)], 0.01, BLACK, n=9, rig=own)
                tube(curve([V(k * 0.7, 0.78, 0.4), V(k * 0.672, 0.79, 0.34), V(k * 0.7, 0.78, 0.28)], 6), 0.007, ALU, n=7, kind=METAL, rig=own)
            tag(fine=False)

    def trip(c, tilt, style):
        """Cuentametros del copiloto."""
        f = Face(c, tilt)
        f.block(0, 0, -0.018, (0.165, 0.085, 0.036), (0.03, 0.03, 0.033) if style != 'clasico' else ALU, bevel=0.006, kind=PAINT if style != 'clasico' else METAL)
        screens.append([*f.at(0, 0.008, 0.0012).round(4).tolist(), tilt, 0.13, 0.05, 1])
        tag(fine=True)
        for i in range(5):
            f.rod(-0.052 + i * 0.026, -0.03, 0, 0.005, 0.006, (RED, WHITE, WHITE, WHITE, GREEN)[i], n=8, kind=PAINT)
        tag(fine=False)

    def shared_fine():
        # Luz de lectura con cuello flexible y tirador del extintor.
        tube(curve([V(-0.56, 0.93, 0.47), V(-0.6, 1.02, 0.4), V(-0.54, 1.06, 0.26), V(-0.46, 1.03, 0.2)], 14), 0.0055, (0.02, 0.02, 0.022), n=7, kind=FOAM)
        tube([V(-0.46, 1.035, 0.205), V(-0.452, 1.012, 0.19)], [0.014, 0.02], (0.03, 0.03, 0.033), n=12, kind=PAINT)

    # ================================================ MODERNO
    tag(0)
    flock = (0.05, 0.051, 0.055)

    def bump0(x, v):
        # Hueco del panel central y caída suave hacia el copiloto.
        dip = math.exp(-(x / 0.2) ** 4) * max(0, min(1, (v - 0.5) * 4))
        return 0.012 * dip, 0.006 * math.exp(-((x - 0.36) / 0.2) ** 2) * (1 - v)
    surface([(0.99, 0.875), (0.8, 0.915), (0.6, 0.935), (0.475, 0.937), (0.432, 0.915), (0.43, 0.875), (0.455, 0.8), (0.505, 0.72), (0.585, 0.665)], flock, FLOCK, bump=bump0)
    hood((0.36, 0.922), 0.138, 0.108, 0.352, 0.6, flock, FLOCK)
    d = Face((0.36, 0.978, 0.398), 0.2)
    d.block(0, 0, -0.012, (0.236, 0.1, 0.022), (0.014, 0.014, 0.016), bevel=0.005, kind=PAINT)
    screens.append([*d.at(0, 0, 0.0012).round(4).tolist(), 0.2, 0.218, 0.0818, 0])
    trip((-0.3, 0.972, 0.415), 0.28, 'moderno')
    # Pilar central de carbono, del salpicadero al túnel.
    c = Face((0.0, 0.8, 0.41), 0.12)
    c.block(0, 0.0, -0.02, (0.27, 0.215, 0.04), (0.06, 0.06, 0.065), bevel=0.01, kind=CARBON)
    box((0, 0.6, 0.45), (0.2, 0.24, 0.08), (0.06, 0.06, 0.065), tilt=0.35, bevel=0.012, kind=CARBON)
    box((0, 0.36, 0.1), (0.21, 0.24, 0.72), (0.06, 0.06, 0.065), bevel=0.03, kind=CARBON)
    modern_wheel()
    column()
    doors(CARBON, (0.065, 0.065, 0.07), flock, 'moderno')
    tag(fine=True)
    leds = [GREEN, (0.03, 0.03, 0.03), GREEN, AMBER, (0.03, 0.03, 0.03), GREEN, (0.03, 0.03, 0.03), (0.6, 0.02, 0.01)]
    for j in range(2):
        for i in range(4):
            key(c, -0.09 + i * 0.06, 0.07 - j * 0.05, j * 4 + i, leds[j * 4 + i], w=0.044, h=0.03)
    for i, col in enumerate((RED, ALU, ALU)):
        c.rod(-0.075 + i * 0.075, -0.04, 0, 0.004, 0.022, (0.05, 0.05, 0.055), n=18, kind=PAINT)
        c.rod(-0.075 + i * 0.075, -0.04, 0.003, 0.02, 0.0145, col if i else (0.02, 0.02, 0.022), n=16, kind=METAL if i else PAINT)
        c.block(-0.075 + i * 0.075, -0.034, 0.0215, (0.0025, 0.013, 0.002), WHITE)
    c.decal(0, -0.082, 0.2, 0.03, 'placa', lift=0.0012)
    for k in (1, -1):
        for s in (1, -1):
            c.rod(k * 0.125, s * 0.097, -0.001, 0.0022, 0.0045, ALU, n=6, kind=METAL)
    for x in (0.605, -0.605):
        round_vent(Face((x, 0.852, 0.436), -0.25), 0, 0, 0.041, (0.1, 0.1, 0.11))
    for x in (0.115, -0.115):
        round_vent(Face((x * 1.62, 0.868, 0.427), -0.2), 0, 0, 0.032, (0.1, 0.1, 0.11))
    Face((-0.37, 0.838, 0.443), -0.32).decal(0, 0, 0.24, 0.06, 'rally', lift=0.005)
    shared_fine()
    lever((0.075, 0.46, 0.27), (0.135, 0.815, 0.185), [0.013, 0.012, 0.011, 0.01, 0.0095, 0.009, 0.009], ALU, 'bola', (0.5, 0.02, 0.014))
    bellows((0.075, 0.46, 0.27), 0.05, 0.09)
    lever((0.0, 0.46, 0.13), (0.03, 0.77, 0.055), [0.011] * 7, (0.45, 0.02, 0.015), 'puño', BLACK)
    tube([V(-0.03, 0.49, 0.1), V(-0.03, 0.49, 0.2)], 0.017, ALU, n=12, kind=METAL)

    # ================================================ DE SERIE
    tag(1)
    soft, low = (0.05, 0.051, 0.055), (0.085, 0.086, 0.09)

    def bump1(x, v):
        # Visera ancha sobre los relojes, escalón bajo el acolchado y consola que sobresale.
        cowl = 0.045 * math.exp(-((x - 0.36) / 0.2) ** 4) * (1 - max(0, min(1, (v - 0.42) * 6))) * min(1, v * 4)
        stack = -0.035 * math.exp(-(x / 0.15) ** 6) * max(0, min(1, (v - 0.45) * 5))
        return stack, cowl
    surface([(0.99, 0.875), (0.8, 0.915), (0.6, 0.935), (0.46, 0.94), (0.412, 0.925), (0.402, 0.9), (0.42, 0.88), (0.432, 0.82), (0.44, 0.74), (0.5, 0.665)], soft, VINYL, bump=bump1, nu=37, nv=28)
    hood((0.36, 0.905), 0.172, 0.118, 0.366, 0.62, soft, VINYL, square=0.45)
    d = Face((0.36, 0.955, 0.405), 0.24)
    d.block(0, 0, -0.012, (0.305, 0.118, 0.02), (0.008, 0.008, 0.009), bevel=0.004)
    screens.append([*d.at(0, 0, 0.0012).round(4).tolist(), 0.24, 0.288, 0.108, 0])
    trip((-0.32, 0.975, 0.43), 0.28, 'serie')
    # Guantera y consola con tapa de carbono donde iba la radio.
    box((0, 0.36, 0.1), (0.19, 0.2, 0.7), low, bevel=0.025, kind=VINYL)
    c = Face((0.0, 0.795, 0.372), 0.02)
    sport_wheel((0.55, 0.55, 0.57), (0.03, 0.03, 0.033), 0.045, 'centro', FLOCK)
    column()
    doors(VINYL, low, soft, 'serie')
    tag(fine=True)
    stalks()
    dialrings(d, [(-0.072, 0, 0.0505, GREY), (0.05, 0, 0.0505, GREY)])
    vent(c, -0.056, 0.085, 0.096, 0.05)
    vent(c, 0.056, 0.085, 0.096, 0.05)
    vent(Face((0.61, 0.858, 0.425), -0.1), 0, 0, 0.11, 0.055)
    vent(Face((-0.61, 0.858, 0.425), -0.1), 0, 0, 0.11, 0.055)
    c.block(0, 0.012, -0.006, (0.212, 0.068, 0.018), (0.035, 0.035, 0.038), bevel=0.003, kind=CARBON)
    c.decal(0, -0.013, 0.2, 0.017, 'rotulos', lift=0.0037, part=(0, 0.5, 1, 1))
    for i in range(6):
        toggle(c, -0.083 + i * 0.0333, 0.016, i % 3 != 1, RED if i in (0, 5) else ALU)
    for i in range(3):
        c.rod(-0.068 + i * 0.068, -0.056, -0.004, 0.004, 0.0245, (0.02, 0.02, 0.022), n=18)
        c.rod(-0.068 + i * 0.068, -0.056, 0.002, 0.02, 0.0165, (0.05, 0.05, 0.055), n=16, kind=FOAM)
        c.block(-0.068 + i * 0.068, -0.047, 0.0212, (0.0025, 0.013, 0.002), WHITE)
    g = Face((-0.4, 0.8, 0.434), -0.1)
    for v in (-0.055, 0.055):
        g.block(0, v, -0.004, (0.32, 0.004, 0.012), (0.003, 0.003, 0.003))
    for u in (-0.16, 0.16):
        g.block(u, 0, -0.004, (0.004, 0.11, 0.012), (0.003, 0.003, 0.003))
    g.block(0, 0.038, 0.004, (0.05, 0.016, 0.01), BLACK, bevel=0.003)
    g.decal(0.08, -0.03, 0.12, 0.03, 'cumbre', lift=0.004)
    # Manómetro añadido sobre el salpicadero.
    t = Face((0.135, 0.985, 0.43), 0.2, 0.35)
    t.rod(0, 0, -0.045, 0, 0.031, (0.02, 0.02, 0.022), n=20, kind=PAINT)
    t.ring(0, 0, 0.0295, 0.0024, ALU, h=0.001, kind=METAL)
    t.decal(0, 0, 0.056, 0.056, 'reloj', lift=0.0008)
    shared_fine()
    lever((0.03, 0.46, 0.25), (0.055, 0.735, 0.17), [0.009] * 7, ALU, 'bola', (0.03, 0.03, 0.033))
    bellows((0.03, 0.455, 0.25), 0.062, 0.11)
    lever((-0.02, 0.45, 0.1), (0.0, 0.72, 0.03), [0.011] * 7, (0.3, 0.3, 0.32), 'puño', BLACK)

    # ================================================ CLÁSICO
    tag(2)
    old, old2 = (0.05, 0.047, 0.044), (0.11, 0.095, 0.078)

    def bump2(x, v):
        cowl = 0.05 * max(0, 1 - max(0, abs(x - 0.36) - 0.17) / 0.03 if abs(x - 0.36) > 0.17 else 1) * (1 - max(0, min(1, (v - 0.4) * 8))) * min(1, v * 5)
        shelf = 0.028 * max(0, min(1, (-x - 0.17) * 14)) * max(0, min(1, (v - 0.42) * 9)) * max(0, min(1, (0.8 - v) * 8))
        return shelf, cowl
    surface([(0.99, 0.875), (0.8, 0.905), (0.6, 0.918), (0.45, 0.92), (0.405, 0.915), (0.395, 0.89), (0.4, 0.84), (0.412, 0.76), (0.43, 0.7), (0.5, 0.655)], old, VINYL, bump=bump2, nu=37, nv=28, sharp=0.45)
    hood((0.36, 0.9), 0.178, 0.12, 0.36, 0.62, old, VINYL, square=0.28)
    d = Face((0.36, 0.952, 0.402), 0.22)
    d.block(0, 0, -0.012, (0.32, 0.12, 0.02), (0.012, 0.012, 0.012), bevel=0.003)
    screens.append([*d.at(0, 0, 0.0012).round(4).tolist(), 0.22, 0.3, 0.1125, 0])
    trip((-0.32, 0.958, 0.42), 0.25, 'clasico')
    box((0, 0.35, 0.1), (0.2, 0.17, 0.7), old2, bevel=0.02, kind=VINYL)
    c = Face((0.0, 0.79, 0.372), 0.0, 0.08)
    c.block(0, 0.0, -0.012, (0.245, 0.2, 0.026), (0.3, 0.3, 0.31), bevel=0.004, kind=METAL)
    sport_wheel((0.62, 0.6, 0.58), (0.36, 0.36, 0.38), 0.06, 'claxon', VINYL)
    column()
    doors(VINYL, old2, old, 'clasico')
    tag(fine=True)
    stalks()
    dialrings(d, [(-0.075, 0, 0.0525, (0.5, 0.5, 0.52)), (0.0515, 0, 0.0525, (0.5, 0.5, 0.52))])
    c.decal(0, 0.058, 0.225, 0.02, 'rotulos', lift=0.0017, part=(0, 0.5, 1, 1))
    c.decal(0, 0.003, 0.225, 0.02, 'rotulos', lift=0.0017, part=(0, 0, 1, 0.5))
    for j in range(2):
        for i in range(6):
            toggle(c, -0.094 + i * 0.0375, 0.082 - j * 0.055, (i + j) % 3 != 1, RED if (i + 2 * j) % 5 == 0 else ALU)
    for i in range(3):
        u = -0.075 + i * 0.075
        c.rod(u, -0.053, -0.002, 0.004, 0.0315, (0.01, 0.01, 0.011), n=20)
        c.ring(u, -0.053, 0.031, 0.0026, (0.5, 0.5, 0.52), h=0.005, kind=METAL)
        c.decal(u, -0.053, 0.058, 0.058, 'reloj', lift=0.0046)
    vent(Face((0.615, 0.85, 0.402), -0.05), 0, 0, 0.1, 0.05, colour=old)
    vent(Face((-0.615, 0.85, 0.42), -0.05), 0, 0, 0.1, 0.05, colour=old)
    # Listón metálico, asidero y placa del copiloto.
    g = Face((-0.4, 0.795, 0.42), -0.15)
    g.decal(0, 0.012, 0.24, 0.06, 'rally', lift=0.004)
    tube(curve([g.at(-0.14, -0.045, -0.004), g.at(-0.11, -0.045, 0.03), g.at(0.11, -0.045, 0.03), g.at(0.14, -0.045, -0.004)], 12), 0.009, BLACK, n=8, kind=VINYL)
    shared_fine()
    lever((0.03, 0.44, 0.25), (0.07, 0.72, 0.16), [0.008] * 7, ALU, 'bola', (0.02, 0.02, 0.022))
    bellows((0.03, 0.435, 0.25), 0.065, 0.11, (0.016, 0.015, 0.014))
    lever((-0.02, 0.44, 0.06), (0.0, 0.66, -0.03), [0.01] * 7, ALU, 'puño', BLACK)
    tag()
    return screens
