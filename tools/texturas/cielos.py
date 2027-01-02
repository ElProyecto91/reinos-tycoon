#!/usr/bin/env python3
"""Recorta los panoramas de cielo (Poly Haven, CC0) que usa cada isla y dice dónde está el sol.

Uso: python cielos.py CARPETA_PANORAMAS   → public/materiales/cielo_*.webp
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
OUT = Path(__file__).resolve().parents[2] / 'public' / 'materiales'
for scan, name in (('kloofendal_48d_partly_cloudy', 'cielo_cumulos'), ('aristea_wreck', 'cielo_alisios'), ('kloofendal_43d_clear', 'cielo_calima'), ('kloppenheim_06', 'cielo_amanecer')):
    im = Image.open(Path(sys.argv[1]) / f'{scan}_puresky.jpg').convert('RGB').resize((4096, 2048), Image.LANCZOS)
    g = np.asarray(im.resize((1024, 512)).convert('L').filter(ImageFilter.GaussianBlur(4))).astype(float)[:256]
    y, x = np.unravel_index(g.argmax(), g.shape)
    im.crop((0, 0, 4096, 1088)).save(OUT / f'{name}.webp', quality=74, method=6)
    print(name, 'sol en', round(x / 1024, 4), 'altura', round(90 - 180 * y / 512), (OUT / f'{name}.webp').stat().st_size // 1024, 'KB')
