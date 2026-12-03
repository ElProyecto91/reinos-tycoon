"""Guion: se genera con Claude Code (`claude -p`, cubierto por la suscripción Pro) o se aporta a mano.
Siempre se valida igual: estructura, frases prohibidas y cifras trazables."""
from __future__ import annotations

import json
import re
import shutil
import subprocess

from .facts import Fact
from .numcheck import unmatched_numbers

SCENE_TYPES = {"title", "line", "bar", "stat", "bullets"}
FORBIDDEN = re.compile(
    r"garantiza|sin riesgo|hazte rico|te har[áa] rico|compra (ya|ahora)|vende (ya|ahora)|"
    r"invierte (ya|ahora|todo)|no puedes perder|seguro que (subir|baj)",
    re.IGNORECASE,
)

PROMPT = """Eres guionista de un canal de YouTube de finanzas en español neutro.
Escribe el guion de un vídeo de 60 a 90 segundos (150-230 palabras de narración en total).

TEMA: {angle}

CIFRAS PERMITIDAS (única fuente de números; cita el valor tal cual, con coma decimal):
{facts}

SERIES DISPONIBLES PARA GRÁFICOS: {series}
AÑOS DISPONIBLES: {years}

REGLAS ESTRICTAS
- Usa SOLO números de la lista de cifras (o años disponibles). No inventes ni redondees a otra cifra.
- Sin recomendaciones de compra/venta, sin promesas, sin predicciones. Explica qué pasó y por qué importa.
- Tono claro y directo. Gancho en la primera frase. Sin muletillas ("hola amigos", "suscríbete").
- 5 a 8 escenas. La primera es "title". Alterna gráficos y cifras clave.
- No incluyas el aviso legal: se añade solo al final.

FORMATO: responde SOLO con un JSON válido con esta forma:
{{
 "title": "máx. 70 caracteres, sin clickbait engañoso",
 "description": "2-3 frases",
 "tags": ["..."],
 "thumbnail_text": "máx. 4 palabras",
 "scenes": [
  {{"type":"title","narration":"...","headline":"...","subhead":"..."}},
  {{"type":"line","narration":"...","series":"<id>","title":"...","highlight":<año opcional>}},
  {{"type":"bar","narration":"...","series":"<id>","title":"...","from":<año>,"to":<año>}},
  {{"type":"stat","narration":"...","fact":"<clave de cifra>","label":"..."}},
  {{"type":"bullets","narration":"...","title":"...","items":["...","..."]}}
 ]
}}
{feedback}"""


class ScriptError(RuntimeError):
    pass


def validate_script(script: dict, series_ids: set[str], facts: dict[str, Fact],
                    years: set[int]) -> list[str]:
    errs: list[str] = []
    for k in ("title", "description", "tags", "scenes"):
        if k not in script:
            errs.append(f"Falta el campo '{k}'")
    if errs:
        return errs
    if len(script["title"]) > 70:
        errs.append("El título supera 70 caracteres")
    scenes = script["scenes"]
    if not 4 <= len(scenes) <= 10:
        errs.append(f"Número de escenas fuera de rango (4-10): {len(scenes)}")
    words = 0
    for i, sc in enumerate(scenes, 1):
        t = sc.get("type")
        if t not in SCENE_TYPES:
            errs.append(f"Escena {i}: tipo desconocido '{t}'")
            continue
        narr = sc.get("narration", "")
        if not narr.strip():
            errs.append(f"Escena {i}: narración vacía")
        words += len(narr.split())
        if t in ("line", "bar") and sc.get("series") not in series_ids:
            errs.append(f"Escena {i}: serie desconocida '{sc.get('series')}'")
        if t == "stat" and sc.get("fact") not in facts:
            errs.append(f"Escena {i}: cifra desconocida '{sc.get('fact')}'")
        if t == "bullets" and not (1 <= len(sc.get("items", [])) <= 4):
            errs.append(f"Escena {i}: 'items' debe tener de 1 a 4 elementos")
        for field in ("narration", "headline", "subhead", "label", "title"):
            val = sc.get(field, "")
            if FORBIDDEN.search(val):
                errs.append(f"Escena {i}: frase prohibida en '{field}'")
        bad = unmatched_numbers(narr, facts, years)
        if bad:
            errs.append(f"Escena {i}: cifras no respaldadas por los datos: {bad}")
    if FORBIDDEN.search(script["title"] + script["description"]):
        errs.append("Frase prohibida en título/descripción")
    bad = unmatched_numbers(script["title"] + " " + script["description"], facts, years)
    if bad:
        errs.append(f"Cifras no respaldadas en título/descripción: {bad}")
    if not 120 <= words <= 260:
        errs.append(f"Narración de {words} palabras (objetivo 150-230)")
    return errs


def _extract_json(text: str) -> dict:
    a, b = text.find("{"), text.rfind("}")
    if a < 0 or b < a:
        raise ScriptError("La respuesta no contiene JSON")
    return json.loads(text[a:b + 1])


def generate_with_claude(topic: dict, facts: dict[str, Fact], series_ids: set[str],
                         years: set[int], retries: int = 2) -> dict:
    if not shutil.which("claude"):
        raise ScriptError("No se encuentra el CLI `claude`. Usa --script con un guion escrito a mano.")
    facts_txt = "\n".join(f"- {k}: {f.text}  ({f.desc})" for k, f in facts.items())
    feedback = ""
    for attempt in range(retries + 1):
        prompt = PROMPT.format(angle=topic["angle"], facts=facts_txt,
                               series=", ".join(sorted(series_ids)),
                               years=f"{min(years)}-{max(years)}", feedback=feedback)
        r = subprocess.run(["claude", "-p", prompt], capture_output=True, text=True, timeout=300)
        if r.returncode != 0:
            raise ScriptError(f"claude -p falló: {r.stderr[-500:]}")
        try:
            script = _extract_json(r.stdout)
        except (ScriptError, json.JSONDecodeError) as e:
            feedback = f"\nTu respuesta anterior no era JSON válido ({e}). Responde SOLO con el JSON."
            continue
        errs = validate_script(script, series_ids, facts, years)
        if not errs:
            return script
        feedback = "\nTu intento anterior tuvo estos errores, corrígelos:\n- " + "\n- ".join(errs)
    raise ScriptError("No se obtuvo un guion válido tras varios intentos:" + feedback)
