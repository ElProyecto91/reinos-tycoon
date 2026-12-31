#!/usr/bin/env python3
"""Prepara el público y los comisarios a partir de la biblioteca Rocketbox de Microsoft (MIT).

Uso: python gente.py CARPETA_ROCKETBOX [persona…] → public/gente/<persona>.webp, gente.bin y gente.json
Con CONJUNTO=taller prepara los mecánicos de las ligas en public/taller.
Cada persona queda en dos mallas (cerca y lejos) con 26 huesos; los gestos se guardan una sola vez por esqueleto,
como giros, y el juego los aplica a cada cuerpo. Rocketbox: https://github.com/microsoft/Microsoft-Rocketbox
"""
import json, math, os, sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from PIL import Image

SRC = Path(sys.argv[1]).resolve() / 'Assets'
OUT = Path(__file__).resolve().parents[2] / 'public' / os.environ.get('CONJUNTO', 'gente')
OUT.mkdir(parents=True, exist_ok=True)
PEOPLE = {
    'comisario': 'Professions/Construction_Male_08',
    'ella_a': 'Adults/Female_Adult_01', 'ella_b': 'Adults/Female_Adult_08', 'ella_c': 'Adults/Female_Adult_13',
    'ella_d': 'Adults/Female_Adult_17', 'ella_e': 'Adults/Female_Adult_04',
    'el_a': 'Adults/Male_Adult_01', 'el_b': 'Adults/Male_Adult_06', 'el_c': 'Adults/Male_Adult_09', 'el_d': 'Adults/Male_Adult_16',
    'el_e': 'Adults/Male_Adult_14', 'el_f': 'Adults/Male_Adult_12', 'el_g': 'Adults/Male_Adult_05',
    'peque': 'Children/Male_Child_01',
}
# Gesto: archivo y segundos aproximados del bucle.
CLIPS = {
    'm': [('m_cheer_03', 3.2), ('m_claphands_01', 2.4), ('m_wave_01', 2.6), ('m_idle_look_around_01', 4.4), ('m_cheer_05', 4.0)],
    'f': [('f_cheer_03', 3.0), ('f_claphands_01', 2.4), ('f_wave_01', 3.2), ('f_idle_look_around_01', 4.4), ('f_cheer_05', 4.0)],
}
if OUT.name == 'taller':
    PEOPLE = {'mecanico_a': 'Professions/Construction_Male_02', 'mecanico_b': 'Professions/Construction_Male_05'}
    CLIPS = {'m': [('m_crouch_gestic', 4.0), ('m_gestic_talk_neutral_01', 4.0), ('m_idle_look_around_01', 4.4)]}
FRAMES = 40
NEAR, FAR = 3300, 700
SIDES = ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger0', 'Finger2', 'Finger21', 'Thigh', 'Calf', 'Foot']
BONES = ['Bip01 ' + b for b in ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head']] + [f'Bip01 {s} {b}' for s in 'LR' for b in SIDES]
INDEX = {b: i for i, b in enumerate(BONES)}
PARENT = {b: None for b in BONES}
# Atlas de 1024×640: cuerpo, cabeza y pelo (cada uno, su textura completa reducida).
ATLAS = (1024, 640)
CELLS = {'body': (0, 0, 640, 640), 'head': (640, 0, 384, 384), 'opacity': (640, 384, 384, 256)}
TO_GAME = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=str(path))
    return [o for o in bpy.data.objects if o not in before]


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
    return INDEX['Bip01 Head'] if name != 'Bip01' else 0


def game(m):
    """Matriz de Blender (z arriba) a la del juego (y arriba), sin escala."""
    r = TO_GAME @ m
    q = r.to_quaternion().normalized()
    return q, r.to_translation()


