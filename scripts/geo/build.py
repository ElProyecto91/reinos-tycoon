#!/usr/bin/env python3
"""Genera los datos reales de un tramo a partir de fuentes abiertas.

  Carretera y edificios: Overture Maps (derivado de OpenStreetMap, ODbL).
  Relieve: Copernicus DEM GLO-30. Imagen: Copernicus Sentinel-2.

Uso:  pip install pyarrow rasterio numpy shapely pillow
      python build.py <carpeta_de_descargas> <salida: public/stages>
Lo descargado no se versiona; solo lo que se escribe en la salida.
"""
import concurrent.futures as cf
import heapq, json, math, os, sys, urllib.request
from collections import defaultdict

import numpy as np
import pyarrow as pa, pyarrow.compute as pc, pyarrow.fs as pafs, pyarrow.parquet as pq
import rasterio
from PIL import Image, ImageEnhance, ImageFilter
from rasterio.enums import Resampling
from rasterio.warp import transform as warp
from shapely import wkb

RELEASE = 'overturemaps-us-west-2/release/2026-12-16.0'
SCENE = 'S2A_28RDS_20260715_1_L2A'
TCI = f'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/28/R/DS/2026/7/{SCENE}/TCI.tif'
DEM = 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_{n}_00_{w}_00_DEM/Copernicus_DSM_COG_10_{n}_00_{w}_00_DEM.tif'
CA = os.environ.get('SSL_CERT_FILE') or ('/root/.ccr/ca-bundle.crt' if os.path.exists('/root/.ccr/ca-bundle.crt') else None)

# Tramo: GC-21 entre Valleseco y Artenara (15,27 km según la organización).
STAGE = 'valleseco-artenara'
BBOX = (-15.70, 27.985, -15.545, 28.075)  # O, S, E, N
FROM_LL, TO_LL = (-15.5757, 28.0455), (-15.6462, 28.0204)
START_AT, LENGTH, RUN_IN, RUN_OUT = 1100.0, 15270.0, 30.0, 110.0

M_LAT = 110_900.0
M_LON = M_LAT * math.cos(math.radians(28.03))


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def download(url, path):
    if not os.path.exists(path):
        log('descargando', url)
        urllib.request.urlretrieve(url, path + '.tmp')
        os.replace(path + '.tmp', path)
    return path


# ------------------------------------------------------------------ Overture
def overture(work, theme, typ, cols):
    path = f'{work}/{typ}.parquet'
    if os.path.exists(path):
        return pq.read_table(path).to_pylist()
    W, S, E, N = BBOX
    kw = dict(anonymous=True, region='us-west-2', request_timeout=60, connect_timeout=30)
    if os.environ.get('HTTPS_PROXY'):
        kw['proxy_options'] = os.environ['HTTPS_PROXY']
    if CA:
        kw['tls_ca_file_path'] = CA
    s3 = pafs.S3FileSystem(**kw)
    files = [f.path for f in s3.get_file_info(pafs.FileSelector(f'{RELEASE}/theme={theme}/type={typ}/')) if f.path.endswith('.parquet')]

    def groups(p):
        md = pq.ParquetFile(s3.open_input_file(p)).metadata
        names = {md.schema.column(i).path: i for i in range(md.num_columns)}
        out = []
        for g in range(md.num_row_groups):
            st = lambda c: md.row_group(g).column(names[c]).statistics
            if st('bbox.xmin').min <= E and st('bbox.xmax').max >= W and st('bbox.ymin').min <= N and st('bbox.ymax').max >= S:
                out.append(g)
        return p, out

    with cf.ThreadPoolExecutor(16) as ex:
        hits = [(p, g) for p, g in ex.map(groups, files) if g]
    tables = []
    for p, gs in hits:
        f = pq.ParquetFile(s3.open_input_file(p), pre_buffer=True)
        for g in gs:
            t = f.read_row_group(g, columns=cols + ['bbox'])
            b = lambda k: pc.struct_field(t['bbox'], k)
            m = pc.and_(pc.and_(pc.less_equal(b('xmin'), E), pc.greater_equal(b('xmax'), W)),
                        pc.and_(pc.less_equal(b('ymin'), N), pc.greater_equal(b('ymax'), S)))
            tables.append(t.filter(m))
    t = pa.concat_tables(tables)
    pq.write_table(t, path)
    log(typ, t.num_rows)
    return t.to_pylist()


