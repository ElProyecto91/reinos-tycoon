"""Voz gratuita. Backends: espeak (solo pruebas), piper (local, recomendado), edge (online, gratis)."""
from __future__ import annotations

import asyncio
import os
import subprocess
import tempfile
from pathlib import Path

from .util import run


def _to_wav(src: Path, dst: Path):
    run(["ffmpeg", "-y", "-i", str(src), "-ar", "44100", "-ac", "1", str(dst)])


def synth(text: str, out: Path, backend: str = "espeak", lang: str = "es"):
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        raw = Path(td) / "raw"
        if backend == "espeak":
            run(["espeak-ng", "-v", lang, "-s", "155", "-w", str(raw.with_suffix(".wav")), text])
            _to_wav(raw.with_suffix(".wav"), out)
        elif backend == "piper":
            model = os.environ.get("PIPER_MODEL")
            if not model:
                raise RuntimeError("Define PIPER_MODEL con la ruta al modelo .onnx (p. ej. es_ES-davefx-medium.onnx)")
            r = subprocess.run(["piper", "--model", model, "--output_file", str(raw.with_suffix(".wav"))],
                               input=text, text=True, capture_output=True)
            if r.returncode != 0:
                raise RuntimeError(f"piper falló: {r.stderr[-500:]}")
            _to_wav(raw.with_suffix(".wav"), out)
        elif backend == "edge":
            import edge_tts  # pip install edge-tts
            voice = os.environ.get("EDGE_VOICE", "es-ES-AlvaroNeural")
            asyncio.run(edge_tts.Communicate(text, voice).save(str(raw.with_suffix(".mp3"))))
            _to_wav(raw.with_suffix(".mp3"), out)
        else:
            raise ValueError(f"Backend de voz desconocido: {backend}")
