"""Gestos de trabajo de los mecánicos: parten de una postura grabada y llevan las manos adonde está la pieza.

La biblioteca no trae a nadie usando herramientas. Aquí se conserva lo grabado (respiración, peso, cabeza) y se resuelven
los brazos, las piernas y la espalda por cinemática inversa, con los mismos huesos y en el mismo formato que gente.py.
Ejes de la persona: mira a +z, y arriba, x a su izquierda. El orden de los huesos es el de gente.BONES.
"""
import math
import numpy as np

PELVIS, SPINE, SPINE1, SPINE2, NECK, HEAD = range(6)
LEFT, RIGHT = 6, 16
CLAV, UPPER, FORE, HAND, THUMB, FINGER, TIP, THIGH, CALF, FOOT = range(10)
X, Y, Z = np.eye(3)


def mul(a, b):
    a, b = np.asarray(a, float), np.asarray(b, float)
    w, x, y, z = np.moveaxis(a, -1, 0)
    W, I, J, K = np.moveaxis(b, -1, 0)
    return np.stack([w * W - x * I - y * J - z * K, w * I + x * W + y * K - z * J, w * J - x * K + y * W + z * I, w * K + x * J - y * I + z * W], -1)


def inv(q):
    return np.asarray(q) * [1, -1, -1, -1]


def turn(q, v):
    return mul(mul(q, np.concatenate([np.zeros((*np.shape(v)[:-1], 1)), v], -1)), inv(q))[..., 1:]


