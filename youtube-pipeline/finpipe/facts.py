"""Cifras calculadas por código. El LLM solo puede citar estas cifras (ver numcheck)."""
from __future__ import annotations

from dataclasses import dataclass

from .data import Series
from .util import fmt_es


@dataclass
class Fact:
    key: str
    value: float
    text: str   # cómo se muestra, p. ej. "8,4 %"
    desc: str


def _txt(v: float, unit: str, dec: int = 1) -> str:
    if unit == "%":
        return f"{fmt_es(v, dec)} %"
    if unit in ("€", "$"):
        return f"{fmt_es(v, dec)} {unit}"
    return fmt_es(v, 2 if abs(v) < 10 else dec)


def compute_facts(series: list[Series]) -> dict[str, Fact]:
    facts: dict[str, Fact] = {}

    def add(key, value, text, desc):
        facts[key] = Fact(key, float(value), text, desc)

    add("base_amount", 1000, "1.000 €", "Cantidad de ejemplo usada en los cálculos")
    for s in series:
        xs, ys, u = s.xs, s.ys, s.unit
        i_max = max(range(len(ys)), key=ys.__getitem__)
        i_min = min(range(len(ys)), key=ys.__getitem__)
        add(f"{s.id}_last", ys[-1], _txt(ys[-1], u), f"{s.label}: último dato ({xs[-1]})")
        add(f"{s.id}_first", ys[0], _txt(ys[0], u), f"{s.label}: primer dato ({xs[0]})")
        add(f"{s.id}_max", ys[i_max], _txt(ys[i_max], u), f"{s.label}: máximo, en {xs[i_max]}")
        add(f"{s.id}_min", ys[i_min], _txt(ys[i_min], u), f"{s.label}: mínimo, en {xs[i_min]}")
        if s.kind != "inflation_pct" and ys[0] != 0:
            ch = (ys[-1] / ys[0] - 1) * 100
            add(f"{s.id}_change_pct", ch, f"{fmt_es(ch, 1)} %",
                f"{s.label}: variación entre {xs[0]} y {xs[-1]}")
        if s.kind == "inflation_pct" and len(ys) >= 3:
            factor = 1.0
            for v in ys[1:]:  # los años posteriores al primero
                factor *= 1 + v / 100
            cum = (factor - 1) * 100
            add(f"{s.id}_cum_pct", cum, f"{fmt_es(cum, 1)} %",
                f"Subida acumulada de precios de {xs[1]} a {xs[-1]}")
            p = 1000 / factor
            add(f"{s.id}_power_1000", p, f"{fmt_es(p, 0)} €",
                f"Poder adquisitivo en {xs[-1]} de 1.000 € de {xs[0]} (a precios de {xs[0]})")
            lost = 1000 - p
            add(f"{s.id}_lost_1000", lost, f"{fmt_es(lost, 0)} €",
                f"Poder adquisitivo perdido por 1.000 € entre {xs[0]} y {xs[-1]}")
        # Años como "hechos" para poder verificarlos
    return facts


def years_allowed(series: list[Series]) -> set[int]:
    out: set[int] = set()
    for s in series:
        out |= s.years
    return out
