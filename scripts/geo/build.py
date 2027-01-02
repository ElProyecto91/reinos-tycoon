#!/usr/bin/env python3
"""Genera los datos reales de los tramos a partir de fuentes abiertas.

  Carretera y edificios: Overture Maps (derivado de OpenStreetMap, ODbL).
  Relieve: Copernicus DEM GLO-30. Imagen: Copernicus Sentinel-2.

Los tramos se describen en src/data/stages/tramos.json: puntos de paso, metros
que se descartan antes de la salida (`desde`), longitud y ambiente.

Uso:  pip install pyarrow rasterio numpy shapely pillow
      python build.py <carpeta_de_descargas> [id de tramo ...]
Lo descargado no se versiona; solo lo que se escribe en public/stages.
"""
import json, math, os, sys
from collections import defaultdict

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter
from shapely import wkb

from fuentes import ISLAS, M_LAT, Dem, Red, Satelite, log, overture

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = f'{ROOT}/public/stages'
RUN_IN, RUN_OUT = 30.0, 110.0
# Relieve lejano: separación de la malla en metros y lado de la imagen.
FONDO = {'gran-canaria': (220.0, 1024), 'tenerife': (330.0, 1024), 'la-palma': (200.0, 896), 'lanzarote': (220.0, 896),
         'fuerteventura': (330.0, 1024), 'la-gomera': (180.0, 896), 'el-hierro': (180.0, 896)}
LEJOS = {'tenerife': 650.0}


def resample(pts, step):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    s = np.arange(0, d[-1], step)
    return np.stack([np.interp(s, d, pts[:, 0]), np.interp(s, d, pts[:, 1])], 1), s


def gauss(a, sigma):
    r = int(3 * sigma) + 1
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    return np.convolve(np.pad(a, r, mode='edge'), k, 'valid')


def save_jpg(rgb, path, quality=84):
    im = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    im = ImageEnhance.Color(im).enhance(0.93)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
    im.save(path, quality=quality)


def malla(caja, res, lat):
    """Rejilla lon/lat de una isla, igual para todos sus tramos."""
    w, s, e, n = caja
    cols = int((e - w) * M_LAT * math.cos(math.radians(lat)) / res) + 1
    rows = int((n - s) * M_LAT / res) + 1
    return cols, rows


class Isla:
    def __init__(self, work, name):
        self.name, self.cfg = name, ISLAS[name]
        log('isla', name)
        self.dem = Dem(work, self.cfg['dem'])
        self.red = Red(work, name, self.dem)
        self.sat = Satelite(self.cfg['escenas'], self.cfg.get('nubes', False))
        self.buildings = overture(work, name, 'buildings', 'building', ['geometry', 'height', 'num_floors'])
        self.fondo(work)

    def fondo(self, work):
        """Isla completa y, si la hay, la isla vecina que se ve en el horizonte."""
        os.makedirs(f'{OUT}/islas', exist_ok=True)
        res, tex = FONDO[self.name]
        w, s, e, n = self.cfg['caja']
        cols, rows = malla(self.cfg['caja'], res, self.cfg['lat'])
        lon, lat = np.meshgrid(np.linspace(w, e, cols), np.linspace(n, s, rows))
        np.round(self.dem(lon, lat) * 10).astype('<i2').tofile(f'{OUT}/islas/{self.name}.bin')
        lon, lat = np.meshgrid(np.linspace(w, e, tex), np.linspace(n, s, tex))
        save_jpg(self.sat(lon, lat), f'{OUT}/islas/{self.name}.jpg', 80)
        far = self.cfg['lejos']
        if far:
            c = ISLAS[far]
            cols, rows = malla(c['caja'], LEJOS[far], c['lat'])
            w, s, e, n = c['caja']
            lon, lat = np.meshgrid(np.linspace(w, e, cols), np.linspace(n, s, rows))
            np.round(Dem(work, c['dem'])(lon, lat) * 10).astype('<i2').tofile(f'{OUT}/islas/{far}-lejos.bin')

    def rect(self, to_xz, name, res):
        w, s, e, n = ISLAS[name]['caja']
        cols, rows = malla(ISLAS[name]['caja'], res, ISLAS[name]['lat'])
        (ax, az), (bx, bz) = to_xz(w, n), to_xz(e, s)
        return dict(x0=round(float(ax)), z0=round(float(az)), x1=round(float(bx)), z1=round(float(bz)), cols=cols, rows=rows)


