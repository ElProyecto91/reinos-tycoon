"""Escenas como imágenes 1920x1080 (matplotlib). Las cifras mostradas salen de `facts`, nunca del LLM."""
from __future__ import annotations

import textwrap
from datetime import date
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib import font_manager  # noqa: E402

from .config import H, THEME as T, W  # noqa: E402
from .data import Series  # noqa: E402
from .facts import Fact  # noqa: E402
from .util import fmt_es  # noqa: E402

for _f in ("/usr/share/fonts/opentype/inter/Inter-Regular.otf",
           "/usr/share/fonts/opentype/inter/Inter-Bold.otf"):
    if Path(_f).exists():
        font_manager.fontManager.addfont(_f)
plt.rcParams["font.family"] = ["Inter", "DejaVu Sans"]


def _fig():
    fig = plt.figure(figsize=(W / 100, H / 100), dpi=100, facecolor=T["bg"])
    return fig


def _frame(fig, channel: str, sources: str, sample: bool):
    fig.text(0.04, 0.958, channel.upper(), color=T["accent"], fontsize=17, weight="bold",
             va="center")
    if sources:
        fig.text(0.96, 0.958, f"Fuente: {sources}", color=T["muted"], fontsize=15,
                 ha="right", va="center")
    if sample:
        fig.text(0.5, 0.5, "DATOS DE EJEMPLO\nNO PUBLICAR", color=T["alert"], fontsize=90,
                 weight="bold", ha="center", va="center", rotation=22, alpha=0.16)


def _heading(fig, text: str):
    fig.text(0.04, 0.885, "\n".join(textwrap.wrap(text, 58)), color=T["text"], fontsize=40,
             weight="bold", va="center", linespacing=1.15)


def _style(ax):
    ax.set_facecolor(T["bg"])
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.spines["bottom"].set_color(T["grid"])
    ax.tick_params(colors=T["muted"], labelsize=20, length=0)
    ax.grid(axis="y", color=T["grid"], lw=1.2)
    ax.set_axisbelow(True)


def _x(v):
    return v if isinstance(v, int) else date.fromisoformat(v)


def _lab(v, unit):
    return f"{fmt_es(v, 1)} %" if unit == "%" else fmt_es(v, 2 if abs(v) < 10 else 0)


def _save(fig, path: Path):
    fig.savefig(path, facecolor=T["bg"])
    plt.close(fig)


def scene_title(sc, ctx, path):
    fig = _fig()
    _frame(fig, ctx["channel"], "", ctx["sample"])
    fig.add_artist(plt.Rectangle((0.06, 0.52), 0.012, 0.22, color=T["accent"],
                                 transform=fig.transFigure))
    fig.text(0.09, 0.63, "\n".join(textwrap.wrap(sc["headline"], 26)), color=T["text"],
             fontsize=78, weight="bold", va="center", linespacing=1.12)
    fig.text(0.09, 0.40, "\n".join(textwrap.wrap(sc.get("subhead", ""), 60)), color=T["muted"],
             fontsize=32, va="center")
    _save(fig, path)


def scene_line(sc, ctx, path):
    s: Series = ctx["series"][sc["series"]]
    fig = _fig()
    _frame(fig, ctx["channel"], s.source, ctx["sample"])
    _heading(fig, sc.get("title") or s.label)
    ax = fig.add_axes([0.07, 0.26, 0.88, 0.50])
    _style(ax)
    xs = [_x(v) for v in s.xs]
    ys = s.ys
    ax.plot(xs, ys, color=T["accent"], lw=6, solid_capstyle="round", zorder=3)
    lo = min(0, min(ys))
    ax.fill_between(xs, ys, lo, color=T["accent"], alpha=0.12, zorder=2)
    if lo < 0:
        ax.axhline(0, color=T["muted"], lw=1.5, zorder=2)
    ax.margins(x=0.03, y=0.18)
    hi = sc.get("highlight")
    idx = next((i for i, v in enumerate(s.xs) if v == hi), None)
    if idx is None:
        idx = max(range(len(ys)), key=ys.__getitem__)
    ax.scatter([xs[idx]], [ys[idx]], s=260, color=T["warm"], zorder=5)
    ax.annotate(_lab(ys[idx], s.unit), (xs[idx], ys[idx]), xytext=(0, 26),
                textcoords="offset points", ha="center", color=T["warm"], fontsize=34,
                weight="bold")
    if all(isinstance(v, int) for v in s.xs) and len(xs) <= 14:
        ax.set_xticks(xs)
    ax.yaxis.set_major_formatter(lambda v, _: _lab(v, s.unit))
    _save(fig, path)


