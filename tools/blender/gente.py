#!/usr/bin/env python3
"""Prepara el público, los oficios y los mecánicos a partir de la biblioteca Rocketbox de Microsoft (MIT).

Uso: python gente.py CARPETA_ROCKETBOX [gestos | persona…]  → public/gente/{gestos,<persona>}.bin, <persona>[_n].webp y gente.json
Sin nombres lo prepara todo, en varios procesos (HILOS=4). Con CONJUNTO=taller, los mecánicos de public/taller.
Necesita además `pip install meshoptimizer scipy`. La cara y la superficie finas, solo para calidad alta, van a <conjunto>/hd.

Cada persona es una sola lista de vértices con tres niveles de detalle (listas de triángulos sobre los mismos vértices, así
que ni las costuras ni la boca se rompen), 26 huesos y tres expresiones: sonrisa, grito y parpadeo. Los gestos se guardan una
vez por esqueleto, como giros, y el juego los aplica a cada cuerpo. https://github.com/microsoft/Microsoft-Rocketbox
"""
import ctypes, json, math, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

SRC = Path(sys.argv[1]).resolve() / 'Assets'
SET = os.environ.get('CONJUNTO', 'gente')
OUT = Path(__file__).resolve().parents[2] / 'public' / SET
WORK = Path(os.environ.get('TRABAJO', '/tmp')) / f'gente-{SET}'
for folder in (OUT / 'hd', WORK):
    folder.mkdir(parents=True, exist_ok=True)
# El orden es el del juego: las primeras son las que se cargan en calidad baja.
PEOPLE = {
    'comisario': 'Professions/Construction_Male_07',
    'ella_a': 'Adults/Female_Adult_01', 'el_a': 'Adults/Male_Adult_01', 'ella_b': 'Adults/Female_Adult_08', 'el_b': 'Adults/Male_Adult_06',
    'peque': 'Children/Male_Child_01', 'el_c': 'Adults/Male_Adult_09', 'ella_c': 'Adults/Female_Adult_13', 'el_d': 'Adults/Male_Adult_16',
    'ella_d': 'Adults/Female_Adult_17', 'el_e': 'Adults/Male_Adult_14', 'ella_e': 'Adults/Female_Adult_04', 'el_f': 'Adults/Male_Adult_12',
    'el_g': 'Adults/Male_Adult_05', 'foto': 'Adults/Male_Adult_07', 'prensa': 'Adults/Female_Adult_09',
    'jefe': 'Adults/Male_Adult_08', 'jefa': 'Adults/Female_Adult_07',
    'ella_f': 'Adults/Female_Adult_05', 'el_h': 'Adults/Male_Adult_04', 'nina': 'Children/Female_Child_01', 'el_i': 'Adults/Male_Adult_11',
    'ella_g': 'Adults/Female_Adult_14', 'el_j': 'Adults/Male_Adult_03', 'comisaria': 'Professions/Construction_Female_01', 'sanitario': 'Professions/Medical_Male_02',
}
# Gesto, segundos aproximados del bucle y tramo de la grabación donde buscarlo (fotogramas de él y de ella) y, si acaso, cuánto se frena.
CLIPS = [
    ('cheer_03', 3.2, None), ('claphands_01', 2.4, None), ('wave_01', 2.8, None), ('idle_look_around_01', 4.4, None), ('cheer_05', 4.0, None),
    ('cheer_01', 5.0, ((92, 650), (45, 360))), ('claphands_02', 2.4, ((45, 380), (60, 560))), ('idle_neutral_03', 6.0, None),
    ('gestic_talk_neutral_02', 6.0, ((60, 1280), (60, 780))), ('drink_idle', 5.0, None), ('cell_phone_textmessage', 5.0, ((135, 900), (90, 540))),
    ('take_picture', 1.8, ((62, 128), (62, 165))), ('sit_chair_idle_neutral_01', 5.0, None), ('idle_look_around_02', 3.6, None),
    ('take_picture', 1.0, ((156, 196), (180, 210)), 4),  # la cámara lista a la altura del pecho
]
SEXES = 'mf'
if SET == 'taller':
    PEOPLE = {'mecanico_a': 'Professions/Construction_Male_02', 'mecanico_b': 'Professions/Construction_Male_05', 'jefe': 'Adults/Male_Adult_14'}
    # El mono azul de obra, en los colores del equipo; sin casco: el juego les pone la gorra.
    OVERALLS = {'mecanico_a': (0.060, 0.064, 0.072), 'mecanico_b': (0.34, 0.022, 0.016)}
    # Detrás de estos van las faenas de faenas.py: rueda, motor, chapa y bajos.
    CLIPS = [('crouch_gestic', 4.0, None), ('gestic_talk_neutral_01', 4.0, None), ('idle_look_around_01', 4.4, None), ('documents_idle', 8.0, None)]
    SEXES = 'm'
