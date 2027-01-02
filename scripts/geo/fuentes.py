"""Descarga y lectura de las fuentes abiertas, por isla."""
import concurrent.futures as cf
import heapq, math, os, sys, urllib.request
from collections import defaultdict

import numpy as np
import pyarrow as pa, pyarrow.compute as pc, pyarrow.fs as pafs, pyarrow.parquet as pq
import rasterio
from rasterio.enums import Resampling
from rasterio.warp import transform as warp
from shapely import wkb

RELEASE = 'overturemaps-us-west-2/release/2026-12-16.0'
TCI = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/{z}/R/{t}/{y}/{m}/{s}/TCI.tif'
DEM = 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_{n}_00_{w}_00_DEM/Copernicus_DSM_COG_10_{n}_00_{w}_00_DEM.tif'
CA = os.environ.get('SSL_CERT_FILE') or ('/root/.ccr/ca-bundle.crt' if os.path.exists('/root/.ccr/ca-bundle.crt') else None)
M_LAT = 110_900.0

# caja: O, S, E, N. Escenas de Sentinel-2 elegidas por su nubosidad casi nula.
ISLAS = {
    'gran-canaria': dict(caja=(-15.85, 27.72, -15.33, 28.20), lat=28.03, dem=['N28_W016', 'N27_W016'],
                         escenas=['S2A_28RDS_20260715_1_L2A', 'S2A_28RDR_20260804_1_L2A', 'S2B_28RDR_20260903_0_L2A'], lejos='tenerife'),
    'tenerife': dict(caja=(-16.95, 27.98, -16.10, 28.60), lat=28.29, dem=['N28_W017', 'N27_W017'],
                     escenas=['S2A_28RCS_20260903_0_L2A'], lejos=None),
    'la-palma': dict(caja=(-18.02, 28.44, -17.71, 28.87), lat=28.65, dem=['N28_W018', 'N28_W019'],
                     escenas=['S2A_28RBS_20260807_1_L2A'], lejos='tenerife'),
    'lanzarote': dict(caja=(-13.90, 28.82, -13.40, 29.26), lat=29.06, dem=['N28_W014', 'N29_W014'],
                      escenas=['S2A_28RFT_20260403_0_L2A', 'S2A_28RFS_20260403_0_L2A'], lejos=None),
    'fuerteventura': dict(caja=(-14.53, 28.03, -13.80, 28.77), lat=28.40, dem=['N28_W014', 'N28_W015'],
                          escenas=['S2A_28RES_20260930_0_L2A', 'S2A_28RFS_20260930_0_L2A'], lejos=None),
    'la-gomera': dict(caja=(-17.37, 27.99, -17.07, 28.24), lat=28.12, dem=['N28_W018', 'N27_W018'],
                      escenas=['S2A_28RBS_20260903_0_L2A', 'S2A_28RBR_20260903_0_L2A'], lejos='tenerife'),
    # Casi toda la isla cae en el huso 27.
    'el-hierro': dict(caja=(-18.18, 27.62, -17.86, 27.87), lat=27.74, dem=['N27_W018', 'N27_W019'],
                      escenas=['S2A_27RYL_20260708_1_L2A', 'S2A_27RYL_20250921_0_L2A'], lejos=None, nubes=True),
}


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def download(url, path):
    if not os.path.exists(path):
        log('descargando', url)
        urllib.request.urlretrieve(url, path + '.tmp')
        os.replace(path + '.tmp', path)
    return path


def overture(work, isla, theme, typ, cols):
    path = f'{work}/{isla}-{typ}.parquet'
    if os.path.exists(path):
        return pq.read_table(path).to_pylist()
    W, S, E, N = ISLAS[isla]['caja']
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
    log(isla, typ, t.num_rows)
    return t.to_pylist()


WEIGHT = {'primary': 1, 'secondary': 1.05, 'tertiary': 1.15, 'unclassified': 1.6, 'residential': 1.8, 'unknown': 2.5,
          'living_street': 2.5, 'service': 4, 'trunk': 12}  # nunca por autovía si hay carretera