def find_route(segments):
    """Camino más corto priorizando la red principal."""
    weight = {'primary': 1, 'secondary': 1.05, 'tertiary': 1.5, 'unclassified': 2.5, 'residential': 2.5, 'unknown': 3, 'service': 4}
    graph = defaultdict(list)
    main = set()
    dist = lambda a, b: math.hypot((a[0] - b[0]) * M_LON, (a[1] - b[1]) * M_LAT)
    for r in segments:
        if r['subtype'] != 'road' or r['class'] not in weight:
            continue
        c = [(round(x, 7), round(y, 7)) for x, y in wkb.loads(r['geometry']).coords]
        for a, b in zip(c, c[1:]):
            w = weight[r['class']] * dist(a, b)
            graph[a].append((b, w))
            graph[b].append((a, w))
            if r['class'] in ('primary', 'secondary'):
                main.update((a, b))
    start = min(main, key=lambda n: dist(n, FROM_LL))
    end = min(main, key=lambda n: dist(n, TO_LL))
    best, prev, queue = {start: 0}, {}, [(0, start)]
    while queue:
        d, u = heapq.heappop(queue)
        if u == end:
            break
        for v, w in graph[u]:
            if d + w < best.get(v, 1e18):
                best[v], prev[v] = d + w, u
                heapq.heappush(queue, (d + w, v))
    path = [end]
    while path[-1] != start:
        path.append(prev[path[-1]])
    return path[::-1]


def resample(pts, step):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    s = np.arange(0, d[-1], step)
    return np.stack([np.interp(s, d, pts[:, 0]), np.interp(s, d, pts[:, 1])], 1), s


def gauss(a, sigma):
    r = int(3 * sigma) + 1
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    return np.convolve(np.pad(a, r, mode='edge'), k, 'valid')


class Dem:
    def __init__(self, work, tiles):
        self.tiles = []
        for n, w in tiles:
            with rasterio.open(download(DEM.format(n=n, w=w), f'{work}/dem_{n}_{w}.tif')) as src:
                self.tiles.append((src.read(1).astype(np.float32), src.transform, src.bounds))

    def __call__(self, lon, lat):
        lon, lat = np.asarray(lon, float), np.asarray(lat, float)
        out = np.zeros(lon.shape, np.float32)
        for a, t, b in self.tiles:
            m = (lon >= b.left) & (lon < b.right) & (lat > b.bottom) & (lat <= b.top)
            if not m.any():
                continue
            fx = np.clip((lon[m] - t.c) / t.a - 0.5, 0, a.shape[1] - 1.001)
            fy = np.clip((lat[m] - t.f) / t.e - 0.5, 0, a.shape[0] - 1.001)
            i, j = fx.astype(int), fy.astype(int)
            u, v = fx - i, fy - j
            out[m] = (a[j, i] * (1 - u) * (1 - v) + a[j, i + 1] * u * (1 - v)
                      + a[j + 1, i] * (1 - u) * v + a[j + 1, i + 1] * u * v)
        return out


def satellite(src, lon, lat):
    """Muestrea la imagen en una rejilla lon/lat (usa las vistas reducidas si conviene)."""
    xs, ys = warp('EPSG:4326', src.crs, lon.ravel().tolist(), lat.ravel().tolist())
    xs, ys = np.array(xs), np.array(ys)
    inv = ~src.transform
    col, row = inv.a * xs + inv.b * ys + inv.c, inv.d * xs + inv.e * ys + inv.f
    step = max(1.0, math.hypot(xs[1] - xs[0], ys[1] - ys[0]) / src.res[0])
    c0, c1 = max(0, int(col.min())), min(src.width, int(col.max()) + 2)
    r0, r1 = max(0, int(row.min())), min(src.height, int(row.max()) + 2)
    shape = (3, max(2, int((r1 - r0) / step)), max(2, int((c1 - c0) / step)))
    img = src.read(window=((r0, r1), (c0, c1)), out_shape=shape, resampling=Resampling.average)
    cx = np.clip((col - c0) / (c1 - c0) * shape[2] - 0.5, 0, shape[2] - 1.001)
    cy = np.clip((row - r0) / (r1 - r0) * shape[1] - 0.5, 0, shape[1] - 1.001)
    i, j = cx.astype(int), cy.astype(int)
    u, v = cx - i, cy - j
    out = (img[:, j, i] * (1 - u) * (1 - v) + img[:, j, i + 1] * u * (1 - v)
           + img[:, j + 1, i] * (1 - u) * v + img[:, j + 1, i + 1] * u * v)
    outside = (col < 0) | (col >= src.width) | (row < 0) | (row >= src.height)
    out[:, outside] = 0
    return out.T.reshape(*lon.shape, 3)


