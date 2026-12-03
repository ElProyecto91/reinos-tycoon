from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "output"
CACHE = ROOT / "cache"
FIXTURES = ROOT / "fixtures"
SCRIPTS = ROOT / "scripts"

W, H, FPS = 1920, 1080, 25
PAUSE_S = 0.45  # silencio al final de cada escena

THEME = {
    "bg": "#0B1220",
    "panel": "#121C30",
    "text": "#F2F5FA",
    "muted": "#8EA0BD",
    "grid": "#22304D",
    "accent": "#2EC4B6",   # verde azulado
    "warm": "#F5B942",     # ámbar
    "alert": "#FF5D5D",    # rojo
    "cool": "#4DA3FF",     # azul (valores negativos)
}

DISCLAIMER_NARRATION = (
    "Este vídeo es solo informativo y no es asesoramiento financiero. "
    "Los datos pasados no garantizan resultados futuros."
)
