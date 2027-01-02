"""Lo que hace la tripulación antes de salir: entrar, cerrar la puerta, casco, cinturón y notas.

Coreografía por cinemática inversa sobre el esqueleto de Rocketbox: cada mano, pie y cadera sigue su recorrido, y
en cada fotograma se resuelven codos y rodillas. Termina en la postura de conducir, la misma de toda la carrera.
"""
import math
import numpy as np

V = lambda *a: np.array(a, float)
FPS = 10
SECONDS = 9.0
# Momentos que el juego necesita para el sonido y los planos.
TIMES = {'portazo': 3.45, 'cabina': 4.1, 'casco': 5.25, 'cierre': 6.45, 'notas': 7.2, 'hoja': 7.95}
OPEN = 0.95  # apertura de la puerta (rad)
HINGE = V(0.75, 0, 0.62)
PEOPLE_BONES = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] + [f'{s} {b}' for s in 'LR' for b in
    ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger0', 'Finger01', 'Finger1', 'Finger11', 'Finger2', 'Finger21', 'Finger3', 'Finger31', 'Finger4', 'Finger41', 'Thigh', 'Calf', 'Foot', 'Toe0']]
EXTRA = ['casco', 'cintoL', 'cintoR', 'cierre', 'puerta', 'hoja']


def rot(axis, a):
    x, y, z = np.array(axis, float) / np.linalg.norm(axis)
    c, s = math.cos(a), math.sin(a)
    k = 1 - c
    return np.array([[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]])


def ease(a, b, t):
    k = min(1, max(0, (t - a) / (b - a)))
    return k * k * (3 - 2 * k)


class Track:
    """Curva por puntos clave sin pasarse de largo (pendientes limitadas, como en las curvas de Blender)."""

    def __init__(self, *keys):
        self.t = np.array([k[0] for k in keys], float)
        self.v = np.array([np.atleast_1d(np.array(k[1], float)) for k in keys])
        h = np.diff(self.t)[:, None]
        d = np.diff(self.v, axis=0) / np.maximum(h, 1e-6)
        m = np.zeros_like(self.v)
        for i in range(1, len(self.t) - 1):
            a, b = d[i - 1], d[i]
            m[i] = np.where(a * b > 0, 2 * a * b / np.where(np.abs(a + b) < 1e-9, 1, a + b), 0)
        self.m = m

    def __call__(self, t):
        if t <= self.t[0]:
            return self.v[0].copy()
        if t >= self.t[-1]:
            return self.v[-1].copy()
        i = int(np.searchsorted(self.t, t, 'right')) - 1
        h = self.t[i + 1] - self.t[i]
        k = (t - self.t[i]) / h
        return (2 * k ** 3 - 3 * k ** 2 + 1) * self.v[i] + (k ** 3 - 2 * k ** 2 + k) * h * self.m[i] + (-2 * k ** 3 + 3 * k ** 2) * self.v[i + 1] + (k ** 3 - k ** 2) * h * self.m[i + 1]


def door_angle(t):
    return OPEN * (1 - ease(2.65, TIMES['portazo'], t) ** 1.6)


def swing(t):
    """Giro de la puerta sobre sus bisagras."""
    r = rot((0, 1, 0), -door_angle(t))
    m = np.eye(4)
    m[:3, :3], m[:3, 3] = r, HINGE - r @ HINGE
    return m


def at(m, p):
    return m[:3, :3] @ p + m[:3, 3]


def about(p, r, shift=(0, 0, 0)):
    m = np.eye(4)
    m[:3, :3], m[:3, 3] = r, p - r @ p + np.array(shift, float)
    return m


def driver(sat):
    """Recorridos del piloto. `sat`: postura de conducir (ver habitaculo.crew), donde acaba todo."""
    hip = sat['hip']
    tr = {
        'hip': Track((0, V(1.02, 0.80, 0.0)), (0.35, V(0.98, 0.76, -0.02)), (1.05, V(0.62, 0.455, -0.1)), (1.5, V(0.54, 0.425, -0.1)), (2.4, hip + V(0.02, 0.012, 0)), (2.8, hip)),
        'yaw': Track((0, 1.5), (1.15, 1.4), (2.35, 0.15), (2.7, 0)),
        'lean': Track((0, 0.5), (0.5, 0.62), (1.1, 0.5), (1.7, 0.28), (2.5, 0.05), (2.85, 0.12), (3.3, -0.1), (3.7, sat['lean']), (4.5, sat['lean'] + 0.1), (5.3, sat['lean'] + 0.06), (6.0, sat['lean'])),
        'bend': Track((0, 0.1), (1.1, 0.15), (2.4, 0.1), (9, 0.1)),
        'neck': Track((0, 0.0), (1.1, 0.3), (2.4, 0.16), (4.0, 0.16), (4.6, 0.42), (5.2, 0.3), (5.6, 0.45), (6.5, 0.42), (6.9, 0.16)),
        'look': Track((0, 0.0), (1.4, 0.1), (2.6, 0.5), (3.3, 0.4), (3.8, 0), (7.1, 0), (7.5, -0.4), (8.2, -0.35), (8.7, 0)),
    }
    return tr


def solve(p, sat, t, x, drive):
    """Coloca el esqueleto `p` en el instante `t` y devuelve las matrices de las piezas sueltas."""
    head_sat = sat['mats']['Bip01 Head']
    extra = {}
    # Casco: del regazo a la cabeza. Se describe respecto a la cabeza, así acaba siempre encajado.
    lift = Track((4.0, V(0, -0.36, 0.33, 0.9)), (4.35, V(0, -0.33, 0.34, 0.8)), (4.85, V(0, 0.16, 0.17, 0.5)), (TIMES['casco'], V(0, 0, 0, 0)))(t)
    strap = 1 - ease(5.85, 6.4, t)
    if drive:
        tr = driver(sat)
        hip, yaw, lean, bend, neck, look = (tr[k](t) for k in ('hip', 'yaw', 'lean', 'bend', 'neck', 'look'))
        ry = rot((0, 1, 0), yaw[0])
        side = ry @ V(1, 0, 0)
        p.move(hip - p.rest['Bip01 Pelvis'])
        p.turn('Bip01 Pelvis', ry @ rot((1, 0, 0), lean[0]))
        for b, a in (('Spine1', bend[0]), ('Spine2', bend[0]), ('Neck', neck[0]), ('Head', sat['head'])):
            p.turn(f'Bip01 {b}', rot(side, a))
        p.turn('Bip01 Head', rot((0, 1, 0), look[0]))
        for s, k in (('L', 1), ('R', -1)):
            p.turn(f'Bip01 {s} Clavicle', rot((0, 1, 0), -k * 0.18))
        # Pies: primero entra el derecho, luego el izquierdo, los dos por encima del estribo.
        fr, fl = sat['foot']['R'], sat['foot']['L']
        foot = {
            'R': Track((0, V(1.12, 0.1, 0.16)), (1.1, V(1.12, 0.1, 0.16)), (1.45, V(0.92, 0.47, 0.3)), (1.75, V(0.6, 0.5, 0.44)), (2.15, fr))(t),
            'L': Track((0, V(1.1, 0.1, -0.12)), (1.6, V(1.1, 0.1, -0.12)), (1.95, V(0.95, 0.48, 0.12)), (2.25, V(0.68, 0.52, 0.36)), (2.65, fl))(t),
        }
        knee = {
            'R': Track((0, V(1, 0.5, 0.25)), (1.2, V(1, 0.7, 0.3)), (1.7, V(0.4, 1, 0.4)), (2.15, V(-0.12, 1, 0.1)))(t),
            'L': Track((0, V(1, 0.5, -0.2)), (1.7, V(1, 0.8, 0.1)), (2.2, V(0.5, 1, 0.3)), (2.65, V(0.12, 1, 0.1)))(t),
        }
        toe = {
            'R': Track((0, V(0.15, -0.035, 0.02)), (1.2, V(0.15, -0.02, 0.04)), (2.15, V(-0.02, 0.09, 0.12)))(t),
            'L': Track((0, V(0.15, -0.035, -0.03)), (1.7, V(0.15, -0.02, 0)), (2.65, V(0.02, 0.09, 0.12)))(t),
        }
        for s in 'LR':
            p.reach(f'Bip01 {s} Thigh', f'Bip01 {s} Calf', f'Bip01 {s} Foot', foot[s], knee[s])
            p.aim(f'Bip01 {s} Foot', f'Bip01 {s} Toe0', p.head(f'Bip01 {s} Foot') + toe[s])
        # El casco se calcula con la cabeza ya puesta: las manos lo llevan por los lados.
        head = p.m['Bip01 Head'] @ np.linalg.inv(head_sat)
        middle = at(head, sat['casco'])
        helmet = about(middle, rot((1, 0, 0), lift[3]), lift[:3]) @ head
        extra['casco'] = helmet if t >= 4.0 else None
        belts = {'L': about(sat['cinto']['L'], rot((0, 0.25, 1), 0.62 * strap) @ rot((1, 0, 0), -0.2 * math.sin(strap * math.pi))),
                 'R': about(sat['cinto']['R'], rot((0, 0.25, 1), -0.62 * strap) @ rot((1, 0, 0), -0.2 * math.sin(strap * math.pi)))}
        extra['cintoL'], extra['cintoR'] = (belts[s] if t >= 4.0 else None for s in 'LR')
        extra['cierre'] = np.eye(4) if t >= 4.0 else None
        extra['puerta'] = swing(t)
        lap = {s: V(x + k * 0.13, 0.62, 0.17) for s, k in (('L', 1), ('R', -1))}
        pull = at(swing(t), V(0.665, 0.69, 0.17)) + V(-0.03, 0.0, -0.05)
        grab = {s: at(helmet, sat['casco'] + V(k * 0.142, -0.075, 0.0)) + V(k * 0.012, -0.06, -0.03) for s, k in (('L', 1), ('R', -1))}
        end = {s: at(belts[s], sat['punta'][s]) for s in 'LR'}
        tug = 0.05 * math.sin(ease(6.5, 6.95, t) * math.pi)
        for s, k in (('L', 1), ('R', -1)):
            belt = end[s] + V(k * 0.055, -0.05 - tug, 0.0)
            free = V(0.74, 0.86, 0.06) if s == 'L' else V(0.7, 0.78, 0.26)
            # Punto al que va la mano en cada momento, fundido entre lo que toca antes y lo que toca después.
            marks = [(0, free), (1.0, free), (1.7 if s == 'L' else 1.6, lap[s] + V(0.05, 0.06, 0)), (2.25, lap[s])]
            marks += [(2.6, pull), (TIMES['portazo'] + 0.02, pull), (3.85, lap[s])] if s == 'L' else [(3.85, lap[s])]
            marks += [(4.0, grab[s]), (TIMES['casco'] + 0.12, grab[s]), (5.85, belt), (6.95, belt), (7.55 + 0.12 * (k < 0), sat['wrist'][s])]
            w = marks[0][1]
            for (a, u), (b, v) in zip(marks, marks[1:]):
                if t >= a:
                    e = ease(a, b, t) if b > a else 1
                    w = u * (1 - e) + v * e
                    if a > 1.5 and u is not v:
                        w = w + V(0, 0, 0.05) * math.sin(e * math.pi) * (t > 4)
            wheel = ease(7.2, 7.6, t)
            hold = ease(3.85, 4.0, t) * (1 - ease(5.4, 5.8, t))
            seat = 1 - wheel - hold
            mix = lambda i, h_, l_: np.array(sat['grip'][s][i], float) * wheel + V(*h_) * hold + V(*l_) * seat
            p.reach(f'Bip01 {s} UpperArm', f'Bip01 {s} Forearm', f'Bip01 {s} Hand', w, sat['elbow'][s] * wheel + V(k * 1.0, -0.6, -0.1) * (1 - wheel))
            p.grip(s, mix(0, (-k * 0.05, 1, 0.12), (-k * 0.5, -0.12, 1)), mix(1, (0, -0.1, -1), (-k * 0.4, 1, 0.1)), sat['curl'][s] * wheel + 0.35 * hold + 0.55 * seat)
    else:
        nod = 0.05 * math.sin(t * 1.7) + 0.14 * ease(7.0, 7.5, t) * (1 - ease(8.6, 9, t))
        glance = 0.5 * ease(4.6, 5.1, t) * (1 - ease(6.6, 7.1, t))
        sat['place'](p, nod=nod, yaw=glance, arms='L')
        turn = ease(TIMES['hoja'] - 0.35, TIMES['hoja'] + 0.35, t)
        arc = math.sin(turn * math.pi)
        going = ease(7.2, 7.6, t) * (1 - ease(8.4, 8.9, t))
        book = sat['notas']
        # La mano derecha coge la hoja por fuera y la lleva al otro lado.
        reach = book['centro'] + book['giro'] @ V(-0.1 + 0.19 * turn, -0.02, 0) + V(0, 0.02 + 0.07 * arc, -0.055)
        p.reach('Bip01 R UpperArm', 'Bip01 R Forearm', 'Bip01 R Hand', sat['wrist']['R'] * (1 - going) + reach * going, sat['elbow']['R'])
        p.grip('R', np.array(sat['grip']['R'][0]) * (1 - going) + V(0.35, 0.2, 1) * going, np.array(sat['grip']['R'][1]) * (1 - going) + V(0.5, 0.9, -0.3) * going, sat['curl']['R'] * (1 - going) + 0.45 * going)
        extra['hoja'] = about(book['centro'], book['giro'] @ rot((0, 1, 0), -2.9 * turn) @ book['giro'].T)
    return extra
