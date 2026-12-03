"""Uso:  python -m finpipe build topics/x.json --script scripts/x.json [--sample] [--tts espeak]"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

from . import assemble, render, scriptgen, tts
from .config import DISCLAIMER_NARRATION, OUTPUT, SCRIPTS
from .data import DataError, fetch
from .facts import compute_facts, years_allowed
from .numcheck import NUM_RE
from .util import audio_duration


def _load(topic_path: str, sample: bool):
    topic = json.loads(Path(topic_path).read_text(encoding="utf-8"))
    series = [fetch(spec, sample=sample) for spec in topic["data"]]
    facts = compute_facts(series)
    return topic, series, facts, years_allowed(series)


def cmd_script(a):
    topic, series, facts, years = _load(a.topic, a.sample)
    script = scriptgen.generate_with_claude(topic, facts, {s.id for s in series}, years)
    SCRIPTS.mkdir(exist_ok=True)
    out = SCRIPTS / f"{topic['id']}.json"
    out.write_text(json.dumps(script, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Guion validado y guardado en {out}")


def _review(run_dir: Path, topic, series, facts, script, sample, dur):
    rows = []
    for i, sc in enumerate(script["scenes"], 1):
        for tok in NUM_RE.findall(sc["narration"]):
            rows.append(f"| {i} | {tok} |")
    src = ", ".join(sorted({s.source for s in series}))
    md = [f"# Revisión humana — {script['title']}", "",
          f"- Duración: {dur:.0f} s · Fuente: {src}",
          f"- **Datos de ejemplo: {'SÍ — NO PUBLICAR' if sample else 'no (datos reales descargados)'}**", "",
          "## Checklist (marca todo antes de `approve`)",
          "- [ ] Abrí la fuente original y las cifras coinciden",
          "- [ ] El guion no recomienda comprar/vender ni promete rentabilidad",
          "- [ ] La voz suena natural y no hay palabras mal pronunciadas",
          "- [ ] El vídeo aporta algo propio (ángulo, contexto), no solo lee datos",
          "- [ ] Declarado como contenido sintético al subir", "",
          "## Cifras citadas en la narración (todas pasaron el verificador)",
          "| Escena | Número |", "|---|---|", *rows, "",
          "## Cifras calculadas disponibles", *[f"- `{k}` = {f.text} — {f.desc}" for k, f in facts.items()], "",
          "## Narración", *[f"{i}. {sc['narration']}" for i, sc in enumerate(script['scenes'], 1)]]
    (run_dir / "review.md").write_text("\n".join(md), encoding="utf-8")


def cmd_build(a):
    topic, series, facts, years = _load(a.topic, a.sample)
    sample = any(s.is_sample for s in series)
    script_path = Path(a.script or SCRIPTS / f"{topic['id']}.json")
    script = json.loads(script_path.read_text(encoding="utf-8"))
    errs = scriptgen.validate_script(script, {s.id for s in series}, facts, years)
    if errs:
        print("Guion inválido:\n- " + "\n- ".join(errs))
        sys.exit(1)

    run_dir = OUTPUT / topic["id"]
    if run_dir.exists():
        shutil.rmtree(run_dir)
    (run_dir / "scenes").mkdir(parents=True)
    (run_dir / "audio").mkdir()
    (run_dir / "clips").mkdir()
    sources = ", ".join(sorted({s.source for s in series}))
    ctx = {"channel": topic.get("channel", "Mi canal"), "sample": sample, "sources": sources,
           "series": {s.id: s for s in series}, "facts": facts}

    scenes = script["scenes"] + [{"type": "disclaimer", "narration": DISCLAIMER_NARRATION}]
    clips, texts = [], []
    for i, sc in enumerate(scenes, 1):
        png, wav, clip = (run_dir / "scenes" / f"{i:02d}.png", run_dir / "audio" / f"{i:02d}.wav",
                          run_dir / "clips" / f"{i:02d}.mp4")
        render.render_scene(sc, ctx, png)
        tts.synth(sc["narration"], wav, a.tts, topic.get("lang", "es"))
        texts.append((sc["narration"], audio_duration(wav)))
        assemble.scene_clip(png, wav, clip)
        clips.append(clip)
        print(f"  escena {i}/{len(scenes)} ({sc['type']}) lista")

    cues = assemble.timed_cues(texts)
    assemble.write_srt(cues, run_dir / "subtitles.srt")
    assemble.write_ass(cues, run_dir / "subs.ass")
    music = next(iter(sorted(Path("assets/music").glob("*.mp3"))), None) if Path("assets/music").exists() else None
    assemble.concat_burn(clips, run_dir / "subs.ass", run_dir / "video.mp4", run_dir, music)
    render.render_thumbnail(script, ctx, run_dir / "thumbnail.png")

    dur = sum(t[1] + 0.45 for t in texts)
    desc = (script["description"] + f"\n\nDatos: {sources}.\n"
            "Vídeo informativo; no es asesoramiento financiero. Voz generada con IA.")
    (run_dir / "metadata.json").write_text(json.dumps({
        "title": script["title"], "description": desc, "tags": script["tags"],
        "lang": topic.get("lang", "es"), "is_sample": sample, "duration_s": round(dur, 1)},
        ensure_ascii=False, indent=2), encoding="utf-8")
    _review(run_dir, topic, series, facts, script, sample, dur)
    print(f"Listo: {run_dir/'video.mp4'} ({dur:.0f} s). Revisa {run_dir/'review.md'}")


def cmd_approve(a):
    d = Path(a.run_dir)
    if json.loads((d / "metadata.json").read_text(encoding="utf-8"))["is_sample"]:
        sys.exit("No se puede aprobar un vídeo con datos de ejemplo.")
    (d / "APPROVED").write_text("ok\n")
    print("Aprobado.")


def cmd_upload(a):
    from .upload import upload
    upload(Path(a.run_dir), a.publish_at, a.privacy)


def main(argv=None):
    p = argparse.ArgumentParser(prog="finpipe")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("script", help="genera el guion con `claude -p` y lo valida")
    s.add_argument("topic"); s.add_argument("--sample", action="store_true"); s.set_defaults(fn=cmd_script)
    b = sub.add_parser("build", help="datos + voz + gráficos + vídeo")
    b.add_argument("topic"); b.add_argument("--script"); b.add_argument("--sample", action="store_true")
    b.add_argument("--tts", default="espeak", choices=["espeak", "piper", "edge"]); b.set_defaults(fn=cmd_build)
    ap = sub.add_parser("approve", help="marca el vídeo como revisado por una persona")
    ap.add_argument("run_dir"); ap.set_defaults(fn=cmd_approve)
    u = sub.add_parser("upload", help="sube a YouTube (privado por defecto)")
    u.add_argument("run_dir"); u.add_argument("--publish-at"); u.add_argument("--privacy", default="private")
    u.set_defaults(fn=cmd_upload)
    a = p.parse_args(argv)
    try:
        a.fn(a)
    except (DataError, scriptgen.ScriptError) as e:
        sys.exit(f"Error: {e}")


if __name__ == "__main__":
    main()