def scene_bar(sc, ctx, path):
    s: Series = ctx["series"][sc["series"]]
    pts = [(x, v) for x, v in s.points
           if isinstance(x, int) and sc.get("from", -10**9) <= x <= sc.get("to", 10**9)]
    fig = _fig()
    _frame(fig, ctx["channel"], s.source, ctx["sample"])
    _heading(fig, sc.get("title") or s.label)
    ax = fig.add_axes([0.07, 0.26, 0.88, 0.50])
    _style(ax)
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    imax = max(range(len(ys)), key=ys.__getitem__)
    cols = [T["cool"] if v < 0 else (T["alert"] if i == imax else T["warm"])
            for i, v in enumerate(ys)]
    bars = ax.bar([str(x) for x in xs], ys, color=cols, width=0.62, zorder=3)
    for b, v in zip(bars, ys):
        ax.annotate(_lab(v, s.unit), (b.get_x() + b.get_width() / 2, v),
                    xytext=(0, 12 if v >= 0 else -34), textcoords="offset points",
                    ha="center", color=T["text"], fontsize=24, weight="bold")
    ax.axhline(0, color=T["muted"], lw=1.5)
    ax.margins(y=0.2)
    ax.yaxis.set_major_formatter(lambda v, _: _lab(v, s.unit))
    _save(fig, path)


def scene_stat(sc, ctx, path):
    f: Fact = ctx["facts"][sc["fact"]]
    fig = _fig()
    _frame(fig, ctx["channel"], ctx["sources"], ctx["sample"])
    fig.text(0.5, 0.56, f.text, color=T["warm"], fontsize=170, weight="bold", ha="center",
             va="center")
    fig.text(0.5, 0.32, "\n".join(textwrap.wrap(sc["label"], 48)), color=T["text"],
             fontsize=38, ha="center", va="center", linespacing=1.25)
    _save(fig, path)


def scene_bullets(sc, ctx, path):
    fig = _fig()
    _frame(fig, ctx["channel"], ctx["sources"], ctx["sample"])
    _heading(fig, sc.get("title", ""))
    items = sc["items"]
    for i, it in enumerate(items):
        y = 0.68 - i * 0.14
        fig.text(0.075, y, str(i + 1), color=T["bg"], fontsize=30, weight="bold", ha="center",
                 va="center",
                 bbox=dict(boxstyle="circle,pad=0.45", fc=T["accent"], ec="none"))
        fig.text(0.115, y, "\n".join(textwrap.wrap(it, 62)), color=T["text"], fontsize=33,
                 va="center", linespacing=1.2)
    _save(fig, path)


def scene_disclaimer(ctx, path):
    fig = _fig()
    _frame(fig, ctx["channel"], "", ctx["sample"])
    fig.text(0.5, 0.60, "Solo informativo", color=T["text"], fontsize=70, weight="bold",
             ha="center", va="center")
    fig.text(0.5, 0.42, "No es asesoramiento financiero.\nLos datos pasados no garantizan resultados futuros.",
             color=T["muted"], fontsize=34, ha="center", va="center", linespacing=1.4)
    fig.text(0.5, 0.24, f"Datos: {ctx['sources']}", color=T["muted"], fontsize=26, ha="center",
             va="center")
    _save(fig, path)


RENDERERS = {"title": scene_title, "line": scene_line, "bar": scene_bar, "stat": scene_stat,
             "bullets": scene_bullets}


def render_scene(sc: dict, ctx: dict, path: Path):
    if sc["type"] == "disclaimer":
        scene_disclaimer(ctx, path)
    else:
        RENDERERS[sc["type"]](sc, ctx, path)


def render_thumbnail(script: dict, ctx: dict, path: Path):
    fig = plt.figure(figsize=(12.8, 7.2), dpi=100, facecolor=T["bg"])
    stat = next((sc for sc in reversed(script["scenes"]) if sc["type"] == "stat"), None)
    fig.add_artist(plt.Rectangle((0, 0), 0.025, 1, color=T["accent"], transform=fig.transFigure))
    txt = script.get("thumbnail_text") or script["title"]
    fig.text(0.07, 0.60, "\n".join(textwrap.wrap(txt.upper(), 14)), color=T["text"],
             fontsize=66, weight="bold", va="center", linespacing=1.05)
    if stat:
        fig.text(0.07, 0.17, ctx["facts"][stat["fact"]].text, color=T["warm"], fontsize=92,
                 weight="bold", va="center")
    fig.text(0.97, 0.94, ctx["channel"].upper(), color=T["accent"], fontsize=15, weight="bold",
             ha="right", va="center")
    if ctx["sample"]:
        fig.text(0.5, 0.5, "DATOS DE EJEMPLO", color=T["alert"], fontsize=70, weight="bold",
                 ha="center", va="center", rotation=22, alpha=0.2)
    fig.savefig(path, facecolor=T["bg"])
    plt.close(fig)