FRAMES = 96 if SET == 'taller' else 48
NEAR, FAR = 3000, 620
SIDES = ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger0', 'Finger2', 'Finger21', 'Thigh', 'Calf', 'Foot']
BONES = ['Bip01 ' + b for b in ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head']] + [f'Bip01 {s} {b}' for s in 'LR' for b in SIDES]
INDEX = {b: i for i, b in enumerate(BONES)}
LEGS = {INDEX[f'Bip01 {s} {b}'] for s in 'LR' for b in ('Thigh', 'Calf')} | {0}
FEET = {INDEX[f'Bip01 {s} Foot'] for s in 'LR'}
# Lámina de 1024×640: cuerpo, cabeza y, debajo, el pelo o el casco.
ATLAS = (1024, 640)
CELLS = {'body': (0, 0, 640, 640), 'head': (640, 0, 384, 384), 'extra': (640, 384, 384, 256)}
# Chaqueta del color de la piel: ahí solo se buscan las manos y el cuello.
LONG_SLEEVES = {'Female_Adult_05'}
SMILE = {'AK_44_MouthSmileLeft': .75, 'AK_45_MouthSmileRight': .75, 'AU_06_CheekRaiser': .7, 'AU_25_LipsPart': .35, 'AK_03_BrowInnerUp': .2}
SHOUT = {'AK_25_JawOpen': 1.15, 'AK_44_MouthSmileLeft': .45, 'AK_45_MouthSmileRight': .45, 'AU_02_OuterBrowRaiser': .7, 'AU_06_CheekRaiser': .5, 'AK_48_MouthUpperUpLeft': .3, 'AK_49_MouthUpperUpRight': .3}
BLINK = {'AK_09_EyeBlinkLeft': 1, 'AK_10_EyeBlinkRight': 1}


def merge(name):
    """Hueso reducido que mueve lo que antes movía `name`."""
    if name in INDEX:
        return INDEX[name]
    if not name.startswith('Bip01 '):
        return 0
    side = f' {name[6]} '
    if 'Finger0' in name:
        return INDEX[f'Bip01{side}Finger0']
    if 'Finger' in name:
        return INDEX[f'Bip01{side}Finger2' + ('1' if len(name.split('Finger')[1]) > 1 else '')]
    if 'Toe' in name:
        return INDEX[f'Bip01{side}Foot']
    return INDEX['Bip01 Head']


class Blob:
    """Trozos comprimidos con meshopt; `lista` dice al juego cómo leerlos: dónde, cuánto, elementos y bytes de cada uno."""

    def __init__(self):
        self.data, self.lista = bytearray(), {}

    def put(self, name, a, triangles=False):
        import meshoptimizer as mo
        mo.encode_vertex_version(0)  # el que entiende cualquier versión del lector de three
        a = np.ascontiguousarray(a)
        if triangles:
            packed, count, size = mo.encode_index_buffer(a.astype(np.uint32), len(a), int(a.max()) + 1), len(a), 2
        else:
            size = a.dtype.itemsize * a.shape[1]
            packed, count = mo.encode_vertex_buffer(a, len(a), size), len(a)
        self.lista[name] = [len(self.data), len(packed), count, size]
        self.data += bytes(packed)


def load(path):
    import bpy
    before = set(bpy.data.objects)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(path))
    return list(bpy.data.objects)


def game(m):
    """Matriz de Blender (z arriba) a la del juego (y arriba), sin escala."""
    from mathutils import Matrix
    r = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1))) @ m
    return r.to_quaternion().normalized(), r.to_translation()