def open_corners(pts, radius):
    """Abre las curvas más cerradas que `radius` (cruces de la red); el resto del eje no se toca."""
    for _ in range(80):
        h = np.unwrap(np.arctan2(*np.diff(pts, axis=0).T))
        k = np.abs(np.gradient(np.convolve(h, np.ones(3) / 3, 'same')))
        k[:3] = k[-3:] = 0
        tight = np.concatenate([k > 1 / radius, [False]]).astype(float)
        if not tight.any():
            break
        w = np.clip(gauss(tight, 5) * 3, 0, 1)[:, None]
        soft = np.stack([gauss(pts[:, 0], 4), gauss(pts[:, 1], 4)], 1)
        pts, _s = resample(pts * (1 - w) + soft * w, 1.0)
    return pts


def open_hairpins(pts, radius=8.0, ring=9.5):
    """Horquillas con las ramas tan juntas que no cabe el giro: se abren en bulbo, como se ensanchan las de verdad."""
    for _ in range(40):
        h = np.unwrap(np.arctan2(*np.diff(pts, axis=0).T))
        k = np.abs(h[12:] - h[:-12]) / 12
        i = int(k.argmax())
        if k[i] <= 1 / radius:
            break
        # Centro del giro: la media de los puntos del vértice, hacia dentro de la curva.
        apex = pts[i:i + 13]
        inside = (apex[0] + apex[-1]) / 2 - apex[6]
        centre = apex[6] + inside / np.hypot(*inside) * ring * 0.9
        around = np.arange(max(1, i - 25), min(len(pts) - 1, i + 38))
        off = pts[around] - centre
        d = np.hypot(*off.T)
        push = np.maximum(0, ring - d) * 0.5
        pts = pts.copy()
        pts[around] += off / np.maximum(d, 1e-6)[:, None] * push[:, None]
        w = np.zeros(len(pts))
        w[around] = 1
        w = gauss(w, 6)[:, None]
        pts, _s = resample(pts * (1 - w) + np.stack([gauss(pts[:, 0], 2), gauss(pts[:, 1], 2)], 1) * w, 1.0)
    return pts


def limit_grade(y, step):
    """Rasante con pendiente máxima que menos se aparta del terreno: media de sus dos envolventes."""
    up, lo = y.copy(), y.copy()
    n = len(y)
    for order in (range(1, n), range(n - 2, -1, -1)):
        for i in order:
            j = i - 1 if order.step > 0 else i + 1
            up[i] = min(up[i], up[j] + step)
            lo[i] = max(lo[i], lo[j] - step)
    return (up + lo) / 2


