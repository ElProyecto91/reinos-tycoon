"""Descarga de datos públicos gratuitos (sin API key) y modo muestra para pruebas."""
from __future__ import annotations

import hashlib
import json
import urllib.request
from dataclasses import dataclass, field
from datetime import date

from .config import CACHE, FIXTURES


class DataError(RuntimeError):
    pass


@dataclass
class Series:
    id: str
    label: str
    unit: str
    source: str
    points: list  # [(x, valor)] con x = año (int) o fecha ISO (str)
    kind: str = "generic"
    is_sample: bool = False

    @property
    def xs(self):
        return [p[0] for p in self.points]

    @property
    def ys(self):
        return [p[1] for p in self.points]

    @property
    def years(self) -> set[int]:
        out = set()
        for x, _ in self.points:
            out.add(x if isinstance(x, int) else date.fromisoformat(x).year)
        return out


def parse_worldbank(payload, spec) -> list:
    if not isinstance(payload, list) or len(payload) < 2 or payload[1] is None:
        raise DataError("Respuesta inesperada del Banco Mundial")
    pts = [(int(r["date"]), float(r["value"])) for r in payload[1] if r.get("value") is not None]
    pts = [p for p in pts if spec["start"] <= p[0] <= spec["end"]]
    return sorted(pts)


def parse_frankfurter(payload, spec) -> list:
    rates = payload.get("rates")
    if not rates:
        raise DataError("Respuesta inesperada de Frankfurter")
    cur = spec["to"]
    return sorted((d, float(v[cur])) for d, v in rates.items() if cur in v)


PROVIDERS = {
    "worldbank": {
        "source": "Banco Mundial",
        "url": lambda s: (f"https://api.worldbank.org/v2/country/{s['country']}/indicator/"
                          f"{s['indicator']}?format=json&per_page=200&date={s['start']}:{s['end']}"),
        "parse": parse_worldbank,
    },
    "frankfurter": {
        "source": "Banco Central Europeo (vía Frankfurter)",
        "url": lambda s: (f"https://api.frankfurter.app/{s['start']}-01-01..{s['end']}-12-31"
                          f"?from={s['from']}&to={s['to']}"),
        "parse": parse_frankfurter,
    },
}


def _http_json(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": "finpipe/0.1"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except Exception as e:  # red, DNS, proxy...
        raise DataError(f"No se pudo descargar {url}: {e}") from e


def fetch(spec: dict, sample: bool = False) -> Series:
    prov = PROVIDERS.get(spec["provider"])
    if not prov:
        raise DataError(f"Proveedor desconocido: {spec['provider']}")
    if sample:
        path = FIXTURES / f"{spec['id']}.json"
        if not path.exists():
            raise DataError(f"No hay muestra {path}")
        payload = json.loads(path.read_text(encoding="utf-8"))
    else:
        url = prov["url"](spec)
        CACHE.mkdir(exist_ok=True)
        cache = CACHE / (hashlib.sha1(url.encode()).hexdigest()[:16] + ".json")
        if cache.exists():
            payload = json.loads(cache.read_text(encoding="utf-8"))
        else:
            payload = _http_json(url)
            cache.write_text(json.dumps(payload), encoding="utf-8")
    points = prov["parse"](payload, spec)
    if len(points) < 3:
        raise DataError(f"Muy pocos datos para {spec['id']} ({len(points)})")
    return Series(
        id=spec["id"], label=spec["label"], unit=spec.get("unit", ""),
        source=prov["source"], points=points, kind=spec.get("kind", "generic"),
        is_sample=sample,
    )