def clip(name, seconds, span):
    import bpy
    arm = next(o for o in load(SRC / f'Animations/all_animations_max_motextr_static/{name}.max.fbx') if o.type == 'ARMATURE')
    sc = bpy.context.scene
    a, b = (int(v) for v in arm.animation_data.action.frame_range)
    if span:
        a, b = a + span[0], min(b, a + span[1])
    pose = []
    for f in range(a, b + 1):
        sc.frame_set(f)
        pose.append([(*q, *t) for q, t in (game(arm.matrix_world @ arm.pose.bones[bone].matrix) for bone in BONES)])
    pose = np.array(pose)
    # El tramo que mejor cierra sobre sí mismo, en postura y en velocidad.
    want = min(len(pose) - 2, round(seconds * 30))
    best = (1e9, 0, want)
    for n in range(max(20, int(want * 0.8)), min(len(pose) - 2, int(want * 1.25)) + 1, 2):
        for s in range(0, len(pose) - n - 1, 3):
            d = sum((1 - np.abs((pose[s + k, :, :4] * pose[s + n + k, :, :4]).sum(-1))).sum() + 4 * np.abs(pose[s + k, 0, 4:] - pose[s + n + k, 0, 4:]).sum() for k in (0, 1))
            if d < best[0]:
                best = (d, s, n)
    _, s, n = best
    out, hips = np.zeros((FRAMES, len(BONES), 4)), np.zeros((FRAMES, 3))
    for i in range(FRAMES):
        f = i / FRAMES * n
        k = f - int(f)
        p, q = pose[s + int(f)], pose[min(s + int(f) + 1, s + n)]
        r = p[:, :4] * (1 - k) + q[:, :4] * np.sign((p[:, :4] * q[:, :4]).sum(-1, keepdims=True)) * k
        # Los últimos fotogramas se funden con el arranque para que el bucle no dé un salto.
        blend = max(0, (i - FRAMES * 0.75) / (FRAMES * 0.25))
        blend = blend * blend * (3 - 2 * blend)
        back = s - round((1 - i / FRAMES) * n)
        ahead = pose[back] if back >= 0 else pose[s]
        r = r * (1 - blend) + ahead[:, :4] * np.sign((r * ahead[:, :4]).sum(-1, keepdims=True)) * blend
        out[i] = r / np.linalg.norm(r, axis=-1, keepdims=True)
        hips[i] = (p[0, 4:] * (1 - k) + q[0, 4:] * k) * (1 - blend) + ahead[0, 4:] * blend
    hips[:, [0, 2]] -= hips[:, [0, 2]].mean(0)
    print(f'{name}: bucle de {n / 30:.1f} s, salto {best[0]:.3f}, cadera a {hips[:, 1].mean():.2f} m', flush=True)
    return out, hips, n / 30