def clip(name, seconds):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    new = load(SRC / f'Animations/all_animations_max_motextr_static/{name}.max.fbx')
    arm = next(o for o in new if o.type == 'ARMATURE')
    sc = bpy.context.scene
    a, b = (int(v) for v in arm.animation_data.action.frame_range)
    pose = []
    for f in range(a, b + 1):
        sc.frame_set(f)
        row = []
        for bone in BONES:
            q, t = game(arm.matrix_world @ arm.pose.bones[bone].matrix)
            row.append((*q, *t))
        pose.append(row)
    pose = np.array(pose)
    # El tramo que mejor cierra sobre sí mismo.
    want = min(len(pose) - 1, round(seconds * 30))
    best = (1e9, 0, want)
    for n in range(max(20, int(want * 0.8)), min(len(pose) - 1, int(want * 1.25)) + 1, 2):
        for s in range(0, len(pose) - n, 3):
            d = (1 - np.abs((pose[s, :, :4] * pose[s + n, :, :4]).sum(-1))).sum() + 4 * np.abs(pose[s, 0, 4:] - pose[s + n, 0, 4:]).sum()
            if d < best[0]:
                best = (d, s, n)
    _, s, n = best
    out = np.zeros((FRAMES, len(BONES), 4))
    hips = np.zeros((FRAMES, 3))
    for i in range(FRAMES):
        f = i / FRAMES * n
        k = f - int(f)
        p, q = pose[s + int(f)], pose[min(s + int(f) + 1, s + n)]
        sign = np.sign((p[:, :4] * q[:, :4]).sum(-1, keepdims=True))
        r = p[:, :4] * (1 - k) + q[:, :4] * sign * k
        # Los últimos fotogramas se funden con el arranque para que el bucle no dé un salto.
        blend = max(0, (i - FRAMES * 0.8) / (FRAMES * 0.2))
        ahead = pose[max(0, s - round((1 - i / FRAMES) * n))] if s - round((1 - i / FRAMES) * n) >= 0 else pose[s]
        r = r * (1 - blend) + ahead[:, :4] * np.sign((r * ahead[:, :4]).sum(-1, keepdims=True)) * blend
        out[i] = r / np.linalg.norm(r, axis=-1, keepdims=True)
        hips[i] = (p[0, 4:] * (1 - k) + q[0, 4:] * k) * (1 - blend) + ahead[0, 4:] * blend
    rest = game(arm.matrix_world @ arm.data.bones['Bip01 Pelvis'].matrix_local)[1]
    print(name, 'bucle', n / 30, 's, salto', round(best[0], 3), 'cadera', hips.mean(0).round(2), 'reposo', [round(v, 2) for v in rest])
    hips[:, [0, 2]] -= hips[:, [0, 2]].mean(0)
    return out, hips, n / 30