class Red:
    """Grafo de carreteras de una isla."""

    def __init__(self, work, isla, dem):
        self.isla = isla
        self.m_lon = M_LAT * math.cos(math.radians(ISLAS[isla]['lat']))
        self.graph = defaultdict(list)
        self.refs = defaultdict(list)
        for r in overture(work, isla, 'transportation', 'segment', ['geometry', 'subtype', 'class', 'names', 'routes']):
            if r['subtype'] != 'road' or r['class'] not in WEIGHT:
                continue
            c = [(round(x, 7), round(y, 7)) for x, y in wkb.loads(r['geometry']).coords]
            refs = {x['ref'] for x in (r['routes'] or []) if x.get('ref')}
            for ref in refs:
                self.refs[ref].append(c)
            for a, b, steep in zip(c, c[1:], self.steepness(c, dem)):
                w = WEIGHT[r['class']] * self.dist(a, b) * steep
                self.graph[a].append((b, w, refs, r['class']))
                self.graph[b].append((a, w, refs, r['class']))

    def steepness(self, c, dem):
        """
        Penalización por pendiente sostenida: un tramo de rally sube por la carretera
        con curvas, no por el atajo del 25 % que une los mismos dos puntos.
        """
        s = np.concatenate([[0], np.cumsum([self.dist(a, b) for a, b in zip(c, c[1:])])])
        if s[-1] < 60:
            return [1.0] * (len(c) - 1)
        xy = np.array(c)
        t = np.arange(0, s[-1], 10.0)
        h = dem(np.interp(t, s, xy[:, 0]), np.interp(t, s, xy[:, 1]))
        half = max(3, min(10, len(t) // 3))
        i = np.arange(len(t))
        lo, hi = np.maximum(i - half, 0), np.minimum(i + half, len(t) - 1)
        slope = np.abs(h[hi] - h[lo]) / np.maximum((hi - lo) * 10.0, 1)
        mid = np.interp((s[:-1] + s[1:]) / 2, t, slope)
        return 1 + np.clip((mid - 0.11) * 25, 0, 5)

    def dist(self, a, b):
        return math.hypot((a[0] - b[0]) * self.m_lon, (a[1] - b[1]) * M_LAT)

    def snap(self, p, ref=None):
        """Nodo más cercano; con `ref`, solo de esa carretera."""
        pool = [q for c in self.refs[ref] for q in c] if ref else [n for n, e in self.graph.items() if any(x[3] not in ('service', 'unknown') for x in e)]
        return min(pool, key=lambda n: self.dist(n, p))

    def path(self, start, end, prefer=()):
        best, prev, queue = {start: 0}, {}, [(0, start)]
        while queue:
            d, u = heapq.heappop(queue)
            if u == end:
                break
            if d > best.get(u, 1e18):
                continue
            for v, w, refs, _ in self.graph[u]:
                if prefer and not refs & set(prefer):
                    w *= 3
                if d + w < best.get(v, 1e18):
                    best[v], prev[v] = d + w, u
                    heapq.heappush(queue, (d + w, v))
        out = [end]
        while out[-1] != start:
            out.append(prev[out[-1]])
        return out[::-1]

    def route(self, via, prefer=()):
        """Recorrido por los puntos de paso: [lon, lat] o [lon, lat, 'GC-21']."""
        nodes = [self.snap(p[:2], p[2] if len(p) > 2 else None) for p in via]
        out = [nodes[0]]
        for a, b in zip(nodes, nodes[1:]):
            for q in self.path(a, b, prefer)[1:]:
                # Un punto de paso fuera de la carretera no debe obligar a ir y volver.
                if len(out) > 1 and out[-2] == q:
                    out.pop()
                else:
                    out.append(q)
        return out

    def length(self, pts):
        return sum(self.dist(a, b) for a, b in zip(pts, pts[1:]))


class Dem:
    def __init__(self, work, tiles):
        self.tiles = []
        for t in tiles:
            n, w = t.split('_')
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


class Satelite:
    """Mosaico de escenas; donde ninguna cubre se rellena con color de mar. Con `nubes`, donde dos se pisan manda la más oscura: la que no tiene nube."""

    def __init__(self, scenes, nubes=False):
        self.nubes = nubes
        self.env = rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', **({'CURL_CA_BUNDLE': CA} if CA else {}))
        self.env.__enter__()
        self.src = []
        for s in scenes:
            _, t, d, *_ = s.split('_')
            self.src.append(rasterio.open('/vsicurl/' + TCI.format(z=t[:2], t=t[3:], y=d[:4], m=int(d[4:6]), s=s)))

    def __call__(self, lon, lat):
        out = np.zeros((*lon.shape, 3), np.float32)
        for src in self.src:
            if self.nubes:
                img = self.sample(src, lon, lat)
                a, b = out.sum(-1), img.sum(-1)
                out = np.where(((a < 3) | ((b >= 3) & (b < a)))[..., None], img, out)
                continue
            hole = out.sum(-1) < 3
            if hole.any():
                out = np.where(hole[..., None], self.sample(src, lon, lat), out)
        out[out.sum(-1) < 3] = (12, 34, 52)
        return out

    @staticmethod
    def sample(src, lon, lat):
        xs, ys = warp('EPSG:4326', src.crs, lon.ravel().tolist(), lat.ravel().tolist())
        xs, ys = np.array(xs), np.array(ys)
        inv = ~src.transform
        col, row = inv.a * xs + inv.b * ys + inv.c, inv.d * xs + inv.e * ys + inv.f
        outside = (col < 0) | (col >= src.width) | (row < 0) | (row >= src.height)
        if outside.all():
            return np.zeros((*lon.shape, 3), np.float32)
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
        out[:, outside] = 0
        return out.T.reshape(*lon.shape, 3).astype(np.float32)