def tramo(isla, cfg):
    out = f"{OUT}/{cfg['id']}"
    os.makedirs(out, exist_ok=True)
    amb, length = cfg['ambiente'], float(cfg['lengthM'])
    dem, m_lon = isla.dem, isla.red.m_lon

    route = np.array(isla.red.route(cfg['via']))
    lon0, lat0 = route[0]
    to_xz = lambda lon, lat: ((np.asarray(lon) - lon0) * m_lon, -(np.asarray(lat) - lat0) * M_LAT)
    to_ll = lambda x, z: (np.asarray(x) / m_lon + lon0, -np.asarray(z) / M_LAT + lat0)

    pts = np.stack(to_xz(route[:, 0], route[:, 1]), 1)
    fine, s = resample(pts, 1.0)
    fine = np.stack([gauss(fine[:, 0], 3.5), gauss(fine[:, 1], 3.5)], 1)
    fine = open_hairpins(open_corners(resample(fine, 1.0)[0], 9.5))
    fine, s = resample(fine, 1.0)
    # Al suavizar se pierden unos metros; se recorta el arranque antes que la longitud.
    start = min(cfg['desde'], s[-1] - length - RUN_OUT - 1)
    if start < RUN_IN:
        raise SystemExit(f"{cfg['id']}: la carretera mide {s[-1]:.0f} m y hacen falta {length + RUN_IN + RUN_OUT:.0f}")
    keep = (s >= start - RUN_IN) & (s <= start + length + RUN_OUT)
    road, s = resample(fine[keep], 2.0)

    y = dem(*to_ll(road[:, 0], road[:, 1])).astype(float)
    y = gauss(y, 22)  # 44 m: quita el ruido del modelo de superficie
    real = y
    y = gauss(limit_grade(y, 0.14 * 2), 6)
    print(f"  {cfg['id']}: rasante a {np.abs(y - real).max():.1f} m del terreno como mucho; {100 * (np.abs(y - real) > 8).mean():.1f} % a más de 8 m", flush=True)

    # Ventana cercana: el recorrido con 1,6 km de margen.
    x0, z0 = np.floor(road.min(0) - 1600)
    x1, z1 = np.ceil(road.max(0) + 1600)
    CELL = 20.0
    nx, nz = int((x1 - x0) / CELL) + 1, int((z1 - z0) / CELL) + 1
    gx, gz = np.meshgrid(x0 + np.arange(nx) * CELL, z0 + np.arange(nz) * CELL)
    np.round(dem(*to_ll(gx, gz)) * 10).astype('<i2').tofile(f'{out}/relieve.bin')

    TEX = max(9.0, max(x1 - x0, z1 - z0) / 2000)
    tw, th = int((x1 - x0) / TEX), int((z1 - z0) / TEX)
    mx, mz = np.meshgrid(x0 + (np.arange(tw) + 0.5) / tw * (x1 - x0), z0 + (np.arange(th) + 0.5) / th * (z1 - z0))
    near = isla.sat(*to_ll(mx, mz))
    save_jpg(near, f'{out}/satelite.jpg', 84)

    # Vegetación a partir del color del satélite (0 suelo, 1 matorral, 2 cultivo/pasto, 3 arbolado).
    r, g, b = near[..., 0], near[..., 1], near[..., 2]
    lum = (r + g + b) / 3
    veg = np.zeros(lum.shape, np.uint8)
    veg[(g > r * 0.86) & (lum < 105)] = 1
    veg[(g > r * 1.02) & (lum >= 62)] = 2
    veg[(g > r * 0.93) & (lum < 68)] = 3
    if amb['suelo'] == 'v':  # la lava es tan oscura como el bosque: solo cuenta lo que verdea
        veg[(veg == 3) & (g < r * 1.08)] = 0
    veg[(b > r * 1.12) & (b > g * 1.02)] = 0  # mar
    half = veg[: th // 2 * 2 : 2, : tw // 2 * 2 : 2]
    half.tofile(f'{out}/vegetacion.bin')

    # Edificios cerca de la carretera como rectángulos orientados.
    grid = defaultdict(list)
    for i, (px, pz) in enumerate(road):
        grid[(int(px // 100), int(pz // 100))].append(i)

    def road_dist(x, z, reach=4):
        best, at = 1e9, -1
        cx, cz = int(x // 100), int(z // 100)
        for i in range(cx - reach, cx + reach + 1):
            for j in range(cz - reach, cz + reach + 1):
                for k in grid.get((i, j), ()):
                    d = (road[k, 0] - x) ** 2 + (road[k, 1] - z) ** 2
                    if d < best:
                        best, at = d, k
        return math.sqrt(best), at

    houses, near_count = [], np.zeros(len(road))
    (wlon, wlat), (elon, elat) = to_ll(road[:, 0].min() - 400, road[:, 1].max() + 400), to_ll(road[:, 0].max() + 400, road[:, 1].min() - 400)
    for row in isla.buildings:
        box = row['bbox']
        if box['xmin'] > elon or box['xmax'] < wlon or box['ymin'] > elat or box['ymax'] < wlat:
            continue
        geom = wkb.loads(row['geometry'])
        c = geom.centroid
        x, z = to_xz(c.x, c.y)
        d, k = road_dist(float(x), float(z))
        if d > 380 or k < 0:
            continue
        rect = geom.minimum_rotated_rectangle
        if rect.geom_type != 'Polygon':
            continue
        q = np.array(rect.exterior.coords)[:4]
        qx, qz = to_xz(q[:, 0], q[:, 1])
        e1, e2 = (qx[1] - qx[0], qz[1] - qz[0]), (qx[2] - qx[1], qz[2] - qz[1])
        a, b_ = math.hypot(*e1), math.hypot(*e2)
        if a < 3 or b_ < 3 or a > 45 or b_ > 45:
            continue
        floors = row['num_floors'] or (1 if a * b_ < 70 else 2)
        h = row['height'] or floors * 3.0
        houses.append((d, [round(float(x), 1), round(float(z), 1), round(a, 1), round(b_, 1),
                           round(math.atan2(-e1[1], e1[0]), 3), round(float(min(h, 18)), 1)]))
        if d < 90:
            near_count[max(0, k - 40):k + 40] += 1
    # En las ciudades sobran: se conservan los más cercanos a la carretera.
    houses = [h for _, h in sorted(houses, key=lambda t: t[0])[:3200]]

    def veg_at(x, z):
        i = min(tw - 1, max(0, int((x - x0) / (x1 - x0) * tw)))
        j = min(th - 1, max(0, int((z - z0) / (z1 - z0) * th)))
        return veg[j, i]

    # Ambiente de cada tramo de 2 m.
    raw = []
    for k, (px, pz) in enumerate(road):
        around = [veg_at(px + dx, pz + dz) for dx in (-45, 0, 45) for dz in (-45, 0, 45)]
        trees, green = sum(v == 3 for v in around), sum(v > 0 for v in around)
        bosque = amb['alto'] if y[k] > amb['cota'] else amb['bajo']
        if near_count[k] >= 9:
            zone = 'u'
        elif trees >= 3 or (green >= 6 and bosque == 'l'):
            zone = bosque
        elif y[k] > amb['cumbre']:
            zone = 'c'
        else:
            zone = amb['suelo']
        raw.append({'m': 's' if amb['suelo'] != 'v' else 'v', 'h': 'h'}.get(zone, zone))
    zones = ''.join(max(set(w := raw[max(0, i - 40):i + 40]), key=w.count) for i in range(len(raw)))

    far = isla.cfg['lejos']
    meta = dict(
        stage=cfg['id'], origin=[float(lon0), float(lat0)], runIn=RUN_IN, length=length,
        road=[[round(float(px), 2), round(float(pz), 2), round(float(py), 2)] for (px, pz), py in zip(road, y)],
        zones=zones,
        relieve=dict(x0=float(x0), z0=float(z0), cell=CELL, cols=nx, rows=nz),
        satelite=dict(x0=float(x0), z0=float(z0), x1=float(x1), z1=float(z1)),
        vegetacion=dict(cols=int(half.shape[1]), rows=int(half.shape[0])),
        isla=isla.rect(to_xz, isla.name, FONDO[isla.name][0]),
        lejos=isla.rect(to_xz, far, LEJOS[far]) if far else None,
        fondo=dict(isla=isla.name, lejos=f'{far}-lejos' if far else None),
        edificios=houses,
    )
    json.dump(meta, open(f'{out}/tramo.json', 'w'), separators=(',', ':'))
    log(f"{cfg['id']:24}", len(road), 'muestras ·', len(houses), 'edificios ·', f'altitud {y.min():.0f}-{y.max():.0f} m ·',
        ' '.join(f'{z}{zones.count(z) * 100 // len(zones)}%' for z in sorted(set(zones))))
    lon, lat = to_ll(road[::60, 0], road[::60, 1])
    return [[round(float(a), 5), round(float(b), 5)] for a, b in zip(lon, lat)]


def main(work, ids):
    os.makedirs(work, exist_ok=True)
    stages = json.load(open(f'{ROOT}/src/data/stages/tramos.json'))
    path = f'{ROOT}/src/data/stages/trazados.json'
    lines = json.load(open(path)) if os.path.exists(path) else {}
    for name in ISLAS:
        todo = [t for t in stages if t['isla'] == name and (not ids or t['id'] in ids)]
        if todo:
            isla = Isla(work, name)
            for t in todo:
                lines[t['id']] = tramo(isla, t)
    order = {t['id']: lines[t['id']] for t in stages if t['id'] in lines}
    json.dump(order, open(path, 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