def atlas(folder):
    """Junta las tres láminas y marca en el color los pliegues que guarda el mapa de relieve."""
    a = np.zeros((ATLAS[1], ATLAS[0], 4), np.uint8)
    for part, (x, y, w, h) in CELLS.items():
        f = next(iter(sorted((folder / 'Textures').glob(f'*_{part}_color.tga'))), None)
        if not f:
            continue
        im = np.asarray(Image.open(f).convert('RGBA').resize((w * 2, h * 2), Image.LANCZOS)).astype(np.float32) / 255
        if part != 'opacity':
            im[..., 3] = 1
            g = next(iter(sorted((folder / 'Textures').glob(f'*_{part}_normal.tga'))), None)
            if g:
                n = np.asarray(Image.open(g).convert('RGB').resize((w * 2, h * 2), Image.LANCZOS)).astype(np.float32) / 127.5 - 1
                fold = np.gradient(n[..., 0], axis=1) + np.gradient(-n[..., 1], axis=0)
                im[..., :3] *= (1 + np.clip(-fold * 2.2, -0.35, 0.2))[..., None]
        im = Image.fromarray((im.clip(0, 1) * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)
        a[y:y + h, x:x + w] = np.asarray(im)
    return a


def mesh_of(o, target):
    """Malla reducida: posición, normal, uv del atlas, huesos, pesos y sombra propia."""
    total = sum(len(p.vertices) - 2 for p in o.data.polygons)
    d = o.modifiers.new('d', 'DECIMATE')
    # La cara conserva el doble de detalle que la ropa.
    face = o.vertex_groups.new(name='_resto')
    head = {g.index for g in o.vertex_groups if merge(g.name) in (4, 5)} if target > 2000 else set()
    for v in o.data.vertices:
        w = sum(g.weight for g in v.groups if g.group in head)
        face.add([v.index], 1 - 0.55 * min(1, w), 'REPLACE')
    d.vertex_group, d.ratio = '_resto', min(1, target / total)
    for m in o.modifiers:
        if m.type == 'ARMATURE':
            m.show_viewport = m.show_render = False
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    me.calc_loop_triangles()
    world = o.matrix_world
    turn = (TO_GAME @ world).to_3x3()
    turn.normalize()
    tree = BVHTree.FromPolygons([world @ v.co for v in me.vertices], [t.vertices[:] for t in me.loop_triangles])
    rays = [Vector((math.cos(i * 2.4) * math.sqrt(1 - z * z), math.sin(i * 2.4) * math.sqrt(1 - z * z), z)) for i in range(40) for z in [1 - (i + 0.5) / 20]]
    shade = []
    for v in me.vertices:
        n = (world.to_3x3() @ v.normal).normalized()
        p = world @ v.co + n * 0.006
        hit = seen = 0.0
        for r in rays:
            c = r.dot(n)
            if c > 0.1:
                # El cielo cuenta más que el suelo.
                k = c * (1 + 0.6 * r.z)
                seen += k
                if tree.ray_cast(p, r, 0.45)[0]:
                    hit += k
        shade.append(1 - 0.8 * hit / max(seen, 1e-6))
    names = [g.name for g in o.vertex_groups]
    skin = []
    for v in me.vertices:
        w = {}
        for g in v.groups:
            if names[g.group] != '_resto':
                b = merge(names[g.group])
                w[b] = w.get(b, 0) + g.weight
        top = sorted(w.items(), key=lambda x: -x[1])[:4] or [(0, 1.0)]
        s = sum(x for _, x in top)
        top = [(b, round(x / s * 255)) for b, x in top] + [(0, 0)] * (4 - len(top))
        top[0] = (top[0][0], top[0][1] + 255 - sum(x for _, x in top))
        skin.append(top)
    parts = [next((k for k in CELLS if m.name.split('.')[0].endswith(k)), 'body') for m in me.materials]
    uv = me.uv_layers.active.data
    index, rows, tris = {}, [], []
    for t in me.loop_triangles:
        x, y, w, h = CELLS[parts[t.material_index]]
        for l in t.loops:
            vi = me.loops[l].vertex_index
            u, v = uv[l].uv
            u, v = min(max(u % 1 if not 0 <= u <= 1 else u, 0.002), 0.998), min(max(v % 1 if not 0 <= v <= 1 else v, 0.002), 0.998)
            u, v = (x + u * w) / ATLAS[0], 1 - (y + (1 - v) * h) / ATLAS[1]
            n = turn @ me.corner_normals[l].vector
            key = (vi, round(u * 2048), round(v * 2048), *(round(c * 6) for c in n))
            if key not in index:
                index[key] = len(rows)
                rows.append((*(TO_GAME @ world @ me.vertices[vi].co), *n.normalized(), u, v, shade[vi], *(b for b, _ in skin[vi]), *(k for _, k in skin[vi])))
            tris.append(index[key])
    o.modifiers.remove(d)
    o.vertex_groups.remove(face)
    return np.array(rows), np.array(tris, np.uint16)


blob = bytearray()


def put(a):
    while len(blob) % 4:
        blob.append(0)
    at = len(blob)
    blob.extend(a.tobytes())
    return at


meta = {'huesos': len(BONES), 'fotogramas': FRAMES, 'padres': [], 'gestos': {}, 'personas': {}}
only = sys.argv[2:]
for sex, clips in CLIPS.items():
    meta['gestos'][sex] = []
    for name, seconds in clips:
        q, hips, length = clip(name, seconds)
        meta['gestos'][sex].append({'giros': put((q * 32767).round().astype('<i2')), 'cadera': put(hips.astype('<f4')), 'segundos': round(length, 2)})
for name, folder in PEOPLE.items():
    if only and name not in only:
        continue
    folder = SRC / 'Avatars' / folder
    bpy.ops.wm.read_factory_settings(use_empty=True)
    new = load(folder / 'Export' / f'{folder.name}.fbx')
    arm = next(o for o in new if o.type == 'ARMATURE')
    body = next(o for o in new if o.type == 'MESH')
    # El esqueleto infantil usa otro prefijo; al renombrar el hueso, su grupo de pesos lo sigue.
    prefix = arm.data.bones[0].name[:5]
    for thing in [*arm.data.bones, *body.vertex_groups]:
        if thing.name.startswith(prefix):
            thing.name = 'Bip01' + thing.name[5:]
    rest = []
    for b in BONES:
        q, t = game(arm.matrix_world @ arm.data.bones[b].matrix_local)
        rest.append([*(round(v, 5) for v in q), *(round(v, 4) for v in t)])
        p = arm.data.bones[b].parent
        while p and p.name not in INDEX:
            p = p.parent
        PARENT[b] = INDEX[p.name] if p else -1
    meta['padres'] = [PARENT[b] for b in BONES]
    levels = []
    for target in (NEAR, FAR):
        v, t = mesh_of(body, target)
        lo, hi = v[:, :3].min(0), v[:, :3].max(0)
        levels.append({
            'vertices': len(v), 'indices': len(t), 'min': lo.round(4).tolist(), 'max': hi.round(4).tolist(),
            'pos': put(((v[:, :3] - lo) / (hi - lo) * 65535).round().astype('<u2')),
            'normal': put((v[:, 3:6] * 127).round().astype('i1')),
            'uv': put((v[:, 6:8] * 65535).round().astype('<u2')),
            'sombra': put((v[:, 8] * 255).clip(0, 255).round().astype('u1')),
            'hueso': put(v[:, 9:13].astype('u1')), 'peso': put(v[:, 13:17].astype('u1')), 'tris': put(t),
        })
    im = Image.fromarray(atlas(folder))
    im.save(OUT / f'{name}.webp', quality=80, alpha_quality=70, method=6, exact=False)
    meta['personas'][name] = {'sexo': 'f' if 'Female' in folder.name else 'm', 'reposo': rest, 'niveles': levels}
    print(name, [(x['vertices'], x['indices'] // 3) for x in levels], (OUT / f'{name}.webp').stat().st_size // 1024, 'KB')
(OUT / 'gente.bin').write_bytes(blob)
(OUT / 'gente.json').write_text(json.dumps(meta, separators=(',', ':')))
print('total', len(blob) // 1024, 'KB', (OUT / 'gente.json').stat().st_size // 1024, 'KB')