def axis(v, angle):
    v = np.asarray(v, float) / np.linalg.norm(v)
    return np.concatenate([[math.cos(angle / 2)], v * math.sin(angle / 2)])


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def frame(x, y=None, z=None):
    """Giro cuyo eje x es `x` y cuyo eje y (o z) se acerca todo lo posible al dado."""
    x = unit(x)
    if y is not None:
        z = unit(np.cross(x, y))
        y = np.cross(z, x)
    else:
        y = unit(np.cross(z, x))
        z = np.cross(x, y)
    m = np.column_stack([x, y, z])
    w = math.sqrt(max(1e-9, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    if w > 1e-2:
        return unit([w, (m[2, 1] - m[1, 2]) / (4 * w), (m[0, 2] - m[2, 0]) / (4 * w), (m[1, 0] - m[0, 1]) / (4 * w)])
    i = int(np.argmax(np.diag(m)))
    j, k = (i + 1) % 3, (i + 2) % 3
    s = math.sqrt(1 + m[i, i] - m[j, j] - m[k, k]) * 2
    q = np.zeros(4)
    q[0], q[i + 1], q[j + 1], q[k + 1] = (m[k, j] - m[j, k]) / s, s / 4, (m[j, i] + m[i, j]) / s, (m[k, i] + m[i, k]) / s
    return q


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


class Body:
    def __init__(self, rest, parents):
        self.parents = parents
        q, t = np.array([r[:4] for r in rest]), np.array([r[4:] for r in rest])
        self.offset = np.array([turn(inv(q[p]), t[b] - t[p]) if p >= 0 else t[b] for b, p in enumerate(parents)])
        self.leg = t[0][1] / 0.9

    def places(self, q, hip):
        t = np.zeros((len(self.parents), 3))
        for b, p in enumerate(self.parents):
            t[b] = np.asarray(hip) * self.leg if p < 0 else t[p] + turn(q[p], self.offset[b])
        return t

    def under(self, bone):
        out = {bone}
        for b, p in enumerate(self.parents):
            if p in out:
                out.add(b)
        return sorted(out)

    def bend(self, q, bone, r):
        """Gira un hueso y todo lo que cuelga de él, en ejes del mundo."""
        for b in self.under(bone):
            q[b] = mul(r, q[b])

    def reach(self, q, hip, side, first, target, pole, sign, grip=None, curl=(0.9, 1.0), thumb=None):
        """Lleva muñeca (o tobillo) a `target`; el codo (o la rodilla) se va hacia `pole`. `grip`: dedos y palma."""
        a, b, c = side + first, side + first + 1, side + first + 2
        t = self.places(q, hip)
        s = t[a]
        la, lb = np.linalg.norm(self.offset[b]), np.linalg.norm(self.offset[c])
        d = np.asarray(target, float) - s
        far = np.linalg.norm(d)
        k = min(far, (la + lb) * 0.985)
        d = d / far
        along = (la * la - lb * lb + k * k) / (2 * k)
        out = np.asarray(pole, float) - d * np.dot(pole, d)
        elbow = s + d * along + unit(out) * math.sqrt(max(0, la * la - along * along))
        wrist = s + d * k
        n = unit(np.cross(elbow - s, wrist - elbow)) * sign
        q[a] = frame(elbow - s, z=n)
        if grip is None:
            q[b] = frame(wrist - elbow, z=n)
            return far - k
        hand = frame(grip[0], y=grip[1])
        # El antebrazo reparte la torsión entre el codo y la muñeca.
        zh = turn(hand, Z)
        q[b] = frame(wrist - elbow, z=n + 0.9 * zh if np.dot(n, zh) > -0.6 else n)
        rel = mul(inv(q[c]), q[side + THUMB]) if thumb is None else thumb
        q[c] = hand
        q[side + THUMB] = mul(hand, rel)
        q[side + FINGER] = mul(hand, axis(Z, curl[0]))
        q[side + TIP] = mul(q[side + FINGER], axis(Z, curl[1]))
        return far - k


def calm(q, hips, amount):
    """Baja la amplitud de lo grabado hacia su postura media."""
    base = q[0].copy()
    s = np.sign((q * base).sum(-1, keepdims=True))
    mean = (q * s).mean(0)
    mean /= np.linalg.norm(mean, axis=-1, keepdims=True)
    out = mean * (1 - amount) + q * np.sign((q * mean).sum(-1, keepdims=True)) * amount
    return out / np.linalg.norm(out, axis=-1, keepdims=True), hips.mean(0) * (1 - amount) + hips * amount


def track(keys, t, period):
    """Interpola con suavidad entre claves (segundo, valores…), en bucle."""
    times = [k[0] for k in keys] + [period]
    vals = [np.asarray(k[1], float) for k in keys] + [np.asarray(keys[0][1], float)]
    i = max(j for j in range(len(times) - 1) if times[j] <= t)
    return vals[i] + (vals[i + 1] - vals[i]) * ease((t - times[i]) / (times[i + 1] - times[i]))


def signs(body, q, hips):
    """Hacia dónde flexionan codos y rodillas, leído de una postura agachada."""
    t = body.places(q[0], hips[0])
    def one(side, first):
        a, b, c = side + first, side + first + 1, side + first + 2
        return np.sign(np.dot(np.cross(t[b] - t[a], t[c] - t[b]), turn(q[0][a], Z)))
    return {(s, f): one(s, f) for s in (LEFT, RIGHT) for f in (UPPER, THIGH)}


def look(body, q, hip, at, limit=0.7):
    """Gira cuello y cabeza hacia un punto."""
    t = body.places(q, hip)
    ahead = turn(q[HEAD], Y)
    want = unit(np.asarray(at) - t[HEAD])
    for bone, share in ((NECK, 0.45), (HEAD, 1.0)):
        ahead = turn(q[HEAD], Y)
        ax = np.cross(ahead, want)
        if np.linalg.norm(ax) < 1e-4:
            return
        ang = min(limit, math.atan2(np.linalg.norm(ax), np.dot(ahead, want)))
        body.bend(q, bone, axis(ax, ang * share))


def wheel(body, crouch, flex, frames, seconds=9.6):
    """En cuclillas ante el buje: cinco tuercas con la pistola y un vistazo al freno."""
    q, hips = calm(*crouch, 0.35)
    hub = np.array([0, 0.62, 0.60])
    worst = 0
    for i in range(frames):
        t = i / frames * seconds
        hip = hips[i]
        # Cada tuerca: llegar, apretar con un temblor y soltar.
        keys = []
        for n in range(5):
            a = 2 * math.pi * (n * 2 % 5) / 5 + 0.3
            nut = hub + [0.055 * math.cos(a), 0.055 * math.sin(a), 0]
            keys += [(n * 1.3 + 0.35, [*(nut - [0, 0.055, 0.255]), 0]), (n * 1.3 + 0.55, [*(nut - [0, 0.055, 0.225]), 1]), (n * 1.3 + 1.0, [*(nut - [0, 0.055, 0.225]), 1])]
        rest = [-0.2, 0.47, 0.30, 0]
        keys = [(0, rest), *keys, (6.9, rest), (9.2, rest)]
        *wrist, work = track(keys, t, seconds)
        shake = work * 0.0022 * np.array([math.sin(t * 61), math.sin(t * 73 + 1), 0])
        body.bend(q[i], SPINE, axis(X, 0.1 + 0.03 * work))
        look(body, q[i], hip, hub + [0, 0.02, 0] if t < 6.9 else hub + [0.1, -0.05, 0])
        worst = max(worst, body.reach(q[i], hip, RIGHT, UPPER, np.array(wrist) + shake, [-0.7, -0.9, -0.1], flex[RIGHT, UPPER], ([0.12, -0.12, 1], [1, 0, 0]), (1.05, 1.15)))
        left = track([(0, [0.17, 0.72, 0.44]), (6.7, [0.17, 0.72, 0.44]), (7.4, [0.12, 0.60, 0.50]), (8.1, [0.15, 0.68, 0.50]), (8.8, [0.17, 0.72, 0.44])], t, seconds)
        worst = max(worst, body.reach(q[i], hip, LEFT, UPPER, left, [0.9, -0.6, 0], flex[LEFT, UPPER], ([-0.35, 0.45, 0.8], [-0.75, 0.1, -0.35]), (0.5, 0.55)))
    return q, hips, seconds, worst


def bonnet(body, stand, flex, frames, seconds=8.0):
    """Inclinado sobre el motor de un coche en borriquetas: una mano sujeta y la otra va y viene con la carraca."""
    q, hips = calm(*stand, 0.5)
    worst = 0
    for i in range(frames):
        t = i / frames * seconds
        hip = hips[i] + [0.0, -0.03, -0.10]
        breath = math.sin(2 * math.pi * t / seconds * 2)
        body.bend(q[i], PELVIS, axis(X, 0.18))
        for s in (LEFT, RIGHT):
            out = 1 if s == LEFT else -1
            body.reach(q[i], hip, s, THIGH, [0.14 * out, 0.10, 0.02 - 0.05 * out], [0.1 * out, 0, 1], flex[s, THIGH])
            q[i][s + FOOT] = stand[0][0][s + FOOT]
        body.bend(q[i], SPINE, axis(X, 0.30 + 0.012 * breath))
        body.bend(q[i], SPINE2, axis(X, 0.26))
        pull = track([(0, [0]), (0.7, [1]), (1.1, [0]), (1.8, [1]), (2.2, [0]), (2.9, [1]), (3.3, [0]), (4.0, [1]), (4.5, [0]), (6.0, [0.15]), (7.2, [0.1])], t, seconds)[0]
        # El mango va de la mano derecha a la tuerca; la mano lo coge por encima, con el pulgar hacia ella.
        a = math.radians(38 - 62 * pull)
        nut = np.array([0.05, 1.02, 0.56])
        arm = np.array([math.cos(a), 0, math.sin(a)])
        ahead = np.array([-math.sin(a), 0, math.cos(a)])
        wrist = nut - arm * 0.2 - ahead * 0.085 + [0, 0.095, 0]
        look(body, q[i], hip, nut + [0, 0, 0.02])
        worst = max(worst, body.reach(q[i], hip, RIGHT, UPPER, wrist, [-1, 0.25, -0.3], flex[RIGHT, UPPER], (ahead, [0, -1, 0]), (1.05, 1.15)))
        left = track([(0, [0.18, 1.12, 0.47]), (4.4, [0.18, 1.12, 0.47]), (5.4, [0.12, 1.10, 0.52]), (6.6, [0.21, 1.11, 0.48])], t, seconds)
        worst = max(worst, body.reach(q[i], hip, LEFT, UPPER, left, [1, 0.25, -0.3], flex[LEFT, UPPER], ([-0.35, -0.35, 0.85], [-0.2, -1, -0.1]), (0.7, 0.7)))
        hips[i] = hip
    return q, hips, seconds, worst


def panel(body, stand, flex, frames, seconds=6.0):
    """De pie ante la chapa, lijando en círculos; de vez en cuando pasa la mano para notar el golpe."""
    q, hips = calm(*stand, 0.6)
    worst = 0
    for i in range(frames):
        t = i / frames * seconds
        hip = hips[i] + [0, -0.07, -0.05]
        a = 2 * math.pi * t / seconds * 6
        sway = 0.02 * math.sin(a)
        body.bend(q[i], PELVIS, axis(X, 0.10))
        for s in (LEFT, RIGHT):
            out = 1 if s == LEFT else -1
            body.reach(q[i], hip, s, THIGH, [0.15 * out, 0.10, 0.04 + 0.08 * out], [0.1 * out, 0, 1], flex[s, THIGH])
            q[i][s + FOOT] = stand[0][0][s + FOOT]
        body.bend(q[i], SPINE, axis(X, 0.22))
        body.bend(q[i], SPINE2, mul(axis(X, 0.16), axis(Y, sway)))
        drift = track([(0, [-0.10, 0.96]), (2.0, [0.0, 1.0]), (4.0, [-0.05, 0.92])], t, seconds)
        block = np.array([drift[0] + 0.055 * math.cos(a), drift[1] + 0.045 * math.sin(a), 0.36])
        look(body, q[i], hip, [drift[0], drift[1], 0.40])
        worst = max(worst, body.reach(q[i], hip, RIGHT, UPPER, block - [0, 0.05, 0.035], [-1, -0.45, -0.2], flex[RIGHT, UPPER], ([0.25, 0.85, 0.25], [0.05, -0.15, 1]), (0.25, 0.3)))
        worst = max(worst, body.reach(q[i], hip, LEFT, UPPER, [0.25, 1.02, 0.33], [1, -0.4, -0.2], flex[LEFT, UPPER], ([-0.15, 0.95, 0.2], [0, -0.15, 1]), (0.15, 0.2)))
        hips[i] = hip
    return q, hips, seconds, worst


def under(body, stand, flex, frames, seconds=7.0):
    """Tumbado en la camilla, con las manos en los bajos. La cabeza queda hacia -z y los pies hacia +z."""
    q, hips = calm(*stand, 0.35)
    foot = stand[0][0].copy()
    lie = axis(X, -math.pi / 2)
    worst = 0
    for i in range(frames):
        t = i / frames * seconds
        q[i] = mul(lie, q[i])
        hip = np.array([0, 0.245, 0.0])
        for s, (fx, fz) in ((LEFT, (0.17, 0.52)), (RIGHT, (-0.15, 0.70))):
            out = 1 if s == LEFT else -1
            body.reach(q[i], hip, s, THIGH, [fx, 0.10, fz], [0.15 * out, 1, 0.1], flex[s, THIGH])
            q[i][s + FOOT] = mul(axis(Y, 0.25 * out), foot[s + FOOT])
        body.bend(q[i], NECK, axis(X, 0.22))
        pull = track([(0, [0]), (0.6, [1]), (1.0, [0]), (1.6, [1]), (2.0, [0]), (2.6, [1]), (3.2, [0]), (5.5, [0.2])], t, seconds)[0]
        a = math.radians(28 - 56 * pull)
        nut = np.array([0.06, 0.56, -0.40])
        arm = np.array([math.cos(a), 0, -math.sin(a)])
        ahead = np.array([-math.sin(a), 0, -math.cos(a)])
        worst = max(worst, body.reach(q[i], hip, RIGHT, UPPER, nut - arm * 0.2 - ahead * 0.085 - [0, 0.095, 0], [-1, -0.2, 0.5], flex[RIGHT, UPPER], (ahead, [0, 1, 0]), (1.05, 1.15)))
        worst = max(worst, body.reach(q[i], hip, LEFT, UPPER, [0.15, 0.45, -0.33], [1, -0.2, 0.5], flex[LEFT, UPPER], ([-0.3, 0.6, -0.7], [-0.2, 0.9, 0.3]), (0.6, 0.6)))
        hips[i] = hip
    return q, hips, seconds, worst


def jobs(rest, parents, crouch, stand, frames):
    """Las cuatro faenas, cada una como (giros, caderas, segundos)."""
    body = Body(rest, parents)
    flex = signs(body, *crouch)
    out = []
    for make, base in ((wheel, crouch), (bonnet, stand), (panel, stand), (under, stand)):
        q, hips, seconds, worst = make(body, (base[0].copy(), base[1].copy()), flex, frames)
        print(f'{make.__name__}: la mano se queda como mucho a {worst * 100:.1f} cm')
        out.append((q / np.linalg.norm(q, axis=-1, keepdims=True), hips, seconds))
    return out