def gestures():
    blob, index = Blob(), {}
    for x, sex in enumerate(SEXES):
        index[sex] = []
        made = [(*clip(f'{sex}_{name}', seconds, span and span[x]), slow) for name, seconds, span, *slow in CLIPS]
        if SET == 'taller':
            import faenas
            known = json.loads((OUT / 'gente.json').read_text())
            crouch, stand = made[0][:2], made[2][:2]
            made += [(*job, []) for job in faenas.jobs(known['personas']['mecanico_a']['reposo'], known['padres'], crouch, stand, FRAMES)]
        for i, (q, hips, length, slow) in enumerate(made):
            # Fotogramas seguidos de cada hueso: comprime mejor que huesos seguidos de cada fotograma.
            blob.put(f'{sex}{i}', (q.transpose(1, 0, 2) * 32767).round().astype('<i2').reshape(-1, 4))
            blob.put(f'{sex}{i}c', hips.astype('<f4'))
            index[sex].append(round(length * (slow[0] if slow else 1), 2))
    (OUT / 'gestos.bin').write_bytes(blob.data)
    (WORK / 'gestos.json').write_text(json.dumps({'segundos': index, 'trozos': blob.lista}))
    print('gestos', len(blob.data) // 1024, 'KB')


def texture(folder, part, kind):
    f = next(iter(sorted((folder / 'Textures').glob(f'*_{part}_{kind}*.tga'))), None)
    return f and Image.open(f)


def bleed(a):
    """Color de los mechones hacia el hueco transparente: sin esto el borde del pelo sale negro."""
    from scipy import ndimage as nd
    solid = a[..., 3] > 0.5
    if solid.all() or not solid.any():
        return a
    # Media de los mechones de alrededor; donde no hay ninguno cerca, el más próximo.
    i = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    w = a[..., 3] ** 2
    total = nd.gaussian_filter(w, 14)
    mean = np.stack([nd.gaussian_filter(a[..., k] * w, 14) for k in range(3)], -1) / np.maximum(total, 1e-6)[..., None]
    far = a[..., :3][tuple(i)]
    around = np.where((total > 0.004)[..., None], mean, far)
    k = np.clip((a[..., 3:] - 0.35) / 0.5, 0, 1)
    a[..., :3] = around * (1 - k) + a[..., :3] * k
    return a


def overalls(rgb, tint):
    """Cambia el azul del mono por otro color, conservando pliegues y costuras."""
    lin = rgb ** 2.2
    blue = np.clip((rgb[..., 2] - rgb[..., 0] * 1.25 - 0.04) / 0.1, 0, 1)[..., None]
    light = lin @ (0.2, 0.5, 0.3)
    light = light / np.median(light[blue[..., 0] > 0.9])
    return ((lin * (1 - blue) + np.array(tint) * light[..., None] ** 0.9 * blue).clip(0, 1)) ** (1 / 2.2)


def plates(folder, third, uv, faces, bones, eyes, tone_at, scale, tint=None):
    """Lámina de color y lámina de superficie: relieve en rojo y verde, aspereza en azul y piel en la opacidad."""
    W, H = ATLAS[0] * scale, ATLAS[1] * scale
    colour, surface = np.zeros((H, W, 4), np.float32), np.zeros((H, W, 4), np.float32)
    colour[..., 3] = 1
    surface[..., :3] = (0.5, 0.5, 0.85)
    for part, (x, y, w, h) in CELLS.items():
        x, y, w, h = (v * scale for v in (x, y, w, h))
        source = third if part == 'extra' else part
        im = source and texture(folder, source, 'color')
        if not im:
            continue
        a = np.asarray(im.convert('RGBA'), np.float32) / 255
        if source == 'opacity':
            a = bleed(a.copy())
        else:
            a = a * (1, 1, 1, 0) + (0, 0, 0, 1)
        if tint and source == 'body':
            a[..., :3] = overalls(a[..., :3], tint)
        small = lambda q, m: np.asarray(Image.fromarray((q.clip(0, 1) * 255).round().astype(np.uint8), m).resize((w, h), Image.LANCZOS), np.float32) / 255
        rgb, alpha = small(a[..., :3], 'RGB'), small(a[..., 3], 'L')
        n, s = texture(folder, source, 'normal'), texture(folder, source, 'specular')
        if n:
            n = np.asarray(n.convert('RGB').resize((w, h), Image.LANCZOS), np.float32) / 255
            surface[y:y + h, x:x + w, :2] = n[..., :2]
            v = n * 2 - 1
            # Un poco de sombra en los pliegues, que de lejos el relieve ya no la da.
            fold = np.gradient(v[..., 0], axis=1) + np.gradient(-v[..., 1], axis=0)
            rgb = rgb * (1 + np.clip(-fold * 0.9 * scale, -0.22, 0.12))[..., None]
        gloss = np.asarray(s.convert('L').resize((w, h), Image.LANCZOS), np.float32) / 255 if s else np.full((h, w), 0.12, np.float32)
        base = {'body': 0.92, 'head': 0.66, 'helmet': 0.5, 'opacity': 0.62}[source]
        surface[y:y + h, x:x + w, 2] = np.clip(base - gloss * 0.45, 0.28, 0.95)
        colour[y:y + h, x:x + w, :3], colour[y:y + h, x:x + w, 3] = rgb, alpha
    # Piel: del color de la mejilla y solo donde puede haberla (cara, cuello, escote, brazos y piernas).
    allowed = Image.new('L', (W, H))
    d = ImageDraw.Draw(allowed)
    covered = ('Thigh', 'Clavicle', 'UpperArm', 'Forearm') if folder.name in LONG_SLEEVES else ('Thigh',)
    where = {4, 5, 3} | {INDEX[f'Bip01 {s} {b}'] for s in 'LR' for b in SIDES if b not in covered}
    for f in faces:
        if all(bones[v] in where for v in f):
            d.polygon([(uv[v][0] * W, uv[v][1] * H) for v in f], fill=255, outline=255)
    px = [colour[min(H - 1, int(v * H)), min(W - 1, int(u * W)), :3] for u, v in tone_at]
    ref = np.median(np.array(px) ** 2.2, 0)
    lin = colour[..., :3] ** 2.2 + 1e-4
    chroma = lin / lin.sum(-1, keepdims=True)
    away = np.abs(chroma - ref / ref.sum()).sum(-1)
    level = lin.sum(-1) / ref.sum()
    step = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
    # En el cuerpo se afina más: hay telas rosas y marrones que se parecen.
    away[:, :CELLS['body'][2] * scale] *= 1.45
    skin = (1 - step(0.14, 0.26, away)) * step(0.12, 0.3, level) * (1 - step(1.7, 2.4, level)) * (np.asarray(allowed) > 0)
    skin[CELLS['extra'][1] * scale:, CELLS['extra'][0] * scale:] = 0
    # El globo del ojo, húmedo: es lo que da vida a la mirada.
    wet = Image.new('L', (W, H))
    d = ImageDraw.Draw(wet)
    for f in faces:
        if all(eyes[v] for v in f):
            d.polygon([(uv[v][0] * W, uv[v][1] * H) for v in f], fill=255, outline=255)
    surface[..., 2] = np.where(np.asarray(wet) > 0, 0.12, surface[..., 2])
    # Nunca transparente del todo: algún navegador borraría el relieve de debajo.
    surface[..., 3] = 0.35 + 0.65 * skin
    return colour, surface, ref


def save(a, path, quality, alpha):
    im = Image.fromarray((a.clip(0, 1) * 255).round().astype(np.uint8), 'RGBA')
    im.save(path, quality=quality, alpha_quality=alpha, method=6, exact=True)
    return path.stat().st_size // 1024


def body(name):
    import bpy
    import meshoptimizer as mo
    from meshoptimizer._loader import lib
    from mathutils import Matrix, Vector
    from mathutils.bvhtree import BVHTree
    folder = SRC / 'Avatars' / PEOPLE[name]
    new = load(folder / 'Export' / f'{folder.name}_facial.fbx')
    arm = next(o for o in new if o.type == 'ARMATURE')
    o = next(o for o in new if o.type == 'MESH')
    # El esqueleto infantil usa otro prefijo; al renombrar el hueso, su grupo de pesos lo sigue.
    prefix = arm.data.bones[0].name[:5]
    for thing in [*arm.data.bones, *o.vertex_groups]:
        if thing.name.startswith(prefix):
            thing.name = 'Bip01' + thing.name[5:]
    rest, parents = [], []
    for b in BONES:
        q, t = game(arm.matrix_world @ arm.data.bones[b].matrix_local)
        rest.append([*(round(v, 5) for v in q), *(round(v, 4) for v in t)])
        p = arm.data.bones[b].parent
        while p and p.name not in INDEX:
            p = p.parent
        parents.append(INDEX[p.name] if p else -1)
    eyes = [[round(v, 4) for v in game(arm.matrix_world @ arm.data.bones[f'Bip01 {s}Eye'].matrix_local)[1]] for s in 'LR']

    me = o.data
    me.calc_loop_triangles()
    turn = np.array(Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1))) @ o.matrix_world)
    spin = turn[:3, :3] / np.linalg.norm(turn[:3, 0])
    count = len(me.vertices)
    co = np.empty(count * 3)
    me.vertices.foreach_get('co', co)
    keys = me.shape_keys.key_blocks

    def face(mix):
        total, one = np.zeros((count, 3)), np.empty(count * 3)
        for k, w in mix.items():
            keys[k].data.foreach_get('co', one)
            total += (one - co).reshape(-1, 3) * w
        return total @ turn[:3, :3].T
    faces = [face(m) for m in (SMILE, SHOUT, BLINK)]
    points = co.reshape(-1, 3) @ turn[:3, :3].T + turn[:3, 3]
    print(name, 'alto', points[:, 1].max().round(2), 'expresiones mm', [round(float(np.abs(f).max()) * 1000, 1) for f in faces], [m.name for m in me.materials], flush=True)

    # Sombra propia: cuánto cielo ve cada punto. La boca y las axilas quedan oscuras sin tener que calcularlo en el juego.
    # Los mechones no tapan, y su luz es la del cráneo que cubren: si no, salen parches negros en el pelo.
    kinds = [m.name.split('.')[0].split('_')[-1] for m in me.materials]
    tint = OVERALLS.get(name) if SET == 'taller' else None
    bald = kinds.index('helmet') if tint else -1
    tris = [t.vertices[:] for t in me.loop_triangles if kinds[t.material_index] != 'opacity' and t.material_index != bald]
    locks = {v for t in me.loop_triangles if kinds[t.material_index] == 'opacity' for v in t.vertices}
    skull = np.array(game(arm.matrix_world @ arm.data.bones['Bip01 Head'].matrix_local)[1]) + (0, 0.06, 0.02)
    tree = BVHTree.FromPolygons([Vector(p) for p in points], tris)
    rays = [Vector((math.cos(i * 2.4) * math.sqrt(1 - z * z), z, math.sin(i * 2.4) * math.sqrt(1 - z * z))) for i in range(64) for z in [1 - (i + 0.5) / 32]]
    shade = np.empty(count)
    for i, v in enumerate(me.vertices):
        n = Vector(points[i] - skull if i in locks else spin @ np.array(v.normal)).normalized()
        p = Vector(points[i]) + n * (0.02 if i in locks else 0.004)
        hit = seen = 0.0
        for r in rays:
            c = r.dot(n)
            if c > 0.08:
                k = c * (1 + 0.6 * r.y)  # El cielo cuenta más que el suelo.
                seen += k
                hit += k * bool(tree.ray_cast(p, r, 0.45)[0])
        shade[i] = 1 - 0.82 * hit / max(seen, 1e-6)

    names = [merge(g.name) for g in o.vertex_groups]
    ball = {g.index for g in o.vertex_groups if g.name.endswith(('LEye', 'REye'))}
    cheek = {g.index for g in o.vertex_groups if g.name.endswith('Cheek')}
    skin, cheeks, wet = [], set(), set()
    for v in me.vertices:
        w = {}
        for g in v.groups:
            w[names[g.group]] = w.get(names[g.group], 0) + g.weight
            if g.group in cheek and g.weight > 0.4:
                cheeks.add(v.index)
            if g.group in ball and g.weight > 0.6:
                wet.add(v.index)
        top = sorted(w.items(), key=lambda x: -x[1])[:4] or [(0, 1.0)]
        s = sum(x for _, x in top) or 1
        top = [(b, round(x / s * 255)) for b, x in top] + [(0, 0)] * (4 - len(top))
        top[0] = (top[0][0], top[0][1] + 255 - sum(x for _, x in top))
        skin.append(top)

    third = next((k for k in kinds if k not in ('body', 'head') and not (tint and k == 'helmet')), None)
    uvs = me.uv_layers.active.data
    index, rows, order = {}, [], []
    for t in me.loop_triangles:
        if t.material_index == bald:
            continue
        kind = kinds[t.material_index]
        x, y, w, h = CELLS[kind if kind in CELLS else 'extra']
        for l in t.loops:
            vi = me.loops[l].vertex_index
            u, v = (c % 1 if not 0 <= c <= 1 else c for c in uvs[l].uv)
            u, v = min(max(u, 0.002), 0.998), min(max(v, 0.002), 0.998)
            u, v = (x + u * w) / ATLAS[0], (y + (1 - v) * h) / ATLAS[1]
            n = spin @ np.array(me.corner_normals[l].vector)
            if vi in locks and kind == 'opacity':
                n = points[vi] - skull
                n = n / np.linalg.norm(n)
            key = (vi, round(u * 4096), round(v * 4096), *(round(c * 5) for c in n))
            if key not in index:
                index[key] = len(rows)
                rows.append((vi, u, v, *n))
            order.append(index[key])
    rows, order = np.array(rows), np.array(order, np.uint32)
    vi = rows[:, 0].astype(int)
    bone = np.array([skin[i][0][0] for i in vi])

    # Prenda de cada punto, por trozos de la lámina: 1 parte de arriba, 2 pantalón o falda, 3 calzado, 0 cabeza.
    root = np.arange(len(rows))
    def find(a):
        while root[a] != a:
            root[a] = root[root[a]]
            a = root[a]
        return a
    for a, b, c in order.reshape(-1, 3):
        for k in (b, c):
            root[find(k)] = find(a)
    piece = np.array([find(i) for i in range(len(rows))])
    zone = np.zeros(len(rows), np.uint16)
    for p in np.unique(piece):
        s = piece == p
        if rows[s, 1].mean() * ATLAS[0] > 640:
            continue
        leg, foot = np.isin(bone[s], list(LEGS)).mean(), np.isin(bone[s], list(FEET)).mean()
        zone[s] = 3 if foot > 0.6 else 2 if leg + foot > 0.6 else 1

    # El paquete de Python no declara los tipos de esta función y sin ellos se cae.
    F, U, N = ctypes.POINTER(ctypes.c_float), ctypes.POINTER(ctypes.c_uint), ctypes.c_size_t
    lib.meshopt_simplifyWithAttributes.argtypes = [U, U, N, F, N, N, F, N, F, N, ctypes.POINTER(ctypes.c_ubyte), N, ctypes.c_float, ctypes.c_uint, F]
    lib.meshopt_simplifyWithAttributes.restype = N
    # Niveles de detalle sobre los mismos vértices, teniendo en cuenta relieve y costuras.
    pos = points[vi].astype(np.float32)
    levels = [order]
    extras = np.concatenate([rows[:, 3:6] * 0.5, rows[:, 1:3] * 2, shade[vi][:, None] * 0.3], 1).astype(np.float32)
    for target in (NEAR, FAR):
        dst = np.zeros(len(order), np.uint32)
        err = np.zeros(1, np.float32)
        got = mo.simplify_with_attributes(dst, order, pos, extras, np.ones(6, np.float32), target_index_count=target * 3, target_error=0.3, result_error=err)
        levels.append(dst[:got].copy())
        print(name, target, 'quedan', got // 3, 'error', err[0].round(3), flush=True)
    for k, l in enumerate(levels):
        dst = np.zeros_like(l)
        mo.optimize_vertex_cache(dst, l, len(l), len(pos))
        levels[k] = dst
    # Los vértices en el orden en que se usan, primero los de lejos: comprime mejor y aprovecha la memoria.
    first = np.concatenate(levels[::-1])
    _, at = np.unique(first, return_index=True)
    seq = first[np.sort(at)]
    back = np.zeros(len(pos), np.uint32)
    back[seq] = np.arange(len(seq))
    vi, rows, pos, zone, bone = vi[seq], rows[seq], pos[seq], zone[seq], bone[seq]
    levels = [back[l] for l in levels]

    # Dentro de la boca no entra cielo, pero sí luz: que se vean los dientes al gritar.
    shade = np.where([s[0][0] == INDEX['Bip01 Head'] for s in skin], np.maximum(shade, 0.42), shade)
    tone_at = [(rows[i, 1], rows[i, 2]) for i in range(len(rows)) if vi[i] in cheeks]
    colour, surface, ref = plates(folder, third, rows[:, 1:3], levels[0].reshape(-1, 3), bone, [i in wet for i in vi], tone_at, 2, tint)
    # Piel por vértice, sumada a la prenda, para la calidad baja, que no carga la lámina de superficie.
    H, W = surface.shape[:2]
    bare = [surface[min(H - 1, int(v * H)), min(W - 1, int(u * W)), 3] > 0.7 for u, v in rows[:, 1:3]]
    zone = zone + 4 * np.array(bare, np.uint16)
    blob = Blob()
    lo, hi = pos.min(0), pos.max(0)
    blob.put('pos', np.concatenate([((pos - lo) / (hi - lo) * 65535).round(), zone[:, None]], 1).astype('<u2'))
    norm = rows[:, 3:6] / np.linalg.norm(rows[:, 3:6], axis=1, keepdims=True)
    blob.put('normal', np.concatenate([norm * 127, shade[vi].clip(0, 1)[:, None] * 127], 1).round().astype('i1'))
    blob.put('uv', (rows[:, 1:3] * 65535).round().astype('<u2'))
    blob.put('hueso', np.array([[b for b, _ in skin[i]] for i in vi], 'u1'))
    blob.put('peso', np.array([[k for _, k in skin[i]] for i in vi], 'u1'))
    reach = max(float(np.abs(f).max()) for f in faces)
    q = [(f[vi] / reach * 127).round().astype('i1') for f in faces]
    blob.put('sonrisa', np.concatenate([q[0], q[2][:, 1:2]], 1))
    blob.put('grito', np.concatenate([q[1], q[2][:, 2:3]], 1))
    for k, l in enumerate(levels):
        blob.put(f'n{k}', l, triangles=True)
    (OUT / f'{name}.bin').write_bytes(blob.data)

    half = lambda a, k: a.reshape(a.shape[0] // k, k, a.shape[1] // k, k, 4).mean((1, 3))
    x, y, w, h = (v * 2 for v in CELLS['head'])
    kb = [save(half(colour, 2), OUT / f'{name}.webp', 84, 80), save(half(surface, 4), OUT / f'{name}_n.webp', 82, 60),
          save(colour[y:y + h, x:x + w], OUT / 'hd' / f'{name}_cara.webp', 84, 80), save(half(surface, 2), OUT / 'hd' / f'{name}_n.webp', 84, 60)]
    (WORK / f'{name}.json').write_text(json.dumps({
        'sexo': 'f' if 'Female' in folder.name else 'm', 'reposo': rest, 'padres': parents, 'ojos': eyes, 'min': lo.round(4).tolist(), 'max': hi.round(4).tolist(),
        'gesto': round(reach, 5), 'cima': round(float(hi[1]), 3), 'trozos': blob.lista}))
    print(name, 'vértices', len(pos), 'triángulos', [len(l) // 3 for l in levels], 'malla', len(blob.data) // 1024, 'KB; láminas', kb, 'KB; piel', (ref ** (1 / 2.2)).round(2), flush=True)


def index():
    # Lo que no se ha vuelto a preparar se conserva como estaba.
    before = json.loads((OUT / 'gente.json').read_text()) if (OUT / 'gente.json').exists() else {}
    fresh = lambda name: json.loads((WORK / f'{name}.json').read_text()) if (WORK / f'{name}.json').exists() else None
    g = fresh('gestos') or before['gestos']
    people = {n: fresh(n) or before['personas'][n] for n in PEOPLE}
    parents = [p.pop('padres') for p in people.values() if 'padres' in p][:1] or [before['padres']]
    parents = parents[0]
    (OUT / 'gente.json').write_text(json.dumps({'huesos': len(BONES), 'fotogramas': FRAMES, 'padres': parents, 'gestos': g, 'personas': people}, separators=(',', ':')))
    print('total', sum(f.stat().st_size for f in OUT.glob('*.*')) // 1024, 'KB;', 'hd', sum(f.stat().st_size for f in (OUT / 'hd').glob('*')) // 1024, 'KB')


jobs = sys.argv[2:] or ['gestos', *PEOPLE]
if len(jobs) == 1:
    gestures() if jobs[0] == 'gestos' else index() if jobs[0] == 'indice' else body(jobs[0])
else:
    def run(job):
        r = subprocess.run([sys.executable, __file__, sys.argv[1], job], capture_output=True, text=True)
        lines = [l for l in r.stdout.splitlines() if not l.startswith(('FBX', 'WARN', 'Info'))]
        print('\n'.join(lines if not r.returncode else [*lines, r.stderr[-1500:]]), flush=True)
        return r.returncode
    with ThreadPoolExecutor(int(os.environ.get('HILOS', 4))) as pool:
        failed = [j for j, code in zip(jobs, pool.map(run, jobs)) if code]
    if failed:
        sys.exit(f'han fallado: {failed}')
    index()
