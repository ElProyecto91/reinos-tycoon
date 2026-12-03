"""Comprueba que todo número de la narración sale de las cifras calculadas."""
from __future__ import annotations

import re

from .facts import Fact

NUM_RE = re.compile(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?")


def _parse(tok: str) -> tuple[float, int]:
    clean = tok.replace(".", "").replace(",", ".")
    dec = len(tok.split(",")[1]) if "," in tok else 0
    return float(clean), dec


def unmatched_numbers(text: str, facts: dict[str, Fact], years: set[int]) -> list[str]:
    bad = []
    for tok in NUM_RE.findall(text):
        n, dec = _parse(tok)
        if dec == 0 and n == int(n):
            if n <= 10:          # "tres cosas", "2 minutos": estructurales
                continue
            if int(n) in years:  # años de la serie
                continue
        if any(round(abs(f.value), dec) == round(n, dec) for f in facts.values()):
            continue
        bad.append(tok)
    return bad