def save_jpg(rgb, path, quality=84):
    im = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    im = ImageEnhance.Color(im).enhance(0.93)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
    im.save(path, quality=quality)


def main(work, out_root):
    os.makedirs(work, exist_ok=True)
    out = f'{out_root}/{STAGE}'
    os.makedirs(out, exist_ok=True)

    segments = overture(work, 'transportation', 'segment', ['geometry', 'subtype', 'class', 'names'])
    buildings = overture(work, 'buildings', 'building', ['geometry', 'height', 'num_floors'])
    dem = Dem(work, [('N28', 'W016'), ('N27', 'W016'), ('N28', 'W017')])

    route = np.array(find_route(segments))
    lon0, lat0 = route[0]
    to_xz = lambda lon, lat: ((np.asarray(lon) - lon0) * M_LON, -(np.asarray(lat) - lat0) * M_LAT)
    to_ll = lambda x, z: (np.asarray(x) / M_LON + lon0, -np.asarray(z) / M_LAT + lat0)

    pts = np.stack(to_xz(route[:, 0], route[:, 1]), 1)
    fine, s = resample(pts, 1.0)
    fine = np.stack([gauss(fine[:, 0], 3.5), gauss(fine[:, 1], 3.5)], 1)
    fine, s = resample(fine, 1.0)
    keep = (s >= START_AT - RUN_IN) & (s <= START_AT + LENGTH + RUN_OUT)
    road, s = resample(fine[keep], 2.0)

    y = dem(*to_ll(road[:, 0], road[:, 1])).astype(float)
    y = gauss(y, 22)  # 44 m: quita el ruido del modelo de superficie
    for i in range(1, len(y)):  # pendiente máxima del 12 %
        y[i] = min(max(y[i], y[i - 1] - 0.24), y[i - 1] + 0.24)
    y = gauss(y, 6)

    # Ventana cercana: el recorrido con 1,6 km de margen.
    x0, z0 = np.floor(road.min(0) - 1600)
    x1, z1 = np.ceil(road.max(0) + 1600)
    CELL = 20.0
    nx, nz = int((x1 - x0) / CELL) + 1, int((z1 - z0) / CELL) + 1
    gx, gz = np.meshgrid(x0 + np.arange(nx) * CELL, z0 + np.arange(nz) * CELL)
    heights = dem(*to_ll(gx, gz))
    np.round(heights * 10).astype('<i2').tofile(f'{out}/relieve.bin')

    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', **({'CURL_CA_BUNDLE': CA} if CA else {})):
        with rasterio.open('/vsicurl/' + TCI) as src:
            TEX = 9.0
            tw, th = int((x1 - x0) / TEX), int((z1 - z0) / TEX)
            mx, mz = np.meshgrid(x0 + (np.arange(tw) + 0.5) / tw * (x1 - x0), z0 + (np.arange(th) + 0.5) / th * (z1 - z0))
            near = satellite(src, *to_ll(mx, mz))
            save_jpg(near, f'{out}/satelite.jpg', 86)

            # Horizonte: Gran Canaria entera y Tenerife (con el Teide).
            far = {}
            for name, (w, so, e, n), res, tex in (('isla', (-15.85, 27.72, -15.33, 28.20), 220.0, 1024),
                                                  ('tenerife', (-16.95, 27.99, -16.10, 28.60), 650.0, 384)):
                ax, az = to_xz(w, n)
                bx, bz = to_xz(e, so)
                cols, rows = int((bx - ax) / res) + 1, int((bz - az) / res) + 1
                fx, fz = np.meshgrid(np.linspace(ax, bx, cols), np.linspace(az, bz, rows))
                np.round(dem(*to_ll(fx, fz)) * 10).astype('<i2').tofile(f'{out}/{name}.bin')
                far[name] = dict(x0=float(ax), z0=float(az), x1=float(bx), z1=float(bz), cols=cols, rows=rows)
                if name == 'isla':
                    u, v = np.meshgrid(np.linspace(ax, bx, tex), np.linspace(az, bz, tex))
                    save_jpg(satellite(src, *to_ll(u, v)), f'{out}/isla.jpg', 80)

    # Vegetación a partir del color del satélite (0 suelo, 1 matorral, 2 cultivo/pasto, 3 arbolado).
    r, g, b = near[..., 0], near[..., 1], near[..., 2]
    lum = (r + g + b) / 3
    veg = np.zeros(lum.shape, np.uint8)
    veg[(g > r * 0.86) & (lum < 105)] = 1
    veg[(g > r * 1.02) & (lum >= 62)] = 2
    veg[(g > r * 0.93) & (lum < 68)] = 3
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

    houses = []
    near_count = np.zeros(len(road))
    for row in buildings:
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
        e1 = (qx[1] - qx[0], qz[1] - qz[0])
        e2 = (qx[2] - qx[1], qz[2] - qz[1])
        a, b_ = math.hypot(*e1), math.hypot(*e2)
        if a < 3 or b_ < 3 or a > 45 or b_ > 45:
            continue
        floors = row['num_floors'] or (1 if a * b_ < 70 else 2)
        h = row['height'] or floors * 3.0
        houses.append([round(float(x), 1), round(float(z), 1), round(a, 1), round(b_, 1),
                       round(math.atan2(-e1[1], e1[0]), 3), round(float(min(h, 12)), 1)])
        if d < 90:
            near_count[max(0, k - 40):k + 40] += 1

    def veg_at(x, z):
        i = min(tw - 1, max(0, int((x - x0) / (x1 - x0) * tw)))
        j = min(th - 1, max(0, int((z - z0) / (z1 - z0) * th)))
        return veg[j, i]

    # Ambiente de cada tramo de 2 m.
    raw = []
    for k, (px, pz) in enumerate(road):
        around = [veg_at(px + dx, pz + dz) for dx in (-45, 0, 45) for dz in (-45, 0, 45)]
        trees = sum(v == 3 for v in around)
        green = sum(v > 0 for v in around)
        lon, _ = to_ll(px, pz)
        if near_count[k] >= 9:
            zone = 'u'  # pueblo
        elif trees >= 3:
            zone = 'l' if lon > -15.598 else 'p'  # monteverde / pinar
        elif green >= 6 and lon > -15.598:
            zone = 'l'
        elif y[k] > 1250 or px < to_xz(-15.632, 28)[0]:
            zone = 'c'  # cumbre
        else:
            zone = 'r'  # roca
        raw.append(zone)
    zones = ''.join(max(set(w := raw[max(0, i - 40):i + 40]), key=w.count) for i in range(len(raw)))

    meta = dict(
        stage=STAGE, origin=[float(lon0), float(lat0)], runIn=RUN_IN, length=LENGTH,
        road=[[round(float(px), 2), round(float(pz), 2), round(float(py), 2)] for (px, pz), py in zip(road, y)],
        zones=zones,
        relieve=dict(x0=float(x0), z0=float(z0), cell=CELL, cols=nx, rows=nz),
        satelite=dict(x0=float(x0), z0=float(z0), x1=float(x1), z1=float(z1)),
        vegetacion=dict(cols=int(half.shape[1]), rows=int(half.shape[0])),
        isla=far['isla'], tenerife=far['tenerife'],
        edificios=houses,
    )
    json.dump(meta, open(f'{out}/tramo.json', 'w'), separators=(',', ':'))

    # Miniatura para el mapa de selección.
    Image.open(f'{out}/satelite.jpg').resize((900, int(900 * th / tw))).save(f'{out}/mapa.jpg', quality=80)
    log('carretera', len(road), 'muestras ·', len(houses), 'edificios ·', f'altitud {y.min():.0f}-{y.max():.0f} m')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
