#!/usr/bin/env python3
"""Crea el ambiente del taller (public/sonidos/taller.mp3 y .json) a partir de grabaciones CC0 de Freesound.

Uso: python3 tools/sonido/taller.py CARPETA   (con ID.mp3 descargados de freesound.org; ver THIRD_PARTY_LICENSES.md)
Necesita numpy, scipy y ffmpeg. Todo va en un solo fichero, con la lista de dónde está cada sonido.
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
import scipy.signal as sg

R = 44100
SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / 'public' / 'sonidos'
GAP = 0.12
# Grabación, desde, hasta y nivel (pico).
CUTS = {
    'pistola': [(349398, 0.0, 1.62, 0.6), (349398, 1.94, 4.25, 0.6), (349398, 4.36, 6.75, 0.6)],
    'carraca': [(181634, 0.0, 2.85, 0.5), (181634, 3.1, 5.35, 0.5), (181634, 11.45, 15.6, 0.5)],
    'llaves': [(530074, 2.05, 5.75, 0.4), (530074, 0.55, 1.4, 0.4)],
    'golpe': [(835174, 6.95, 7.6, 0.55), (835174, 12.2, 12.9, 0.55), (835174, 13.45, 14.1, 0.55)],
    'caida': [(835169, 0.0, 0.47, 0.5), (835169, 0.98, 1.38, 0.5)],
    'valvula': [(185515, 0.0, 0.53, 0.4)],
    'amoladora': [(636858, 34.0, 41.0, 0.35)],
}
LOOP = (877218, 20.0, 46.0)


def load(name):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(SRC / f'{name}.mp3'), '-ac', '1', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def clean(x, low):
    return sg.sosfiltfilt(sg.butter(2, low, 'high', fs=R, output='sos'), x)


sounds = {n: load(n) for n in {c[0] for cuts in CUTS.values() for c in cuts} | {LOOP[0]}}
out, index, at = [np.zeros(int(GAP * R))], {}, GAP


def put(name, x):
    global at
    index.setdefault(name, []).append([round(at, 3), round(len(x) / R, 3)])
    out.extend([x, np.zeros(int(GAP * R))])
    at += len(x) / R + int(GAP * R) / R


n, a, b = LOOP
x = clean(sounds[n][int(a * R):int(b * R)], 45)
f = 2 * R
# El final se funde con el principio: el bucle no tiene costura.
k = np.sin(np.linspace(0, np.pi / 2, f))
x = np.concatenate([x[-f:] * k[::-1] + x[:f] * k, x[f:-f]])
x *= 0.05 / np.sqrt((x ** 2).mean())
pad = int(0.1 * R)
# Un poco de más por cada lado: el corte del mp3 queda fuera del bucle.
put('fondo', np.concatenate([x[-pad:], x, x[:pad]]).clip(-0.9, 0.9))
index['fondo'][0] = [round(index['fondo'][0][0] + 0.1, 3), round(len(x) / R, 3)]
for name, cuts in CUTS.items():
    for n, a, b, peak in cuts:
        x = clean(sounds[n][int(a * R):int(b * R)], 90)
        edge = min(len(x) // 4, int((0.5 if name == 'amoladora' else 0.03) * R))
        x[:edge // 8 or 1] *= np.linspace(0, 1, edge // 8 or 1)
        x[-edge:] *= np.linspace(1, 0, edge)
        # Nivel por el percentil alto: un solo pico no decide el volumen de toda la toma.
        put(name, np.tanh(x * peak / np.percentile(np.abs(x), 99.7)))
sound = np.concatenate(out).astype('<f4').tobytes()
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '80k', str(OUT / 'taller.mp3')], input=sound, check=True)
(OUT / 'taller.json').write_text(json.dumps(index, separators=(',', ':')))
print((OUT / 'taller.mp3').stat().st_size // 1024, 'KB', round(at, 1), 's')
