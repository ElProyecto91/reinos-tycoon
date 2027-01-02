#!/usr/bin/env python3
"""Nave de asistencia del taller: la monta, calcula su luz y la guarda horneada.

Uso: python taller.py CARPETA_POLYHAVEN [vista | hornea | entorno | junta]…
  vista    imagen de prueba en TRABAJO/vista-*.png
  hornea   public/taller/nave.bin, nave.json y suelo|sala|utillaje.webp (y los finos en hd/)
  entorno  public/taller/entorno.webp: lo que se ve desde el coche, para sus reflejos
  junta    nave.bin y nave.json con lo ya horneado, para hornear cada lámina por separado (LAMINA=…)

La carpeta lleva los modelos (src/<id>/<id>_1k.gltf), las texturas (tx/) y el cielo (hd/goegap.hdr) de Poly Haven, CC0.
Ejes del juego: x a la izquierda del coche, y arriba, z hacia el morro. Toda la luz de la nave va ya en sus láminas:
el juego la dibuja sin calcular ninguna.
"""
import json, math, os, sys
from pathlib import Path
import numpy as np
import bpy
from mathutils import Euler, Matrix, Vector
from PIL import Image, ImageDraw, ImageFilter, ImageFont

SRC = Path(sys.argv[1]).resolve()
JOBS = sys.argv[2:] or ['hornea', 'entorno']
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/taller'
WORK = Path(os.environ.get('TRABAJO', '/tmp')) / 'taller-obra'
WORK.mkdir(parents=True, exist_ok=True)
SAMPLES = int(os.environ.get('MUESTRAS', 128))
SIZE = int(os.environ.get('LADO', 2048))
FONT = ROOT / 'node_modules/@fontsource/barlow-condensed/files'
# Medidas de la nave: el coche está en el origen.
X0, X1, Z0, Z1, TOP = -7.4, 11.6, -7.0, 7.2, 5.0
DOOR = (-3.4, 3.4, 4.0)
YELLOW, RED, INK, PAPER = '#f5b800', '#c8201a', '#15171a', '#e9ebec'


def font(size, weight=800, italic=True):
    return ImageFont.truetype(str(FONT / f'barlow-condensed-latin-{weight}-{"italic" if italic else "normal"}.woff2'), size)


def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c], 1)


def at(x, y, z):
    """Del juego a Blender."""
    return Vector((x, -z, y))


# ── Materiales ────────────────────────────────────────────────────────────────
MATS = {}


def load_image(path, data=False):
    im = bpy.data.images.load(str(path), check_existing=True)
    if data:
        im.colorspace_settings.name = 'Non-Color'
    return im


