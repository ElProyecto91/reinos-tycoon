#!/usr/bin/env python3
"""Crea los bucles de motor, derrape y grava de public/sonidos a partir de grabaciones CC0 de Freesound.

Uso: python3 tools/sonido/motor.py CARPETA   (con ID.mp3 descargados de freesound.org; ver THIRD_PARTY_LICENSES.md)
Necesita numpy, scipy y ffmpeg.

Cada bucle de motor sale de un acelerón real: se sigue el orden de encendido (2 explosiones por vuelta
en un cuatro cilindros), se deforma el tiempo para que el régimen quede constante y se corta un número
entero de ciclos. Todos empiezan en la misma fase, así que al mezclarlos no se cancelan entre sí.
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
import scipy.signal as sg

R = 44100
SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / 'public' / 'sonidos'
PAD = 0.08  # el bucle se repite un poco por delante y por detrás: el corte del mp3 queda fuera


def load(name, channel=None):
    pan = [] if channel is None else ['-af', f'pan=mono|c0=c{channel}']
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(SRC / f'{name}.mp3'), *pan, '-ac', '1', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def track(x, t0, t1, f0, f1):
    """Frecuencia de encendido entre t0 y t1, sabiendo por dónde empieza y acaba."""
    d = sg.decimate(x[int(t0 * R):int(t1 * R)], 21)
    r = R / 21
    f, t, Z = sg.stft(d, r, nperseg=512, noverlap=480, nfft=4096)
    M = abs(Z)
    path, now = [], f0
    for i in range(M.shape[1]):
        guess = f0 + (f1 - f0) * i / M.shape[1]
        now = 0.97 * now + 0.03 * guess
        k = (f > now * 0.94) & (f < now * 1.06)
        # Suma armónicos para no saltar a un ruido vecino.
        score = M[k, i] + 0.5 * np.interp(2 * f[k], f, M[:, i])
        now = 0.5 * now + 0.5 * f[k][np.argmax(score)]
        path.append(now)
    return t + t0, sg.savgol_filter(path, 41, 2)


def warp(x, t, f, target):
    """Reescribe el tramo con frecuencia de encendido constante `target`."""
    n = np.arange(int(t[0] * R), int(t[-1] * R))
    phase = np.cumsum(np.interp(n / R, t, f)) / R
    for _ in range(3):
        grid = np.arange(phase[0], phase[-1], target / R)
        y = np.interp(np.interp(grid, phase, n.astype(float)), np.arange(len(x)), x)
        k = np.arange(len(y)) / R
        low = sg.butter(3, 6, fs=R, output='sos')
        z = sg.sosfiltfilt(low, y * np.exp(-2j * np.pi * target * k))
        # Lo que aún se adelanta o retrasa la explosión respecto al ritmo constante.
        residual = np.unwrap(np.angle(z)) / (2 * np.pi)
        phase = phase + np.interp(phase, grid, residual)
    grid = np.arange(np.ceil(phase[0] / 4) * 4, phase[-1], target / R)
    return np.interp(np.interp(grid, phase, n.astype(float)), np.arange(len(x)), x), np.interp(grid, phase, n / R)


def level(y, rms):
    env = np.sqrt(sg.sosfiltfilt(sg.butter(2, 3, fs=R, output='sos'), y * y).clip(1e-9))
    y = y / np.maximum(env, 0.25 * np.median(env))  # sin esto, los bordes del filtro disparan picos
    return y * rms / np.sqrt(np.mean(y * y))


def loop(y, n, fade):
    out = y[:n].copy()
    k = np.linspace(0, 1, fade)
    out[:fade] = y[:fade] * k + y[n:n + fade] * (1 - k)
    return out


def save(name, y, kbps=112):
    pad = int(PAD * R)
    y = np.where(abs(y) > 0.7, np.sign(y) * (0.7 + 0.25 * np.tanh((abs(y) - 0.7) / 0.25)), y)  # picos domados
    full = np.concatenate([y[-pad:], y, y[:pad]])
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '1', '-i', '-', '-b:a', f'{kbps}k', str(OUT / f'{name}.mp3')], input=full.astype(np.float32).tobytes(), check=True)
    return round(len(y) / R, 6)


def engine(bank, name, channel, pulls, targets, seconds=0.95, hp=35):
    x = sg.sosfiltfilt(sg.butter(2, hp, 'high', fs=R, output='sos'), load(name, channel))
    tracks = [track(x, *p) for p in pulls]
    out = []
    for target in targets:
        # El acelerón en el que ese régimen queda más centrado.
        best = max(range(len(tracks)), key=lambda i: min(np.interp(target, *order(tracks[i])) - pulls[i][0], pulls[i][1] - np.interp(target, *order(tracks[i]))))
        t, f = tracks[best]
        at = float(np.interp(target, *order((t, f))))
        cycles = max(4, round(seconds * target / 4))
        n = round(cycles * 4 / target * R)
        fade = int(0.18 * R)
        y, when = warp(x, t, f, target)
        first = int(np.searchsorted(when, at)) - (n + fade) // 2
        step = 4 * R / target
        first = int(round(np.clip(round(first / step), 0, (len(y) - n - fade) // step) * step))
        piece = level(y[first:first + n + fade], 0.16)
        clip = loop(piece, n, fade)
        id_ = f'{bank}-{round(target * 30)}'
        spread = np.interp([when[first], when[first + n]], t, f) * 30
        print(f'{id_:16s} t={at:5.1f}s vueltas {spread[0]:.0f}→{spread[1]:.0f}  bucle {n / R:.2f}s pico {abs(clip).max():.2f}')
        out.append({'file': id_, 'rpm': round(target * 30), 'length': save(id_, clip)})
    return out


def order(tf):
    t, f = tf
    if f[-1] < f[0]:
        t, f = t[::-1], f[::-1]
    f = np.maximum.accumulate(f + np.arange(len(f)) * 1e-9)
    return f, t


def texture(id_, name, t0, t1, rms, band):
    x = load(name)
    y = sg.sosfiltfilt(sg.butter(2, band, 'band', fs=R, output='sos'), x)[int(t0 * R):int(t1 * R)]
    fade = int(0.3 * R)
    n = len(y) - fade
    y = level(y, rms)
    k = np.linspace(0, np.pi / 2, fade)
    out = y[:n].copy()
    out[:fade] = y[:fade] * np.sin(k) + y[n:n + fade] * np.cos(k)
    print(f'{id_:16s} {n / R:.2f}s pico {abs(out).max():.2f}')
    return {'file': id_, 'length': save(id_, out)}


def shot(id_, name, t0, t1):
    y = sg.sosfiltfilt(sg.butter(2, 90, 'high', fs=R, output='sos'), load(name))[int(t0 * R):int(t1 * R)]
    y = y * np.minimum(1, np.arange(len(y)) / 200) * np.minimum(1, np.arange(len(y))[::-1] / 4000)
    y *= 0.8 / abs(y).max()
    return {'file': id_, 'length': save(id_, y)}


OUT.mkdir(parents=True, exist_ok=True)
bank = {
    'pad': PAD,
    # Ford Escort Mk3 a fondo, grabado dentro del coche (escortmarius, 141459).
    'atmosferico': engine('escort', '141459', None, [(16, 18.9, 118, 219), (19.9, 25.2, 137, 208), (26, 33.8, 136, 174)], [122, 145, 168, 190, 208]),
    # Renault 19 a fondo, grabado bajo el capó: se oye la admisión (lovretta, 141240).
    'turbo': engine('renault-gas', '141240', None, [(41.5, 43.3, 122, 207), (44.6, 49.5, 122, 195)], [125, 145, 165, 185, 200], 0.8),
    # Renault 19 soltando el gas (lovretta, 141240).
    'retencion': engine('renault-retencion', '141240', None, [(8.2, 10.6, 212, 40), (16.0, 18.4, 220, 40)], [60, 90, 125, 165, 200], 0.6),
    # Derrape sobre asfalto (audible-edge, 71739) y rodar sobre grava (leo153, 521272).
    'derrape': texture('derrape', '71739', 4.6, 9.9, 0.16, (550, 9000)),
    'grava': texture('grava', '521272', 18, 24.3, 0.16, (160, 10000)),
    # Público animando al borde del agua en la salida de una carrera (SoundsLikeYukon, 757379).
    'publico': texture('animo', '757379', 37.2, 45.8, 0.15, (180, 8000)),
    # Golpe de la palanca de un Lotus Elise (conicity, 697837).
    'cambio': shot('cambio', '697837', 3.74, 4.16),
    'ralenti': engine('escort-ralenti', '141459', None, [(7.4, 13.4, 55, 52)], [52], 2.0),
}
json.dump(bank, open(OUT / 'motor.json', 'w'), separators=(',', ':'))
