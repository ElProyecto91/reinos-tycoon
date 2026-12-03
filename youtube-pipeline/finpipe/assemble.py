"""Audio + imágenes + subtítulos -> MP4 con FFmpeg (solo herramientas gratuitas)."""
from __future__ import annotations

import re
from pathlib import Path

from .config import FPS, H, PAUSE_S, W
from .util import audio_duration, run


def _words(text: str) -> list[str]:
    """Palabras, pegando € % $ a la cifra anterior para que no se separen en dos líneas."""
    out: list[str] = []
    for w in text.split():
        if out and w in ("€", "%", "$"):
            out[-1] += " " + w
        else:
            out.append(w)
    return out


def _balanced(words: list[str], parts: int) -> list[str]:
    """Reparte palabras en `parts` trozos de longitud parecida (sin palabras huérfanas)."""
    total = sum(len(w) + 1 for w in words)
    target, out, cur, size = total / parts, [], [], 0
    for w in words:
        if cur and size + len(w) / 2 > target * (len(out) + 1) and len(out) < parts - 1:
            out.append(" ".join(cur))
            cur = []
        cur.append(w)
        size += len(w) + 1
    out.append(" ".join(cur))
    return out


def chunk_narration(text: str, max_chars: int = 80) -> list[str]:
    """Una frase = un cuadro si cabe en 2 líneas; si no, trozos equilibrados."""
    chunks: list[str] = []
    for s in re.split(r"(?<=[.!?…])\s+", text.strip()):
        if not s:
            continue
        if len(s) <= max_chars:
            chunks.append(s)
            continue
        merged: list[str] = []  # primero se corta por comas y se vuelve a unir hasta el límite
        for part in re.split(r"(?<=,)\s+", s):
            if merged and len(merged[-1]) + 1 + len(part) <= max_chars:
                merged[-1] += " " + part
            else:
                merged.append(part)
        for m in merged:
            n = -(-len(m) // max_chars)
            chunks += _balanced(_words(m), n) if n > 1 else [m]
    return chunks


def wrap_cue(t: str) -> list[str]:
    """Hasta 2 líneas equilibradas."""
    if len(t) <= 34:
        return [t]
    return _balanced(_words(t), 2)


def timed_cues(scene_texts: list[tuple[str, float]]) -> list[tuple[float, float, str]]:
    """[(narración, duración_voz_s)] -> [(inicio, fin, texto)] repartiendo por nº de caracteres."""
    cues, t0 = [], 0.0
    for text, dur in scene_texts:
        chunks = chunk_narration(text)
        total = sum(len(c) for c in chunks) or 1
        t = t0
        for c in chunks:
            d = dur * len(c) / total
            cues.append((t, t + d, c))
            t += d
        t0 += dur + PAUSE_S
    return cues


def _ts(sec: float, ass: bool) -> str:
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    if ass:
        return f"{int(h)}:{int(m):02d}:{s:05.2f}"
    return f"{int(h):02d}:{int(m):02d}:{int(s):02d},{int((s % 1) * 1000):03d}"


def write_srt(cues, path: Path):
    lines = []
    for i, (a, b, t) in enumerate(cues, 1):
        lines += [str(i), f"{_ts(a, False)} --> {_ts(b, False)}", "\n".join(wrap_cue(t)), ""]
    path.write_text("\n".join(lines), encoding="utf-8")


def write_ass(cues, path: Path):
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Default,Inter,52,&H00FFFFFF,&H000000FF,&H99000000,&H00000000,-1,0,0,0,100,100,0,0,3,14,0,2,260,260,48,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
"""
    ev = []
    for a, b, t in cues:
        txt = r"\N".join(wrap_cue(t))
        ev.append(f"Dialogue: 0,{_ts(a, True)},{_ts(b, True)},Default,,0,0,0,,{txt}")
    path.write_text(head + "\n".join(ev) + "\n", encoding="utf-8")


def scene_clip(img: Path, wav: Path, out: Path) -> float:
    """Imagen estática con zoom lento + voz + pausa. Devuelve la duración."""
    dur = audio_duration(wav) + PAUSE_S
    n = max(2, round(dur * FPS))
    vf = (f"scale={W * 2}:{H * 2},zoompan=z='1+0.045*on/{n}':x='iw/2-(iw/zoom/2)':"
          f"y='ih/2-(ih/zoom/2)':d={n}:s={W}x{H}:fps={FPS},format=yuv420p")
    run(["ffmpeg", "-y", "-loop", "1", "-i", str(img), "-i", str(wav),
         "-filter_complex", f"[0:v]{vf}[v];[1:a]apad=pad_dur={PAUSE_S}[a]",
         "-map", "[v]", "-map", "[a]", "-t", f"{dur:.3f}", "-c:v", "libx264", "-preset", "veryfast",
         "-crf", "16", "-c:a", "aac", "-b:a", "192k", "-ar", "44100", str(out)])
    return dur


def concat_burn(clips: list[Path], ass: Path, out: Path, workdir: Path, music: Path | None = None):
    lst = workdir / "concat.txt"
    lst.write_text("".join(f"file '{c.resolve()}'\n" for c in clips), encoding="utf-8")
    joined = workdir / "joined.mp4"
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(joined)])
    cmd = ["ffmpeg", "-y", "-i", str(joined)]
    if music:
        cmd += ["-stream_loop", "-1", "-i", str(music), "-filter_complex",
                f"[0:v]ass={ass.name}[v];[1:a]volume=0.07[m];[0:a][m]amix=inputs=2:duration=first[a]",
                "-map", "[v]", "-map", "[a]"]
    else:
        cmd += ["-vf", f"ass={ass.name}", "-map", "0:v", "-map", "0:a"]
    cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(out.resolve())]
    run(cmd, cwd=str(workdir))  # cwd para que el filtro `ass` resuelva el nombre sin rutas