def mat(key, color=PAPER, rough=0.5, metal=0.0, tex=None, scale=1.0, tint=1.0, glow=0.0, coat=0.0, picture=None, bump=0.3, turn=0):
    """`tex`: textura de Poly Haven repetida cada `scale` metros sobre el mundo. `picture`: lámina sobre el UV de la pieza."""
    if key in MATS:
        return MATS[key]
    m = MATS[key] = bpy.data.materials.new(key)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = rgb(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    if glow:
        b.inputs['Emission Color'].default_value = rgb(color)
        b.inputs['Emission Strength'].default_value = glow
    if tex:
        geo, mp = n.new('ShaderNodeNewGeometry'), n.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (1 / scale,) * 3
        mp.inputs['Rotation'].default_value = (0, 0, turn)
        l.new(geo.outputs['Position'], mp.inputs[0])
        out = {}
        for k in 'drn':
            t = n.new('ShaderNodeTexImage')
            t.image, t.projection, t.projection_blend = load_image(SRC / f'tx/{tex}_{k}.jpg', k != 'd'), 'BOX', 0.2
            l.new(mp.outputs[0], t.inputs[0])
            out[k] = t.outputs[0]
        grey, mix = n.new('ShaderNodeHueSaturation'), n.new('ShaderNodeMix')
        grey.inputs['Saturation'].default_value = 1 - tint
        grey.inputs['Value'].default_value = 1 + 1.6 * tint
        mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
        mix.inputs[0].default_value = 1
        mix.inputs[7].default_value = rgb(color)
        l.new(out['d'], grey.inputs['Color'])
        l.new(grey.outputs[0], mix.inputs[6])
        l.new(mix.outputs[2], b.inputs['Base Color'])
        r = n.new('ShaderNodeMath')
        r.operation, r.use_clamp = 'MULTIPLY', True
        r.inputs[1].default_value = rough * 2
        l.new(out['r'], r.inputs[0])
        l.new(r.outputs[0], b.inputs['Roughness'])
        nm = n.new('ShaderNodeBump')
        nm.inputs['Strength'].default_value = bump
        nm.inputs['Distance'].default_value = 0.01
        l.new(out['r'], nm.inputs['Height'])
        l.new(nm.outputs[0], b.inputs['Normal'])
    if picture:
        t, uv = n.new('ShaderNodeTexImage'), n.new('ShaderNodeUVMap')
        t.image, t.extension, uv.uv_map = load_image(picture), 'EXTEND', 'UVMap'
        l.new(uv.outputs[0], t.inputs[0])
        l.new(t.outputs[0], b.inputs['Base Color'])
        if glow:
            l.new(t.outputs[0], b.inputs['Emission Color'])
    return m


# ── Piezas ────────────────────────────────────────────────────────────────────
GROUPS = {'suelo': [], 'sala': [], 'utillaje': []}


def put(o, group, weight=1.0, smooth=None):
    """`weight`: cuántos píxeles por metro lleva respecto al resto de su lámina."""
    if o.name not in bpy.context.scene.collection.objects and not o.users_collection:
        bpy.context.scene.collection.objects.link(o)
    o['peso'] = weight
    if smooth is not None:
        for p in o.data.polygons:
            p.use_smooth = True
        o.data.set_sharp_from_angle(angle=math.radians(smooth))
    if group:
        GROUPS[group].append(o)
    return o


def mesh(name, verts, faces, m, uv=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([at(*v) for v in verts], [], faces)
    me.materials.append(m)
    layer = me.uv_layers.new(name='UVMap')
    if uv:
        for p in me.polygons:
            for k, li in enumerate(p.loop_indices):
                layer.data[li].uv = uv[p.index][k] if isinstance(uv[0][0], (tuple, list)) else uv[k]
    me.validate()
    return bpy.data.objects.new(name, me)


def box(c, s, m, group='sala', weight=1.0, bevel=0.0, turn=0.0, tilt=0.0):
    """Caja de centro `c` y tamaño `s`; `turn` gira sobre la vertical, `tilt` sobre x. Las muy largas van a trozos."""
    long = max((0, 2), key=lambda k: s[k])
    if s[long] > 6.5 and not turn:
        k = math.ceil(s[long] / 5)
        for i in range(k):
            cc, ss = list(c), list(s)
            ss[long] = s[long] / k
            cc[long] = c[long] + ss[long] * (i - (k - 1) / 2)
            box(cc, ss, m, group, weight, bevel)
        return None
    me = bpy.data.meshes.new('caja')
    import bmesh
    b = bmesh.new()
    bmesh.ops.create_cube(b, size=1)
    bmesh.ops.scale(b, vec=(s[0], s[2], s[1]), verts=b.verts)
    if bevel:
        bmesh.ops.bevel(b, geom=b.edges, offset=bevel, segments=2, affect='EDGES', profile=0.5)
    b.to_mesh(me)
    b.free()
    me.materials.append(m)
    me.uv_layers.new(name='UVMap')
    o = bpy.data.objects.new('caja', me)
    o.matrix_world = Matrix.Translation(at(*c)) @ Euler((-tilt, 0, turn)).to_matrix().to_4x4()
    return put(o, group, weight, 35 if bevel else None)


def tube(a, b, r, m, group='sala', weight=1.0, sides=12, caps=True, r2=None):
    a, b = at(*a), at(*b)
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r, radius2=r if r2 is None else r2, depth=(b - a).length, end_fill_type='NGON' if caps else 'NOTHING')
    o = bpy.context.object
    o.data.uv_layers[0].name = 'UVMap'
    o.data.materials.append(m)
    o.matrix_world = Matrix.Translation((a + b) / 2) @ (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4()
    return put(o, group, weight, 40)


def hose(points, r, m, group='utillaje', weight=0.8, sides=7):
    """Manguera o cable que pasa con suavidad por los puntos."""
    c = bpy.data.curves.new('manguera', 'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution, c.resolution_u = '3D', r, max(0, sides // 4), 5
    s = c.splines.new('BEZIER')
    s.bezier_points.add(len(points) - 1)
    for p, q in zip(s.bezier_points, points):
        p.co = at(*q)
        p.handle_left_type = p.handle_right_type = 'AUTO'
    c.materials.append(m)
    o = bpy.data.objects.new('manguera', c)
    bpy.context.scene.collection.objects.link(o)
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    me.uv_layers[0].name = 'UVMap'
    return put(bpy.data.objects.new('manguera', me), group, weight, 60)


def lathe(profile, m, sides=28, name='torno'):
    """Perfil (radio, alto) girado sobre el eje vertical."""
    v, f = [], []
    n = len(profile)
    for i in range(sides):
        a = 2 * math.pi * i / sides
        v += [(r * math.cos(a), y, r * math.sin(a)) for r, y in profile]
    for i in range(sides):
        for k in range(n - 1):
            f.append([i * n + k, i * n + k + 1, ((i + 1) % sides) * n + k + 1, ((i + 1) % sides) * n + k])
    return mesh(name, v, f, m)


PROPS = {}


def prop(name, pos, turn=0.0, faces=None, scale=1.0, group='utillaje', weight=1.0, lay=None, only=None, tint=None):
    """Modelo de Poly Haven apoyado en `pos` (centro de su base), con como mucho `faces` triángulos."""
    faces = faces and max(180, round(faces * 0.62))
    key = (name, faces, only)
    if key not in PROPS:
        before = set(bpy.data.objects)
        folder = SRC / 'src' / name
        bpy.ops.import_scene.gltf(filepath=str(next(folder.glob('*.gltf'))), loglevel=50)
        new = [o for o in bpy.data.objects if o not in before]
        meshes = [o for o in new if o.type == 'MESH' and (not only or any(k in o.name for k in only))]
        for o in meshes:
            w = o.matrix_world.copy()
            o.parent = None
            o.data.transform(w)
            o.matrix_world = Matrix()
        bpy.ops.object.select_all(action='DESELECT')
        for o in meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        if len(meshes) > 1:
            bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active
        for other in new:
            try:
                if other != o:
                    bpy.data.objects.remove(other)
            except ReferenceError:
                pass
        while len(o.data.uv_layers) > 1:
            o.data.uv_layers.remove(o.data.uv_layers[-1])
        o.data.uv_layers[0].name = 'UVMap'
        # El archivo trae los vértices partidos en cada costura: soldados, se simplifica mejor y salen menos islas.
        import bmesh
        b = bmesh.new()
        b.from_mesh(o.data)
        bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-4)
        b.to_mesh(o.data)
        b.free()
        if o.data.attributes.get('custom_normal'):
            o.data.attributes.remove(o.data.attributes['custom_normal'])
        for q in o.data.polygons:
            q.use_smooth = True
        o.data.set_sharp_from_angle(angle=math.radians(42))
        o.data.calc_loop_triangles()
        total = len(o.data.loop_triangles)
        if faces and total > faces:
            d = o.modifiers.new('d', 'DECIMATE')
            d.ratio = faces / total
            bpy.ops.object.modifier_apply(modifier='d')
        lo = [min(v.co[i] for v in o.data.vertices) for i in range(3)]
        hi = [max(v.co[i] for v in o.data.vertices) for i in range(3)]
        o.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
        PROPS[key] = o.data
        bpy.data.objects.remove(o)
    me = PROPS[key]
    if tint:
        me = me.copy()
        for i, m in enumerate(me.materials):
            m = me.materials[i] = m.copy()
            b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
            src = b.inputs['Base Color'].links[0].from_socket
            h, mix = m.node_tree.nodes.new('ShaderNodeHueSaturation'), m.node_tree.nodes.new('ShaderNodeMix')
            h.inputs['Saturation'].default_value, h.inputs['Value'].default_value = 0, 2.2
            mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
            mix.inputs[0].default_value, mix.inputs[7].default_value = 1, rgb(tint)
            m.node_tree.links.new(src, h.inputs['Color'])
            m.node_tree.links.new(h.outputs[0], mix.inputs[6])
            m.node_tree.links.new(mix.outputs[2], b.inputs['Base Color'])
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.matrix_world = Matrix.Translation(at(*pos)) @ Euler(lay or (0, 0, 0)).to_matrix().to_4x4() @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Scale(scale, 4)
    return put(o, group, weight)


# ── Rótulos ───────────────────────────────────────────────────────────────────
def sign(key, size, paint):
    im = Image.new('RGB', size, '#000')
    paint(ImageDraw.Draw(im), im)
    p = WORK / f'{key}.png'
    im.save(p)
    return p


def panel(key, size, paint, c, w, turn=0.0, glow=0.0, rough=0.45, weight=2.0, depth=0.04, group='sala'):
    """Cartel de ancho `w` centrado en `c`, mirando a +z girado `turn`."""
    h = w * size[1] / size[0]
    m = mat(key, picture=sign(key, size, paint), rough=rough, glow=glow)
    edge = mat('canto', INK, 0.5)
    o = mesh(key, [(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [[0, 1, 2, 3]], m, [(0, 0), (1, 0), (1, 1), (0, 1)])
    o.matrix_world = Matrix.Translation(at(*c)) @ Matrix.Rotation(turn, 4, 'Z')
    put(o, group, weight)
    off = Vector((0, depth / 2 + 0.002, 0))
    back = box((0, 0, 0), (w + 0.04, h + 0.04, depth), edge, group, 0.5)
    back.matrix_world = Matrix.Translation(at(*c)) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Translation(off)
    return o


def centred(d, xy, text, f, fill):
    d.text(xy, text, font=f, fill=fill, anchor='mm')


def stripes(d, x0, y0, x1, y1, step, a, b):
    d.rectangle((x0, y0, x1, y1), fill=a)
    h = y1 - y0
    x = x0 - h
    while x < x1:
        d.polygon([(x, y1), (x + h, y0), (x + h + step, y0), (x + step, y1)], fill=b)
        x += step * 2


def floor_picture():
    """Pintura del suelo: resina, líneas de la plaza, rótulos, rodadas y manchas. 180 píxeles por metro."""
    k = 180
    w, h = round((X1 - X0) * k), round((Z1 - Z0) * k)
    im = Image.new('RGB', (w, h), '#73777b')
    # La x del juego crece hacia la izquierda del coche: en el plano, hacia la derecha; z, hacia abajo.
    p = lambda x, z: ((x - X0) * k, (z - Z0) * k)
    d = ImageDraw.Draw(im)
    rect = lambda x0, z0, x1, z1, c: d.rectangle((*p(x0, z0), *p(x1, z1)), fill=c)
    rect(-3.3, -4.3, 3.3, Z1, '#2a2d31')
    rect(5.9, -4.3, X1, Z1, '#2a2d31')
    for x0, x1 in ((-3.3, 3.3), (5.9, X1)):
        rect(x0 - 0.1, -4.4, x1 + 0.1, -4.3, YELLOW)
        rect(x0 - 0.1, -4.4, x0, Z1, YELLOW)
        rect(x1, -4.4, x1 + 0.1, Z1, YELLOW)
    # Plaza del coche: esquinas y marcas de parada.
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = 1.3 * sx, 2.75 * sz
            rect(min(x, x - 0.7 * sx), min(z, z - 0.09 * sz), max(x, x - 0.7 * sx), max(z, z - 0.09 * sz), '#f4f4f2')
            rect(min(x, x - 0.09 * sx), min(z, z - 0.9 * sz), max(x, x - 0.09 * sx), max(z, z - 0.9 * sz), '#f4f4f2')
    rect(-1.3, -0.03, -0.95, 0.03, RED)
    rect(0.95, -0.03, 1.3, 0.03, RED)

    def word(text, x, z, size, fill, turn=0):
        f = font(size)
        b = f.getbbox(text)
        t = Image.new('L', (b[2] + 60, b[3] + 40), 0)
        ImageDraw.Draw(t).text((30, 10), text, font=f, fill=255)
        t = t.rotate(turn, expand=True)
        cx, cz = p(x, z)
        im.paste(Image.new('RGB', t.size, fill), (round(cx - t.width / 2), round(cz - t.height / 2)), t)
    word('RALLY CANARIAS', 0, 4.15, 190, '#f4f4f2')
    word('ASISTENCIA', 0, 5.05, 130, YELLOW)
    word('01', -2.45, -3.45, 300, YELLOW)
    word('02', 7.0, -3.45, 300, YELLOW)
    a, b = p(-3.4, 6.55), p(3.4, 7.05)
    stripes(d, *a, *b, 44, YELLOW, INK)
    d.rectangle((0, 0, a[0], 0), fill=INK)
    # Rodadas y manchas, en su propia capa difuminada.
    rng = np.random.default_rng(7)
    dark = Image.new('L', im.size, 0)
    dd = ImageDraw.Draw(dark)
    for track in range(9):
        x = (rng.choice([-0.72, 0.72]) + rng.normal(0, 0.09))
        drift, start = rng.normal(0, 0.5), rng.uniform(-2.6, 0.5)
        pts = [p(x + drift * ((z - start) / 7) ** 2, z) for z in np.linspace(start, Z1, 30)]
        dd.line(pts, fill=int(rng.uniform(50, 120)), width=round(0.19 * k), joint='curve')
    for _ in range(60):
        x, z, r = rng.uniform(X0, X1), rng.uniform(Z0, Z1), rng.gamma(2, 0.05)
        cx, cz = p(x, z)
        dd.ellipse((cx - r * k, cz - r * k * 0.8, cx + r * k, cz + r * k * 0.8), fill=int(rng.uniform(25, 110)))
    dark = dark.filter(ImageFilter.GaussianBlur(7))
    grain = Image.fromarray((rng.random((h // 3, w // 3)) * 255).astype(np.uint8)).resize(im.size).filter(ImageFilter.GaussianBlur(1))
    m = np.asarray(dark, float) / 255 * (0.45 + 0.9 * np.asarray(grain, float) / 255)
    a = np.asarray(im, float)
    # La pintura de las líneas se ha ido a trozos.
    chips = Image.fromarray((rng.random((h // 26, w // 26)) * 255).astype(np.uint8)).resize(im.size, Image.BICUBIC)
    c = np.clip((np.asarray(chips, float) / 255 * 0.7 + np.asarray(grain, float) / 255 * 0.5 - 0.86) * 9, 0, 1)[..., None]
    a = a * (1 - 0.55 * c) + np.array([70, 72, 74]) * 0.55 * c
    a *= (1 - 0.72 * np.clip(m, 0, 1))[..., None]
    path = WORK / 'suelo-pintura.png'
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(path)
    return path


# ── La nave ───────────────────────────────────────────────────────────────────
def room():
    grey = mat('chapa', '#d3d8dc', 0.5, 0.0, 'box_profile_metal_sheet', 2.2, 1.0, bump=1.0)
    dark_sheet = mat('chapa_techo', '#585d63', 0.6, 0.0, 'box_profile_metal_sheet', 2.2, 1.0, bump=1.0)
    plinth = mat('zocalo', '#3a3f45', 0.5, tex='painted_concrete_02', scale=2.5, tint=1.0)
    steel = mat('viga', '#3b4046', 0.45, 0.2)
    ybeam = mat('amarillo', YELLOW, 0.4)
    red = mat('rojo', RED, 0.38)
    ink = mat('negro', INK, 0.5)

    # Suelo: la pintura por encima del hormigón fotografiado.
    f = mesh('suelo', [(X0, 0, Z0), (X1, 0, Z0), (X1, 0, Z1), (X0, 0, Z1)], [[0, 3, 2, 1]], mat('suelo', picture=floor_picture(), rough=0.3), [(0, 1), (0, 0), (1, 0), (1, 1)])
    m = MATS['suelo']
    n, l = m.node_tree.nodes, m.node_tree.links
    b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    paint = b.inputs['Base Color'].links[0].from_socket
    geo, mp, t, hs, mix = [n.new(x) for x in ('ShaderNodeNewGeometry', 'ShaderNodeMapping', 'ShaderNodeTexImage', 'ShaderNodeHueSaturation', 'ShaderNodeMix')]
    mp.inputs['Scale'].default_value = (1 / 3.1,) * 3
    t.image = load_image(SRC / 'tx/garage_floor_d.jpg')
    hs.inputs['Saturation'].default_value, hs.inputs['Value'].default_value = 0.1, 3.9
    mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
    mix.inputs[0].default_value = 0.85
    l.new(geo.outputs['Position'], mp.inputs[0]); l.new(mp.outputs[0], t.inputs[0]); l.new(t.outputs[0], hs.inputs['Color'])
    l.new(paint, mix.inputs[6]); l.new(hs.outputs[0], mix.inputs[7]); l.new(mix.outputs[2], b.inputs['Base Color'])
    put(f, 'suelo')

    # Paredes: zócalo de hormigón pintado, chapa y franja roja.
    def wall(x0, z0, x1, z1, y0, y1, m, weight):
        k = math.ceil(math.hypot(x1 - x0, z1 - z0) / 6.5)
        if k > 1:
            for i in range(k):
                wall(x0 + (x1 - x0) * i / k, z0 + (z1 - z0) * i / k, x0 + (x1 - x0) * (i + 1) / k, z0 + (z1 - z0) * (i + 1) / k, y0, y1, m, weight)
            return
        o = mesh('pared', [(x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0)], [[0, 1, 2, 3]], m, [(0, 0), (1, 0), (1, 1), (0, 1)])
        put(o, 'sala', weight)
    sides = [((X0, Z0), (X1, Z0), 1.5), ((X1, Z0), (X1, Z1), 0.9), ((X0, Z1), (X0, Z0), 1.0)]
    for (x0, z0), (x1, z1), w in sides:
        wall(x0, z0, x1, z1, 1.15, TOP, grey, w)
        wall(x0, z0, x1, z1, 0, 1.15, plinth, w)
    for x0, x1, y0, m in ((X1, DOOR[1], 1.15, grey), (X1, DOOR[1], 0, plinth), (DOOR[0], X0, 1.15, grey), (DOOR[0], X0, 0, plinth)):
        wall(x0, Z1, x1, Z1, y0, TOP if y0 else 1.15, m, 0.9)
    wall(DOOR[1], Z1, DOOR[0], Z1, DOOR[2], TOP, grey, 0.9)
    box(((X0 + X1) / 2, 1.18, Z0 + 0.03), (X1 - X0, 0.09, 0.06), red)
    box((X0 + 0.03, 1.18, (Z0 + Z1) / 2), (0.06, 0.09, Z1 - Z0), red)
    box((X1 - 0.03, 1.18, (Z0 + Z1) / 2), (0.06, 0.09, Z1 - Z0), red)
    for i in range(3):
        a, b = X0 + (X1 - X0) * i / 3, X0 + (X1 - X0) * (i + 1) / 3
        put(mesh('techo', [(a, TOP, Z0), (b, TOP, Z0), (b, TOP, Z1), (a, TOP, Z1)], [[0, 1, 2, 3]], dark_sheet, [(0, 0), (1, 0), (1, 1), (0, 1)]), 'sala', 0.5)

    # Pórticos de acero con celosía.
    hazard = sign('peligro', (128, 512), lambda d, im: stripes(d, -10, 0, 138, 512, 64, YELLOW, INK))
    for x in (X0 + 0.16, 5.2, X1 - 0.16):
        for z in (Z0 + 0.16, Z1 - 0.2):
            for dx in (-0.1, 0.1):
                box((x + dx, TOP / 2, z), (0.018, TOP, 0.2), steel, weight=0.7)
            box((x, TOP / 2, z), (0.2, TOP, 0.016), steel, weight=0.7)
    for z in (-5, -1.7, 1.7, 5):
        for y in (TOP - 0.1, TOP - 0.62):
            box(((X0 + X1) / 2, y, z), (X1 - X0, 0.07, 0.09), steel, weight=0.5)
        n_bars = 15
        for i in range(n_bars):
            a = X0 + (X1 - X0) * i / n_bars
            c = X0 + (X1 - X0) * (i + 0.5) / n_bars
            e = X0 + (X1 - X0) * (i + 1) / n_bars
            tube((a, TOP - 0.1, z), (c, TOP - 0.62, z), 0.02, steel, weight=0.4, sides=5, caps=False)
            tube((c, TOP - 0.62, z), (e, TOP - 0.1, z), 0.02, steel, weight=0.4, sides=5, caps=False)
    for x in np.linspace(X0 + 1, X1 - 1, 8):
        box((x, TOP - 0.04, (Z0 + Z1) / 2), (0.06, 0.1, Z1 - Z0), steel, weight=0.35)

    # Portón enrollado, sus guías y el umbral.
    shutter = mat('persiana', '#8d9399', 0.4, 0.6)
    tube((DOOR[0] - 0.1, DOOR[2] + 0.28, Z1 - 0.3), (DOOR[1] + 0.1, DOOR[2] + 0.28, Z1 - 0.3), 0.26, shutter, sides=18)
    for i in range(4):
        box((0, DOOR[2] - 0.05 - i * 0.095, Z1 - 0.06), (DOOR[1] - DOOR[0], 0.085, 0.03), shutter, bevel=0.01)
    for x in DOOR[:2]:
        box((x, DOOR[2] / 2, Z1 - 0.05), (0.14, DOOR[2], 0.14), steel)
        o = mesh('bolardo', [(-0.11, 0, 0), (0.11, 0, 0), (0.11, 0.9, 0), (-0.11, 0.9, 0)], [[0, 1, 2, 3]], mat('peligro', picture=hazard, rough=0.4), [(0, 0), (0.5, 0), (0.5, 1), (0, 1)])
        tube((x * 1.06, 0, Z1 - 0.45), (x * 1.06, 0.95, Z1 - 0.45), 0.07, ybeam, sides=14)
        for y in (0.3, 0.6):
            tube((x * 1.06, y, Z1 - 0.45), (x * 1.06, y + 0.13, Z1 - 0.45), 0.0715, ink, sides=14, caps=False)
        bpy.data.objects.remove(o)

    # Conductos de aire y cables.
    duct = mat('conducto', '#b9bec2', 0.35, 0.8)
    for i in range(3):
        z = Z0 + (Z1 - Z0) * i / 3
        tube((X0 + 0.9, 4.05, z + 0.02), (X0 + 0.9, 4.05, z + (Z1 - Z0) / 3), 0.2, duct, sides=16, weight=0.6)
    for z in np.arange(Z0 + 0.8, Z1, 1.2):
        tube((X0 + 0.9, 4.05, z), (X0 + 0.9, 4.05, z + 0.05), 0.215, duct, sides=16, weight=0.5)
    for y, i in ((y, i) for y in (3.3, 3.38) for i in range(4)):
        tube((X0 + (X1 - X0) * i / 4, y, Z0 + 0.08), (X0 + (X1 - X0) * (i + 1) / 4, y, Z0 + 0.08), 0.018, mat('tubo_rojo', '#a5211b', 0.4), sides=7, weight=0.7)

    lights()
    outside()
    signs()


def lights():
    """Tubos de luz sobre la plaza: dibujan el reflejo largo que recorre la chapa del coche."""
    case = mat('pantalla', '#2b2e32', 0.4, 0.3)
    lamp = mat('tubo', '#f2f6ff', glow=26)
    warm = mat('bombilla', '#ffe0b0', glow=26)
    for x, z, length in [(-1.95, 0, 5.6), (1.95, 0, 5.6), (-5.3, -1, 3.0), (-5.3, 3.6, 2.4), (5.0, 1, 3.4), (8.6, -1.5, 3.0), (8.6, 3, 3.0)]:
        y = 3.55 if abs(x) < 2 else 4.1
        box((x, y + 0.05, z), (0.2, 0.06, length + 0.1), case, weight=0.5)
        box((x, y, z), (0.13, 0.05, length), lamp, weight=0.3)
        for dz in (-length / 2 + 0.3, length / 2 - 0.3):
            tube((x, y + 0.08, z + dz), (x, TOP, z + dz), 0.006, case, sides=4, weight=0.2, caps=False)
    for z in (-3.3, 3.3):
        box((0, 3.6, z), (3.76, 0.06, 0.2), case, weight=0.5)
        box((0, 3.55, z), (3.7, 0.05, 0.13), lamp, weight=0.3)
    # Focos sobre el banco y el panel.
    for x in (-3.4, -1.8, -0.2, 2.2, 3.8):
        tube((x, 3.1, Z0 + 0.95), (x, 3.35, Z0 + 0.75), 0.1, case, r2=0.045, sides=14, weight=0.5)
        tube((x, 3.095, Z0 + 0.952), (x, 3.11, Z0 + 0.94), 0.085, warm, sides=14, weight=0.3)
        tube((x, 3.35, Z0 + 0.75), (x, 3.5, Z0 + 0.05), 0.012, case, sides=6, weight=0.3)
        s = bpy.data.lights.new('foco', 'SPOT')
        s.energy, s.spot_size, s.spot_blend, s.shadow_soft_size, s.color = 260, math.radians(74), 0.6, 0.08, (1, 0.84, 0.62)
        o = bpy.data.objects.new('foco', s)
        bpy.context.scene.collection.objects.link(o)
        o.location = at(x, 3.05, Z0 + 1.0)
        o.rotation_euler = (at(x, 1.2, Z0 + 0.1) - o.location).to_track_quat('-Z', 'Y').to_euler()


def outside():
    """Lo que se ve por el portón: parque de asistencia al sol, con carpas y la montaña seca detrás."""
    tar = mat('calle', '#8a8a88', 0.9, tex='concrete_floor_02', scale=3, tint=0.8)
    o = mesh('calle', [(-26, -0.02, Z1), (26, -0.02, Z1), (26, -0.02, 46), (-26, -0.02, 46)], [[0, 3, 2, 1]], tar, [(0, 0), (1, 0), (1, 1), (0, 1)])
    put(o, 'sala', 0.16)
    white, pole = mat('lona', '#e8e6e0', 0.7), mat('poste', '#c9ccce', 0.4, 0.5)
    for x, z, color, flag in [(-9.5, 19, YELLOW, 0), (-3.2, 20, RED, 1), (3.3, 19.5, '#1f6fd0', 1), (9.8, 20.5, '#e8e6e0', 0)]:
        cloth = mat(f'lona{color}', color, 0.7)
        s = 2.7
        v = [(x - s, 2.5, z - s), (x + s, 2.5, z - s), (x + s, 2.5, z + s), (x - s, 2.5, z + s), (x, 4.3, z)]
        put(mesh('carpa', v, [[1, 0, 4], [2, 1, 4], [3, 2, 4], [0, 3, 4]], cloth), 'sala', 0.3)
        v = [(a, y, b) for a, b in ((x - s, z - s), (x + s, z - s), (x + s, z + s), (x - s, z + s)) for y in (2.5, 2.1)]
        put(mesh('faldon', v, [[0, 1, 3, 2], [2, 3, 5, 4], [4, 5, 7, 6], [6, 7, 1, 0]], white), 'sala', 0.3)
        put(mesh('fondo', [(x - s, 0, z + s), (x + s, 0, z + s), (x + s, 2.2, z + s), (x - s, 2.2, z + s)], [[1, 0, 3, 2]], cloth), 'sala', 0.25)
        for dx in (-s, s):
            for dz in (-s, s):
                tube((x + dx, 0, z + dz), (x + dx, 2.5, z + dz), 0.04, pole, sides=6, weight=0.2, caps=False)
        box((x - 0.8, 0.45, z + 1.2), (1.8, 0.9, 0.7), mat('mesa', '#3b4046', 0.5), weight=0.2)
        for i in range(4):
            tube((x + 1.6, 0.02 + i * 0.22, z - 0.4), (x + 1.6, 0.22 + i * 0.22, z - 0.4), 0.31, mat('goma', '#17181a', 0.85), sides=14, weight=0.2)
    for i in range(16):
        x = -19 + i * 2.5
        for y in (0.35, 0.7, 1.05):
            tube((x, y, 14.6), (x + 2.3, y, 14.6), 0.02, pole, sides=5, weight=0.15, caps=False)
        for dx in (0, 2.3):
            tube((x + dx, 0, 14.6), (x + dx, 1.05, 14.6), 0.025, pole, sides=5, weight=0.15, caps=False)
    # Banderas de Canarias: blanca, azul y amarilla.
    for x in (-6.2, 0.2, 6.6):
        tube((x, 0, 17), (x, 6.2, 17), 0.035, pole, sides=6, weight=0.2)
        for i, c in enumerate(('#f4f4f2', '#1c63c4', '#ffcc00')):
            n = 5
            v = [(x + 0.04 + (i + t / n) * 0.62, y + 0.05 * math.sin((i + t / n) * 2.2 + x), 17 + 0.16 * math.sin((i + t / n) * 2.6 + x)) for t in range(n + 1) for y in (4.9, 6.1)]
            put(mesh('bandera', v, [[2 * t, 2 * t + 2, 2 * t + 3, 2 * t + 1] for t in range(n)], mat(f'tela{c}', c, 0.8)), 'sala', 0.35)
    # Cielo: la montaña fotografiada, detrás del portón.
    sky = mat('montana', picture=SRC / 'hd/goegap.hdr', glow=1.0)
    n, l = sky.node_tree.nodes, sky.node_tree.links
    b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Emission Strength'].default_value = 1.5
    for k in list(b.inputs['Base Color'].links):
        l.remove(k)
    b.inputs['Base Color'].default_value = (0, 0, 0, 1)
    b.inputs['Specular IOR Level'].default_value = 0
    v, f, uv, count, r = [], [], [], 24, 60
    span = math.radians(110)
    for i in range(count + 1):
        a = -span / 2 + span * i / count
        v += [(r * math.sin(a), r * math.tan(math.radians(e)), r * math.cos(a)) for e in (-4, 24)]
    u = lambda i: 0.4 + (0.5 - i / count) * span / (2 * math.pi)
    for i in range(count):
        f.append([2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1])
        uv.append([(u(i), 0.5 - 4 / 180), (u(i + 1), 0.5 - 4 / 180), (u(i + 1), 0.5 + 24 / 180), (u(i), 0.5 + 24 / 180)])
    o = put(mesh('montana', v, f, sky, uv), 'sala', 0.085)
    o.visible_diffuse = o.visible_shadow = False
    w = bpy.context.scene.world = bpy.data.worlds.new('cielo')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value, bg.inputs[1].default_value = (0.42, 0.62, 1, 1), 2.2
    sun = bpy.data.lights.new('sol', 'SUN')
    sun.energy, sun.angle, sun.color = 9, math.radians(0.6), (1, 0.93, 0.82)
    o = bpy.data.objects.new('sol', sun)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_euler = (at(0, 0, 0) - at(5, 7.5, 7)).to_track_quat('-Z', 'Y').to_euler()


def signs():
    def main(d, im):
        d.rectangle((0, 0, 2048, 300), fill='#101214')
        d.polygon([(0, 0), (330, 0), (230, 300), (0, 300)], fill=RED)
        d.polygon([(330, 0), (390, 0), (290, 300), (230, 300)], fill=YELLOW)
        centred(d, (1180, 128), 'RALLY CANARIAS', font(236), '#ffffff')
        centred(d, (1180, 254), 'PARQUE  DE  ASISTENCIA', font(64, 700), YELLOW)
        centred(d, (135, 150), '01', font(230), '#ffffff')
    panel('rotulo', (2048, 300), main, (0.3, 4.0, Z0 + 0.16), 6.4, glow=1.1, weight=2.6)

    def plates(title, line, ground, ink, accent):
        def paint(d, im):
            d.rectangle((0, 0, 1024, 320), fill=ground)
            d.rectangle((0, 262, 1024, 320), fill=accent)
            size = 150
            while font(size).getlength(title) > 960:
                size -= 4
            centred(d, (512, 130), title, font(size), ink)
            centred(d, (512, 289), line, font(48, 600), ground)
        return paint
    panel('malpais', (1024, 320), plates('NEUMÁTICOS MALPAÍS', 'AGARRAN HASTA EN LA LAVA', '#14171c', '#ffffff', '#ff4a1f'), (X0 + 0.06, 2.95, -2.3), 3.0, math.pi / 2, weight=1.6)
    panel('perenquen', (1024, 320), plates('TALLERES EL PERENQUÉN', 'SE PEGA A TODO', '#1b3f8f', '#ffffff', '#7fe04b'), (7.4, 2.9, Z1 - 0.06), 3.4, math.pi, weight=1.1)

    # Los dos carteles de Semitua, tal como son: uno al fondo y otro en la pared de las ruedas.
    poster = Image.open(ROOT / 'public/carteles/semitua.webp').convert('RGB')
    half = poster.width // 2
    for i, (c, w, turn) in enumerate((((X0 + 0.06, 2.95, 2.3), 3.7, math.pi / 2), ((-5.68, 2.45, Z0 + 0.06), 2.95, 0))):
        panel(f'semitua{i}', (half, poster.height), lambda d, im, i=i: im.paste(poster.crop((i * half, 0, (i + 1) * half, poster.height))), c, w, turn, glow=0.25, weight=2.4)
    panel('calima', (1024, 320), plates('REFRESCOS CALIMA', 'CUANDO APRIETA EL SUR', '#e2571e', '#ffffff', '#ffe08a'), (X1 - 0.06, 3.0, 2.0), 3.4, -math.pi / 2, weight=1.1)
    panel('gofio', (1024, 320), plates('GOFIO EL ALISIO', 'ENERGÍA DE AQUÍ', '#f0c23a', '#3b2411', '#b5401f'), (8.6, 3.2, Z0 + 0.06), 3.2, weight=1.3)

    def rules(d, im):
        d.rectangle((0, 0, 512, 720), fill='#f2f2ef')
        d.rectangle((0, 0, 512, 110), fill='#1c63c4')
        centred(d, (256, 58), 'USO OBLIGATORIO', font(64), '#fff')
        for i, t in enumerate(('GAFAS', 'GUANTES', 'CALZADO', 'GUARDABARROS')):
            y = 190 + i * 140
            d.ellipse((40, y - 52, 144, y + 52), fill='#1c63c4')
            d.ellipse((76, y - 16, 108, y + 16), fill='#fff')
            d.text((175, y), t, font=font(56, 700, False), fill=INK, anchor='lm')
    panel('normas', (512, 720), rules, (4.6, 2.1, Z0 + 0.06), 0.62, weight=3)

    def exit_(d, im):
        d.rectangle((0, 0, 512, 220), fill='#0c8a4a')
        centred(d, (256, 112), 'SALIDA', font(150), '#fff')
    panel('salida', (512, 220), exit_, (-4.6, 2.6, Z1 - 0.06), 0.7, math.pi, glow=0.8, weight=2)

    def fire(d, im):
        d.rectangle((0, 0, 256, 256), fill=RED)
        d.rounded_rectangle((100, 78, 156, 220), 18, fill='#fff')
        d.rectangle((116, 48, 140, 80), fill='#fff')
        d.line((140, 58, 196, 100), fill='#fff', width=12)
    panel('extintor', (256, 256), fire, (X0 + 0.06, 1.75, 4.35), 0.34, math.pi / 2, weight=2.4)


# ── Utillaje ──────────────────────────────────────────────────────────────────
def tyre(pos, r=0.31, w=0.21, upright=None, rim='#d8dadb', group='utillaje', weight=0.9, sides=26):
    """Rueda de repuesto. `upright`: ángulo de giro si va de pie; si no, tumbada."""
    rubber, metal, hole = mat('goma', '#17181a', 0.85), mat(f'llanta{rim}', rim, 0.32, 0.55), mat('hueco', '#0b0c0d', 0.8)
    ri = r * 0.68
    parts = [lathe([(ri, -w * .42), (r * .8, -w / 2), (r * .95, -w * .47), (r, -w * .36), (r, w * .36), (r * .95, w * .47), (r * .8, w / 2), (ri, w * .42)], rubber, sides)]
    parts.append(lathe([(ri, -w * .42), (ri * .93, -w * .3), (ri * .9, w * .25), (ri * .97, w * .44), (ri, w * .42)], metal, sides))
    parts.append(lathe([(0.001, w * .12), (ri * .92, w * .12)], hole, 16))
    spokes, tris = [], []
    for i in range(7):
        a = 2 * math.pi * i / 7
        k = len(spokes)
        for rad, half, y in ((ri * .16, .075, w * .34), (ri * .96, .055, w * .4)):
            for s, dy in ((-1, -0.03), (-1, 0), (1, 0), (1, -0.03)):
                spokes.append((rad * math.cos(a) - s * half * ri * 2 * math.sin(a), y + dy, rad * math.sin(a) + s * half * ri * 2 * math.cos(a)))
        tris += [[k + 1, k + 2, k + 6, k + 5], [k, k + 1, k + 5, k + 4], [k + 2, k + 3, k + 7, k + 6]]
    parts.append(mesh('radios', spokes, tris, metal))
    parts.append(lathe([(0.001, w * .36), (ri * .2, w * .36), (ri * .24, w * .3)], metal, 12))
    turn = Matrix.Translation(at(*pos))
    if upright is not None:
        turn = turn @ Matrix.Rotation(upright, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    for o in parts:
        o.matrix_world = turn
        put(o, group, weight, 40)


def drawers(c, w, h, d, n, m, group='utillaje', turn=0.0, weight=1.2):
    """Carro de cajones de taller."""
    steel, ink = mat('acero', '#b4babf', 0.28, 0.9), mat('negro', INK, 0.5)
    f = Matrix.Translation(at(*c)) @ Matrix.Rotation(turn, 4, 'Z')
    some = [box((0, 0.13 + h / 2, 0), (w, h, d), m, group, weight, 0.012), box((0, 0.145 + h, 0), (w + 0.03, 0.03, d + 0.03), ink, group, weight, 0.006)]
    for i in range(n):
        y = 0.13 + h * (i + 0.5) / n
        some += [box((0, y, d / 2 + 0.006), (w * 0.93, h / n * 0.9, 0.014), m, group, weight, 0.004), box((0, y + h / n * 0.3, d / 2 + 0.022), (w * 0.86, 0.02, 0.022), steel, group, weight)]
    for dx in (-1, 1):
        for dz in (-1, 1):
            some.append(tube((dx * (w / 2 - 0.08) - 0.02, 0.06, dz * (d / 2 - 0.08)), (dx * (w / 2 - 0.08) + 0.02, 0.06, dz * (d / 2 - 0.08)), 0.06, ink, group, 0.5, 12))
    some.append(tube((w / 2 + 0.05, 0.1 + h * 0.85, -d / 2 + 0.04), (w / 2 + 0.05, 0.1 + h * 0.85, d / 2 - 0.04), 0.013, steel, group, 0.6, 8))
    for o in some:
        o.matrix_world = f @ o.matrix_world


def engine(f, group='utillaje', weight=1.4, stand=True):
    """Motor de cuatro cilindros con su turbo. `f` lo coloca; su centro queda en el origen, mirando a +z."""
    alu, iron = mat('aluminio', '#a7abae', 0.38, 0.85), mat('fundicion', '#3d3f42', 0.6, 0.5)
    cover, black, rust = mat('tapa', RED, 0.35), mat('plastico', '#1b1d20', 0.55), mat('colector', '#6b4a38', 0.55, 0.7)
    before = len(GROUPS[group]) if group else 0
    s = []
    a = lambda o: (s.append(o), o)[1]
    a(box((0, -0.02, 0), (0.5, 0.26, 0.24), iron, None, 1, 0.015))
    a(box((0, -0.2, 0.01), (0.44, 0.12, 0.2), alu, None, 1, 0.03))
    a(box((0, 0.16, 0), (0.5, 0.11, 0.25), alu, None, 1, 0.012))
    a(box((0, 0.245, 0), (0.47, 0.075, 0.2), cover, None, 1, 0.022))
    for i in range(4):
        x = -0.165 + i * 0.11
        a(box((x, 0.292, 0), (0.05, 0.03, 0.07), black, None, 1, 0.006))
        a(hose([(x, 0.16, 0.11), (x, 0.23, 0.2), (x, 0.2, 0.27)], 0.021, alu, None, 1, 8))
        a(hose([(x, 0.13, -0.11), (x, 0.08, -0.19), (0.3 * x, 0.0, -0.22)], 0.019, rust, None, 1, 8))
        for z in (-0.085, 0.085):
            a(tube((x + 0.05, 0.28, z), (x + 0.05, 0.29, z), 0.008, alu, None, 1, 6))
    a(tube((-0.25, 0.2, 0.28), (0.25, 0.2, 0.28), 0.042, alu, None, 1, 12))
    a(tube((0.25, 0.2, 0.28), (0.33, 0.2, 0.28), 0.034, black, None, 1, 12))
    a(tube((-0.02, -0.02, -0.24), (0.06, -0.02, -0.24), 0.07, rust, None, 1, 16))
    a(tube((0.06, -0.02, -0.24), (0.14, -0.02, -0.24), 0.075, alu, None, 1, 16))
    for x, y, r in ((-0.27, -0.12, 0.07), (-0.27, 0.06, 0.045), (-0.27, 0.17, 0.055)):
        a(tube((x - 0.015, y, 0), (x + 0.015, y, 0), r, black, None, 1, 18))
    a(tube((-0.27, 0.02, 0.13), (-0.14, 0.02, 0.13), 0.055, alu, None, 1, 14))
    a(tube((0.25, -0.06, 0), (0.47, -0.08, 0), 0.13, alu, None, 1, 16, r2=0.085))
    a(hose([(0.14, 0.03, -0.24), (0.2, 0.16, -0.25), (0.05, 0.3, -0.2), (-0.2, 0.26, -0.1)], 0.018, mat('azul', '#1c56b0', 0.4), None, 1, 8))
    a(hose([(-0.2, 0.2, 0.1), (0, 0.33, 0.05), (0.22, 0.3, 0.06)], 0.008, black, None, 1, 6))
    for o in s:
        o.matrix_world = f @ o.matrix_world
        put(o, group, weight)
    return s


def equipment():
    steel, ink = mat('acero', '#b4babf', 0.28, 0.9), mat('negro', INK, 0.5)
    red, ybeam = mat('rojo', RED, 0.38), mat('amarillo', YELLOW, 0.4)
    wood, zs = mat('tablero', '#6d5238', 0.55), Z0

    # Panel de herramientas con su silueta pintada.
    def board(d, im):
        d.rectangle((0, 0, 2048, 820), fill='#1d2024')
        for x in range(16, 2048, 26):
            for y in range(16, 820, 26):
                d.ellipse((x - 3, y - 3, x + 3, y + 3), fill='#0b0c0e')
        d.rectangle((0, 0, 2047, 819), outline=YELLOW, width=12)
    panel('tablon', (2048, 820), board, (-2.0, 2.05, zs + 0.09), 3.9, weight=2.2, group='utillaje')
    z = zs + 0.12
    hang = (math.pi / 2, 0, 0)
    shelf = [('combination_wrench', 500, 0.19), ('ratchet_wrench', 700, 0.17), ('screwdriver', 300, 0.12), ('pliers', 400, 0.17), ('adjustable_wrench', 500, 0.18), ('cross_pein_hammer', 350, 0.24), ('pipe_wrench', 600, 0.24), ('tongue_groove_pliers', 400, 0.18)]
    upright = {'combination_wrench': (math.pi / 2, 0, 0), 'tongue_groove_pliers': (math.pi / 2, 0, 0)}
    x = -3.8
    for row, kinds in ((2.3, [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 4, 4, 6]), (1.78, [5, 5, 5, 2, 2, 2, 2, 2, 3, 3, 7, 7, 1, 6])):
        x = -3.78
        for j, i in enumerate(kinds):
            name, faces, step = shelf[i]
            s = 1.35 - 0.05 * (j % 7) if i == 0 else 1.3
            prop(name, (x + step / 2, row - (0.17 if name not in upright else 0), z + 0.02), 0, faces, s, weight=1.6, lay=upright.get(name))
            x += step * 1.28
    # Banco de trabajo.
    box((-2.0, 0.92, zs + 0.5), (4.3, 0.06, 0.8), wood, 'utillaje', 1.3, 0.008)
    box((-2.0, 0.84, zs + 0.5), (4.2, 0.1, 0.74), ink, 'utillaje', 0.7)
    for x in (-4.0, -2.0, 0.0):
        for dz in (0.16, 0.84):
            box((x, 0.42, zs + dz), (0.06, 0.84, 0.06), ink, 'utillaje', 0.6)
    box((-2.0, 0.22, zs + 0.5), (4.1, 0.03, 0.66), steel, 'utillaje', 0.7)
    prop('drill_press_01', (-3.75, 0.95, zs + 0.45), 0, 3200, weight=1.3)
    prop('bench_vice_01', (-0.3, 0.95, zs + 0.72), math.pi, 1800, 0.18, weight=1.5)
    prop('metal_toolbox', (-1.1, 0.95, zs + 0.5), 0.2, 1800, weight=1.3, tint=RED)
    prop('lubricant_spray', (-1.6, 0.95, zs + 0.3), 0.5, 500, 1.3, weight=1.4)
    prop('spray_paint_bottles', (-1.8, 0.95, zs + 0.34), 0.2, 600, weight=1.4)
    prop('oil_tin', (-2.05, 0.95, zs + 0.3), 0.3, 500, weight=1.4)
    prop('clipboard', (-2.6, 0.95, zs + 0.6), 0.5, 600, weight=1.8)
    prop('wall_clock', (1.0, 2.75, zs + 0.06), 0, 600, 1.5, weight=1.6, lay=None)  # De espaldas: la esfera, en hora, la dibuja hall.ts
    prop('combination_wrench', (-2.2, 0.955, zs + 0.66), 1.2, 500, weight=1.5)
    prop('cross_pein_hammer', (-3.0, 0.97, zs + 0.62), 0, 350, weight=1.5, lay=(0, math.pi / 2, 0.4))
    for i, x in enumerate((-3.5, -2.9, -1.4, -0.6)):
        prop(('plastic_crate_02', 'cardboard_box_01', 'plastic_crate_02', 'plastic_jerrycan')[i], (x, 0.24, zs + 0.5), 0.1 * i, 700, weight=0.8)
    # Carros de cajones, a la derecha del banco.
    drawers((1.15, 0, zs + 0.42), 0.95, 0.85, 0.5, 6, red)
    drawers((2.25, 0, zs + 0.42), 0.95, 0.85, 0.5, 5, mat('carro_negro', '#24272b', 0.35))
    box((1.7, 1.5, zs + 0.25), (2.05, 0.5, 0.34), red, 'utillaje', 1.2, 0.01)
    for dx in (-0.5, 0.5):
        box((1.7 + dx, 1.5, zs + 0.43), (0.94, 0.42, 0.02), red, 'utillaje', 1.2, 0.006)
        box((1.7 + dx, 1.33, zs + 0.45), (0.5, 0.02, 0.02), steel, 'utillaje', 0.8)
    for x in (0.72, 2.68):
        box((x, 1.13, zs + 0.2), (0.05, 0.26, 0.05), ink, 'utillaje', 0.5)
    prop('metal_tool_chest', (3.5, 0, zs + 0.45), 0.1, 2600, 1.25, weight=1.2)

    def screen(d, im):
        d.rectangle((0, 0, 1024, 576), fill='#0b0d10')
        d.polygon([(0, 0), (240, 0), (150, 576), (0, 576)], fill=RED)
        d.polygon([(240, 0), (290, 0), (200, 576), (150, 576)], fill=YELLOW)
        centred(d, (640, 220), 'RALLY', font(190), '#fff')
        centred(d, (640, 380), 'CANARIAS', font(190), '#fff')
    panel('pantalla_tv', (1024, 576), screen, (3.3, 2.25, zs + 0.12), 1.35, glow=1.6, rough=0.2, weight=2.2)

    # Estantería de ruedas en la pared izquierda.
    frame = mat('estante', '#c9410f', 0.4, 0.2)
    for z in (-4.3, -2.3, -0.3):
        for x in (X0 + 0.12, X0 + 0.62):
            box((x, 1.15, z), (0.05, 2.3, 0.05), frame, 'utillaje', 0.7)
        for y in (0.28, 1.0, 1.72):
            box((X0 + 0.37, y, z), (0.5, 0.04, 0.04), frame, 'utillaje', 0.6)
    for y in (0.28, 1.0, 1.72):
        for x in (X0 + 0.2, X0 + 0.54):
            tube((x, y + 0.03, -4.35), (x, y + 0.03, -0.25), 0.022, steel, 'utillaje', 0.5, 8)
        for i in range(15):
            if (i * 7 + round(y * 10)) % 11 == 3:
                continue
            tyre((X0 + 0.37, y + 0.32, -4.12 + i * 0.262), upright=math.pi / 2, rim=('#e4e6e7', '#d9a514', '#25272a')[round(y * 1.4) % 3], weight=0.62, sides=16)
    # Compresor, manguera de aire, extintores y bidones.
    prop('old_military_compressor', (X0 + 0.75, 0, 1.5), math.pi / 2 * 0, 5200, weight=1.1, tint='#c0362c')
    reel = mat('carrete', '#2c56a8', 0.4)
    tube((X0 + 0.1, 2.1, 0.55), (X0 + 0.28, 2.1, 0.55), 0.24, reel, 'utillaje', 1, 24)
    for i in range(4):
        tube((X0 + 0.12 + i * 0.04, 2.1, 0.55), (X0 + 0.15 + i * 0.04, 2.1, 0.55), 0.262, mat('manguera', '#d8a30c', 0.5), 'utillaje', 0.8, 24, caps=False)
    hose([(X0 + 0.2, 1.86, 0.62), (X0 + 0.24, 1.2, 0.66), (X0 + 0.3, 0.5, 0.75), (X0 + 0.6, 0.02, 0.9), (X0 + 1.5, 0.015, 0.4), (X0 + 2.6, 0.015, 0.9), (X0 + 3.5, 0.015, 0.5)], 0.011, mat('manguera', '#d8a30c', 0.5))
    for z in (4.2, 4.52):
        prop('korean_fire_extinguisher_01', (X0 + 0.3, 0.05, z), math.pi / 2, 1500, weight=1.1)
    prop('metal_jerrycan', (X0 + 0.45, 0, 3.0), 0.3, 1400, weight=1.0, tint='#b8281f')
    prop('metal_jerrycan', (X0 + 0.5, 0, 3.35), 0.1, 1400, weight=1.0, tint='#b8281f')
    prop('hand_truck', (X0 + 0.5, 0, 5.6), math.pi / 2, 1800, weight=0.8)
    prop('power_box_01', (X0 + 0.2, 1.5, 3.5), math.pi / 2, 1500, weight=1.0)
    for i in range(4):
        tyre((-5.6, 0.11 + i * 0.215, -6.1), rim='#e4e6e7', weight=0.9)
        tyre((-4.95, 0.11 + i * 0.215, 6.2), rim='#25272a', weight=0.8)
    prop('tool_cart', (-5.0, 0, 2.2), 1.2, 3600, 0.85, weight=1.2)

    # Motor en su soporte, soldador y piezas, entre las dos plazas.
    engine(Matrix.Translation(at(4.7, 0.98, -5.6)) @ Matrix.Rotation(0.5, 4, 'Z'))
    f = lambda x, y, z: tuple((Matrix.Translation(at(4.7, 0, -5.6)) @ Matrix.Rotation(0.5, 4, 'Z') @ at(x, y, z)))
    g = lambda *p: (lambda v: (v[0], v[2], -v[1]))(f(*p))
    tube(g(0.5, 0.06, 0), g(0.5, 1.0, 0), 0.04, ybeam, 'utillaje', 0.8, 10)
    tube(g(0.5, 0.06, -0.38), g(0.5, 0.06, 0.38), 0.035, ybeam, 'utillaje', 0.7, 10)
    tube(g(0.5, 0.06, 0), g(-0.45, 0.06, 0), 0.035, ybeam, 'utillaje', 0.7, 10)
    tube(g(0.3, 0.92, 0), g(0.55, 0.92, 0), 0.06, steel, 'utillaje', 0.7, 12)
    prop('portable_welding_cart', (5.0, 0, -2.6), -1.9, 3600, weight=1.0)
    prop('metal_stool_02', (-4.3, 0, -4.9), 0.5, 1100, weight=0.9)
    prop('metal_trash_can', (4.5, 0, 6.3), 0.2, 1500, 1, weight=0.6)
    prop('plastic_broom', (5.35, 0.02, 6.7), 0.3, 700, weight=0.7)
    prop('wooden_ladder_02', (5.5, 0, 3.6), 0.1, 1300, weight=0.7)

    # Segunda plaza: elevador de dos columnas y un coche bajo su funda.
    lift = mat('elevador', '#b8201a', 0.35)
    for x, s in ((6.55, 1), (10.35, -1)):
        box((x, 1.75, -0.2), (0.3, 3.5, 0.34), lift, 'utillaje', 0.7, 0.02)
        box((x + 0.13 * s, 1.75, -0.2), (0.06, 3.4, 0.16), ink, 'utillaje', 0.5)
        box((x, 0.02, -0.2), (0.75, 0.04, 0.8), lift, 'utillaje', 0.6)
        box((x + 0.24 * s, 0.35, -0.2), (0.2, 0.5, 0.3), ink, 'utillaje', 0.6, 0.015)
        for dz in (-0.75, 0.75):
            tube((x + 0.25 * s, 0.14, -0.2), (x + 0.95 * s, 0.14, -0.2 + dz), 0.05, lift, 'utillaje', 0.6, 8)
    box((8.45, 3.55, -0.2), (4.1, 0.16, 0.3), lift, 'utillaje', 0.5, 0.01)
    prop('covered_car', (8.45, 0, 0.3), 0, 7000, weight=0.8)
    for z, turn in ((-3.4, 0), (-5.6, 0)):
        prop('steel_frame_shelves_03', (X1 - 0.5, 0, z), -math.pi / 2, 1600, weight=0.8)
        for y in (0.32, 0.95, 1.55):
            for j in range(3):
                i = (j * 2 + round(y * 5) + round(-z)) % 4
                prop(('cardboard_box_01', 'plastic_crate_02', 'cardboard_box_01', 'plastic_jerrycan')[i], (X1 - 0.5, y, z - 0.7 + j * 0.65), 0.2 * j, 420, 0.95, weight=0.7)
    prop('industrial_storage_cart', (9.0, 0, zs + 0.9), 0.05, 2600, 0.9, weight=0.8)
    prop('small_lpg_tank', (7.0, 0, zs + 0.5), 0, 1100, weight=0.8)


# ── Luz y salida ──────────────────────────────────────────────────────────────
def cycles(samples, **more):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    c = sc.cycles
    c.samples, c.use_denoising, c.max_bounces, c.diffuse_bounces, c.glossy_bounces = samples, True, 7, 5, 3
    c.sample_clamp_indirect, c.caustics_reflective, c.caustics_refractive = 4, False, False
    c.use_adaptive_sampling = True
    sc.view_settings.view_transform = 'AgX'
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = int(os.environ.get('HILOS', 4))
    return sc


def preview():
    sc = cycles(int(os.environ.get('MUESTRAS', 40)))
    sc.render.resolution_x, sc.render.resolution_y = 1100, 560
    views = {'frente': ((3.2, 1.6, 5.2), (0, 0.9, -1)), 'fondo': ((-3.0, 1.5, -5.0), (0.5, 0.9, 2)), 'lado': ((6, 1.7, 0.5), (-2, 1.0, 0)), 'otro': ((-5.6, 1.9, 0.6), (3, 1, -1))}
    for name in (os.environ.get('VISTAS') or 'frente,fondo,lado,otro').split(','):
        e, t = views[name]
        cam = bpy.data.cameras.new('c')
        cam.sensor_width, cam.lens, cam.clip_start = 36, 22, 0.05
        o = bpy.data.objects.new('c', cam)
        sc.collection.objects.link(o)
        o.location = at(*e)
        o.rotation_euler = (at(*t) - at(*e)).to_track_quat('-Z', 'Y').to_euler()
        sc.camera = o
        sc.render.filepath = str(WORK / f'vista-{name}.png')
        bpy.ops.render.render(write_still=True)


def shelves(me, gap=2.5):
    """Coloca las islas por estantes, de la más alta a la más baja, al mayor tamaño que quepa."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    n = len(me.loops)
    uv, vi = np.empty(n * 2, np.float32), np.empty(n, np.int32)
    layer = me.uv_layers['luz'].uv
    layer.foreach_get('vector', uv)
    me.loops.foreach_get('vertex_index', vi)
    uv = uv.reshape(-1, 2).astype(float)
    _, node = np.unique(np.column_stack([vi, (uv * 1e5).round()]), axis=0, return_inverse=True)
    node = node.reshape(-1)
    # Cada cara une sus esquinas; las que comparten esquina y lámina son la misma isla.
    first = np.repeat([p.loop_start for p in me.polygons], [p.loop_total for p in me.polygons])
    count, part = connected_components(coo_matrix((np.ones(n), (node, node[first])), shape=(node.max() + 1,) * 2), directed=False)
    who = part[node]
    lo, hi = np.full((count, 2), 1e9), np.full((count, 2), -1e9)
    np.minimum.at(lo, who, uv)
    np.maximum.at(hi, who, uv)
    size = hi - lo
    tall = size[:, 1] > size[:, 0]
    local = uv - lo[who]
    local[tall[who]] = local[tall[who]][:, ::-1] * [1, -1] + np.column_stack([np.zeros(tall[who].sum()), size[who][tall[who]][:, 0]])
    size[tall] = size[tall][:, ::-1]
    order, pad = np.argsort(-size[:, 1]), gap / SIZE

    def lay(k):
        at, x, y, row = np.zeros((count, 2)), 0.0, 0.0, 0.0
        for i in order:
            w, h = size[i] * k + pad
            if w > 1:
                return None
            if x + w > 1:
                x, y, row = 0.0, y + row, 0.0
            if y + h > 1:
                return None
            at[i] = x, y
            x, row = x + w, max(row, h)
        return at
    low, high = 0.0, 1 / size[:, 0].max()
    for _ in range(18):
        mid = (low + high) / 2
        low, high = (mid, high) if lay(mid) is not None else (low, mid)
    out = local * low + lay(low)[who] + pad / 2
    layer.foreach_set('vector', out.astype(np.float32).ravel())
    print(f'{count} islas, {(size.prod(1) * low * low).sum() * 100:.0f} % de la lámina, {low * SIZE * 0.01:.0f} píxeles por metro', flush=True)


def gather(group):
    """Une las piezas de una lámina y reparte su superficie: cada una, con sus píxeles por metro."""
    obs = GROUPS[group]
    for o in obs:
        if o.data.users > 1:
            o.data = o.data.copy()
        o.data.transform(o.matrix_world)
        if o.matrix_world.determinant() < 0:
            o.data.flip_normals()
        o.matrix_world = Matrix()
        o.data.uv_layers.new(name='luz')
        o.data.uv_layers.active = o.data.uv_layers['luz']
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        flat = [o for o in obs if len(o.data.polygons) > 1]
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60 if group == 'sala' else 84), island_margin=0, correct_aspect=False, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode='OBJECT')
        for o in obs:
            me = o.data
            uv = np.empty(len(me.loops) * 2, np.float32)
            layer = me.uv_layers['luz'].uv
            layer.foreach_get('vector', uv)
            uv = uv.reshape(-1, 2)
            me.calc_loop_triangles()
            t = np.array([x.loops[:] for x in me.loop_triangles])
            e, f = uv[t[:, 1]] - uv[t[:, 0]], uv[t[:, 2]] - uv[t[:, 0]]
            flat = np.abs(e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]).sum() / 2
            real = sum(x.area for x in me.loop_triangles)
            uv *= math.sqrt(real / max(flat, 1e-12)) * o['peso'] * 0.01
            layer.foreach_set('vector', uv.ravel())
        bpy.ops.object.join()
        shelves(bpy.context.view_layer.objects.active.data)
    else:
        o = obs[0]
        for a, b in zip(o.data.uv_layers['luz'].uv, o.data.uv_layers['UVMap'].uv):
            a.vector = b.vector
    o = bpy.context.view_layer.objects.active
    o.name = group
    return o


def cook(o, kind, samples, size=SIZE, **extra):
    """Hornea `o` en una imagen de coma flotante y le quita el grano."""
    sc = cycles(samples)
    im = bpy.data.images.new(f'{o.name}-{kind}', size, size, alpha=True, float_buffer=True)
    im.generated_color = (0, 0, 0, 0)
    nodes = []
    for m in o.data.materials:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = im
        m.node_tree.nodes.active = t
        nodes.append((m, t))
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    o.data.uv_layers.active = o.data.uv_layers['luz']
    bpy.ops.object.bake(type=kind, margin=0, use_clear=True, uv_layer='luz', **extra)
    for m, t in nodes:
        m.node_tree.nodes.remove(t)
    a = np.empty(size * size * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(size, size, 4)[::-1]


def spread(a, rounds=24):
    """Rellena lo vacío con lo de al lado, para que los bordes no cojan negro al alejarse."""
    c, w = a[..., :3].copy(), (a[..., 3] > 0.5).astype(np.float32)
    c *= w[..., None]
    for _ in range(rounds):
        s, k = np.zeros_like(c), np.zeros_like(w)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            s += np.roll(c, (dy, dx), (0, 1)) * np.roll(w, (dy, dx), (0, 1))[..., None]
            k += np.roll(w, (dy, dx), (0, 1))
        new = (w == 0) & (k > 0)
        c[new] = s[new] / k[new][:, None]
        w[new] = 1
    c[w == 0] = c[w > 0].mean(0)
    return c


def denoise(a):
    """Quita el grano con el filtro de Cycles: fotografía la lámina de frente, píxel a píxel."""
    h, w = a.shape[:2]
    im = bpy.data.images.new('ruido', w, h, float_buffer=True)
    im.pixels.foreach_set(np.dstack([a, np.ones((h, w), np.float32)])[::-1].astype(np.float32).ravel())
    im.update()
    clean = bpy.data.scenes.new('limpia')
    me = bpy.data.meshes.new('lamina')
    me.from_pydata([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)], [], [[0, 1, 2, 3]])
    me.uv_layers.new()
    for d, uv in zip(me.uv_layers[0].uv, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        d.vector = uv
    m = bpy.data.materials.new('lamina')
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    t, e, o = n.new('ShaderNodeTexImage'), n.new('ShaderNodeEmission'), n.new('ShaderNodeOutputMaterial')
    t.image, t.interpolation = im, 'Closest'
    l.new(t.outputs[0], e.inputs[0])
    l.new(e.outputs[0], o.inputs[0])
    me.materials.append(m)
    clean.collection.objects.link(bpy.data.objects.new('lamina', me))
    cam = bpy.data.cameras.new('lamina')
    cam.type, cam.ortho_scale = 'ORTHO', 2
    clean.camera = bpy.data.objects.new('camara', cam)
    clean.camera.location = (0, 0, 3)
    clean.collection.objects.link(clean.camera)
    clean.render.engine = 'CYCLES'
    clean.cycles.samples, clean.cycles.use_denoising, clean.cycles.denoising_input_passes = 1, True, 'RGB'
    clean.cycles.pixel_filter_type, clean.cycles.use_adaptive_sampling = 'BOX', False
    clean.cycles.filter_width = 0.01
    clean.render.resolution_x, clean.render.resolution_y, clean.render.resolution_percentage = w, h, 100
    clean.render.image_settings.file_format, clean.render.image_settings.color_depth = 'OPEN_EXR', '16'
    clean.render.filepath = str(WORK / f'limpia-{os.getpid()}.exr')
    bpy.ops.render.render(write_still=True, scene=clean.name)
    got = bpy.data.images.load(clean.render.filepath, check_existing=False)
    b = np.empty(w * h * 4, np.float32)
    got.pixels.foreach_get(b)
    for x in (im, got):
        bpy.data.images.remove(x)
    bpy.data.scenes.remove(clean)
    return b.reshape(h, w, 4)[::-1, :, :3]


def encode(a, top):
    """Luz lineal de 0 a `top` en ocho bits, con la curva de sRGB."""
    v = np.clip(a / top, 0, 1)
    v = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(np.maximum(v, 1e-9), 1 / 2.4) - 0.055)
    dither = np.random.default_rng(1).random(v.shape[:2])[..., None] - 0.5
    return Image.fromarray(np.clip(v * 255 + dither + 0.5, 0, 255).astype(np.uint8))


def save(im, name, light=1024, quality=86):
    (OUT / 'hd').mkdir(parents=True, exist_ok=True)
    im.save(OUT / 'hd' / f'{name}.webp', quality=quality, method=6)
    im.resize((light, light), Image.LANCZOS).save(OUT / f'{name}.webp', quality=quality - 4, method=6)
    print(name, (OUT / 'hd' / f'{name}.webp').stat().st_size // 1024, 'KB y', (OUT / f'{name}.webp').stat().st_size // 1024, 'KB', flush=True)


TOP_LIGHT = 2.5


def bake():
    """Lámina de luz de cada grupo. Con LAMINA se hace solo una: así se reparten en varios procesos."""
    pick = os.environ.get('LAMINA', 'suelo,sala,utillaje').split(',')
    for name, o in {g: gather(g) for g in GROUPS}.items():
        export(name, o)
        if name not in pick:
            continue
        # Del suelo se guarda solo lo mate: su brillo lo pone el juego, que sabe desde dónde se mira.
        if name == 'suelo':
            a = cook(o, 'DIFFUSE', SAMPLES, pass_filter={'DIRECT', 'INDIRECT', 'COLOR'})
        else:
            a = cook(o, 'COMBINED', SAMPLES)
        np.save(WORK / f'{name}.npy', a)
        save(encode(denoise(spread(a)), TOP_LIGHT), name, 1024)


def surroundings():
    """Lo que el coche tiene alrededor, a la altura de sus puertas, para que lo refleje."""
    sc = cycles(SAMPLES)
    sc.render.resolution_x, sc.render.resolution_y = 1024, 512
    cam = bpy.data.cameras.new('c')
    cam.type, cam.panorama_type = 'PANO', 'EQUIRECTANGULAR'
    o = bpy.data.objects.new('c', cam)
    sc.collection.objects.link(o)
    o.location = at(0, 0.8, 0)
    o.rotation_euler = Vector((1, 0, 0)).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = o
    sc.render.image_settings.file_format = 'OPEN_EXR'
    sc.render.filepath = str(WORK / 'entorno.exr')
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(sc.render.filepath)
    a = np.empty(1024 * 512 * 4, np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(512, 1024, 4)[::-1, :, :3]
    print('entorno: media', a.mean((0, 1)), 'máximo', a.max())
    # Raíz cuadrada sobre 24: los tubos caben enteros y las sombras no se escalonan.
    Image.fromarray((np.sqrt(np.clip(a / 24, 0, 1)) * 255 + 0.5).astype(np.uint8)).save(OUT / 'entorno.webp', quality=90, method=6)


def bundle():
    """Junta las mallas en un solo archivo, comprimidas con meshopt."""
    import meshoptimizer as mo
    mo.encode_vertex_version(0)
    data, index = bytearray(), {'luz': TOP_LIGHT, 'mallas': {}}
    for name in GROUPS:
        z = np.load(WORK / f'{name}-malla.npz')
        row, tris = z['row'], z['tris'].astype(np.uint32).ravel()
        remap = np.zeros(len(row), np.uint32)
        tris = np.ascontiguousarray(tris)
        cached = np.zeros_like(tris)
        mo.optimize_vertex_cache(cached, tris, len(tris), len(row))
        out = np.zeros_like(row)
        mo.optimize_vertex_fetch(out, cached, row, len(tris), len(row), row.shape[1])
        v, t = bytes(mo.encode_vertex_buffer(out, len(out), row.shape[1])), bytes(mo.encode_index_buffer(cached, len(cached), len(out)))
        index['mallas'][name] = {'desde': [round(float(x), 4) for x in z['lo']], 'lado': round(float(z['size']), 4), 'vertices': [len(data), len(v), len(out)], 'caras': [len(data) + len(v), len(t), len(cached)]}
        data += v + t
    (OUT / 'nave.bin').write_bytes(data)
    (OUT / 'nave.json').write_text(json.dumps(index, separators=(',', ':')))
    print('nave.bin', len(data) // 1024, 'KB')


def export(name, o):
    """Posición, normal y lámina, cuantizadas; los triángulos, tal cual."""
    me = o.data
    me.calc_loop_triangles()
    n = len(me.loops)
    get = lambda src, prop, k: (lambda a: (src.foreach_get(prop, a), a.reshape(-1, k))[1])(np.empty(n * k, np.float32))
    nor, uv = get(me.corner_normals, 'vector', 3), get(me.uv_layers['luz'].uv, 'vector', 2)
    vi = np.empty(n, np.int32)
    me.loops.foreach_get('vertex_index', vi)
    pos = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', pos)
    pos = pos.reshape(-1, 3)[vi]
    pos, nor = np.stack([pos[:, 0], pos[:, 2], -pos[:, 1]], 1), np.stack([nor[:, 0], nor[:, 2], -nor[:, 1]], 1)
    lo, hi = pos.min(0), pos.max(0)
    size = float((hi - lo).max())
    q = np.zeros((n, 4), np.uint16)
    q[:, :3] = ((pos - lo) / size * 65535).round()
    t = (np.clip(np.stack([uv[:, 0], 1 - uv[:, 1]], 1), 0, 1) * 65535).round().astype(np.uint16)
    s = np.zeros((n, 4), np.int8)
    s[:, :3] = (nor * 127).round()
    row = np.concatenate([q.view(np.uint8).reshape(n, 8), t.view(np.uint8).reshape(n, 4), s.view(np.uint8).reshape(n, 4)], 1)
    row, back = np.unique(row, axis=0, return_inverse=True)
    tris = back.reshape(-1)[np.array([x.loops[:] for x in me.loop_triangles])]
    np.savez(WORK / f'{name}-malla.npz', row=row, tris=tris, lo=lo, size=size)
    print(name, len(row), 'vértices', len(tris), 'triángulos', flush=True)


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if JOBS != ['junta']:
        room()
        equipment()
    for job in JOBS:
        {'vista': preview, 'hornea': bake, 'entorno': surroundings, 'junta': bundle}[job]()
