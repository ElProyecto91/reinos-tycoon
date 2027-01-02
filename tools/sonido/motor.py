#!/usr/bin/env python3
"""Crea los sonidos de motor, derrape y grava de public/sonidos a partir de grabaciones CC0 de Freesound.

Uso: python3 tools/sonido/motor.py CARPETA   (con ID.mp3 descargados de freesound.org; ver THIRD_PARTY_LICENSES.md)
Necesita numpy, scipy y ffmpeg.

El motor no son bucles: son acelerones y retenciones enteros, y la lista de dónde empieza cada ciclo
(dos vueltas, cuatro explosiones en un cuatro cilindros). El juego (src/game/audio/motor.ts) los lee
ciclo a ciclo por donde la grabación giraba al mismo régimen, así que apenas cambia el tono de nada.
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
import scipy.signal as sg

R = 44100
SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[2] / 'public' / 'sonidos'
PAD = 0.08  # cada sonido se repite un poco por delante y por detrás: el corte del mp3 queda fuera


def load(name, channel=None):
    pan = [] if channel is None else ['-af', f'pan=mono|c0=c{channel}']
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(SRC / f'{name}.mp3'), *pan, '-ac', '1', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def track(x, t0, t1, lo, hi):
    """Frecuencia de encendido entre t0 y t1: el camino más continuo por donde se alinean los órdenes del motor."""
    q = 11
    d = sg.decimate(x[int(t0 * R):int(t1 * R)], q)
    r = R / q
    w, hop, size = int(r * 0.085), int(r * 0.005), 400
    f, t, Z = sg.stft(d, r, nperseg=w, noverlap=w - hop, nfft=8192)
    M = np.log(abs(Z) + 1e-5)
    M -= np.median(M, axis=0)
    grid = np.exp(np.linspace(np.log(lo), np.log(hi), size))
    score = np.zeros((size, M.shape[1]))
    for o, a in ((1, 1.0), (2, 0.8), (3, 0.5), (4, 0.4), (0.5, 0.35), (1.5, 0.3), (2.5, 0.2)):
        k = grid * o / f[1]
        i = k.astype(int).clip(0, len(f) - 2)
        score += a * (M[i] * (1 - (k - i))[:, None] + M[i + 1] * (k - i)[:, None])
    step = np.log(hi / lo) / (size - 1)
    reach = int(np.ceil(0.045 / step))
    cost = (np.arange(-reach, reach + 1) * step / 0.02) ** 2
    best, back = score[:, 0].copy(), np.zeros(score.shape, int)
    for n in range(1, score.shape[1]):
        pad = np.pad(best, reach, constant_values=-1e9)
        options = np.stack([pad[j:j + size] - cost[j] for j in range(2 * reach + 1)])
        pick = options.argmax(0)
        back[:, n] = pick - reach
        best = options[pick, np.arange(size)] + score[:, n]
    path = [int(best.argmax())]
    for n in range(score.shape[1] - 1, 0, -1):
        path.append(int(np.clip(path[-1] + back[path[-1], n], 0, size - 1)))
    return t + t0, sg.savgol_filter(grid[path[::-1]], 21, 2)


def phase_of(x, t, f):
    """Explosiones acumuladas en cada muestra, afinadas con la fase del propio sonido."""
    n = np.arange(int(t[0] * R), min(len(x), int(t[-1] * R)))
    phase = np.cumsum(np.interp(n / R, t, f)) / R
    low = sg.butter(2, 9, fs=R, output='sos')
    for _ in range(3):
        z = sg.sosfiltfilt(low, x[n] * np.exp(-2j * np.pi * phase))
        # Lo que aún se adelanta o retrasa la explosión respecto a la cuenta.
        phase = phase + np.unwrap(np.angle(z)) / (2 * np.pi)
    return n, phase


def level(y, rms):
    env = np.sqrt(sg.sosfiltfilt(sg.butter(2, 3, fs=R, output='sos'), y * y).clip(1e-9))
    y = y / np.maximum(env, 0.25 * np.median(env))  # sin esto, los bordes del filtro disparan picos
    return y * rms / np.sqrt(np.mean(y * y))


def save(name, y, kbps=112):
    pad = int(PAD * R)
    y = np.where(abs(y) > 0.7, np.sign(y) * (0.7 + 0.25 * np.tanh((abs(y) - 0.7) / 0.25)), y)  # picos domados
    full = np.concatenate([y[-pad:], y, y[:pad]])
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '1', '-i', '-', '-b:a', f'{kbps}k', str(OUT / f'{name}.mp3')], input=full.astype(np.float32).tobytes(), check=True)
    return round(len(y) / R, 6)


def tilt(y, like):
    """Iguala el timbre medio al de otra toma del mismo coche (se aleja del micrófono y pierde agudos)."""
    f, a = sg.welch(y, R, nperseg=4096)
    _, b = sg.welch(like, R, nperseg=4096)
    k = np.ones(61) / 61
    gain = np.sqrt(np.convolve(b, k, 'same') / (np.convolve(a, k, 'same') + 1e-15))
    gain = np.clip(gain / np.median(gain[5:200]), 0.35, 4)
    gain[f > 9000] = np.minimum(gain[f > 9000], 2)
    return sg.fftconvolve(y, sg.firwin2(1025, f / (R / 2), gain), 'same')


BANDS = (40, 300, 1000, 3000, 6000, 12000)


def calm(y):
    """Chinas, chirridos y golpes de viento: los agudos que se disparan se bajan hasta lo normal a su alrededor."""
    high = sg.sosfiltfilt(sg.butter(4, 3500, 'high', fs=R, output='sos'), y)
    env = np.sqrt(np.convolve(high * high, np.ones(128) / 128, 'same') + 1e-12)
    usual = np.interp(np.arange(len(y)), np.arange(0, len(y), 441), sg.medfilt(env[::441], 31))
    return y - high + high * np.minimum(1, 1.8 * usual / env)


def rasp(y, shape):
    """Devuelve al escape la aspereza que pierde la grabación: satura como un micro pegado al tubo y reparte
    la energía por bandas (dB respecto a los graves), para que también se oiga en el altavoz de un móvil."""
    hot = np.tanh(y * 9)
    y = calm(y) + 0.06 * sg.sosfiltfilt(sg.butter(2, 900, 'high', fs=R, output='sos'), hot)
    f, p = sg.welch(y, R, nperseg=4096)
    have = [10 * np.log10(p[(f >= a) & (f < b)].sum()) for a, b in zip(BANDS, BANDS[1:])]
    lift = [float(np.clip(want - (h - have[0]), -12, 12)) for want, h in zip(shape, have)]
    at = [0, 200, *(np.sqrt(a * b) for a, b in zip(BANDS[1:], BANDS[2:])), 14000, R / 2]
    gain = [0, 0, *lift[1:], lift[-1] - 6, lift[-1] - 20]
    return sg.fftconvolve(y, sg.firwin2(1025, np.array(at) / (R / 2), 10 ** (np.array(gain) / 20)), 'same')


def sweeps(file, name, channel, pulls, hp=45, lp=15000, shape=(0, -2, -7, -15, -22)):
    """Une varias tomas en un archivo y apunta dónde empieza cada ciclo de cada una."""
    x = sg.sosfiltfilt(sg.butter(2, [hp, lp], 'band', fs=R, output='sos'), load(name, channel))
    cut, takes, pieces, at, model, first = int(0.03 * R), [], [], int(PAD * R), None, None
    for pull in pulls:
        n, phase = phase_of(x, *track(x, *pull))
        y = x[n]
        if first is None:
            first = y
        else:
            y = tilt(y, first)
        y = level(rasp(level(y, 0.17), shape), 0.17)
        k = np.arange(np.ceil(phase[cut] + 0.01), np.floor(phase[-cut]))
        marks = np.interp(k, phase, np.arange(len(n)))
        rpm = 30 * R / np.gradient(marks)
        # Qué cilindro abre el ciclo: el que hace que esta toma se parezca más a la primera.
        cycle = lambda c: np.mean([np.interp(np.linspace(marks[i], marks[i + 4], 256, endpoint=False), np.arange(len(y)), y) for i in range(c, len(marks) - 4, 4)], axis=0)
        offset = 0 if model is None else int(np.argmax([np.dot(cycle(c), model) for c in range(4)]))
        if model is None:
            model = cycle(0)
        cycles = marks[offset::4]
        # Donde la cuenta tropieza (ruido encima), la toma se parte en dos.
        step = np.abs(np.diff(np.log(np.diff(cycles))))
        for part in np.split(np.arange(len(cycles)), np.flatnonzero(step > 0.07) + 1):
            if len(part) >= 10:
                takes.append([int(round(at + c)) for c in cycles[part]])
        edge = np.minimum(1, np.minimum(np.arange(len(y)), np.arange(len(y))[::-1]) / 300)
        pieces.append(y * edge)
        at += len(y)
        print(f'{file:16s} {pull[0]:6.1f}-{pull[1]:5.1f}s  {rpm[2]:5.0f}→{rpm[-3]:5.0f} rpm  {len(cycles) - 1:4d} ciclos  saltos {int((step > 0.07).sum())}')
    save(file, np.concatenate(pieces), 128)
    return {'file': file, 'takes': takes}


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
    'motor': {
        # Coche de carreras con turbo saliendo de la línea de una subida de montaña: dos marchas a fondo (monte32, 814880).
        'escape_turbo': sweeps('escape-turbo', '814880', None, [(91.1, 93.57, 65, 270), (94.15, 95.7, 150, 270)]),
        # Otro coche de la misma subida, atmosférico y muy vuelto (monte32, 814880).
        'escape_atmosferico': sweeps('escape-atmosferico', '814880', None, [(72.55, 74.85, 90, 300)]),
        # Bloque de un Mini Cooper S a fondo, con micrófono de contacto: motor sin aire ni carretera (TheLittleCrow, 669622).
        'bloque_turbo': sweeps('bloque-turbo', '669622', 1, [(4.15, 5.45, 95, 250), (5.95, 7.85, 110, 260)], shape=(0, 6, 5, -8, -18)),
        # Renault 19 a fondo, bajo el capó: se oye la admisión (lovretta, 141240).
        'bloque_atmosferico': sweeps('bloque-atmosferico', '141240', None, [(44.6, 49.5, 110, 215), (41.5, 43.3, 110, 225)], shape=(0, -3, -4, -11, -16)),
        # Renault 19 soltando el gas (lovretta, 141240).
        'retencion': sweeps('retencion', '141240', None, [(8.25, 10.1, 48, 235), (16.1, 17.9, 48, 235)], shape=(0, -6, -10, -17, -24)),
        # Ralentí con escape deportivo de un Subaru Impreza WRX (ulose2piranha, 273334) y de un Ford Escort (escortmarius, 141459).
        'ralenti_turbo': sweeps('ralenti-turbo', '273334', None, [(0.5, 6.5, 24, 80)], 25, shape=(0, -8, -16, -26, -34)),
        'ralenti_atmosferico': sweeps('ralenti-atmosferico', '141459', None, [(7.6, 13.2, 45, 62)], 25, shape=(0, -8, -16, -26, -34)),
    },
    # Derrape sobre asfalto (audible-edge, 71739) y rodar sobre grava (leo153, 521272).
    'derrape': texture('derrape', '71739', 4.6, 9.9, 0.16, (550, 9000)),
    'grava': texture('grava', '521272', 18, 24.3, 0.16, (160, 10000)),
    # Público animando al borde del agua en la salida de una carrera (SoundsLikeYukon, 757379).
    'publico': texture('animo', '757379', 37.2, 45.8, 0.15, (180, 8000)),
    # Golpe de la palanca de un Lotus Elise (conicity, 697837).
    'cambio': shot('cambio', '697837', 3.74, 4.16),
    # Petardazos de escape (craigsmith, 675723).
    'petardos': [shot(f'petardo-{i + 1}', '675723', t, t + 0.5) for i, t in enumerate((0.0, 1.78, 3.98, 5.03, 5.83))],
}
json.dump(bank, open(OUT / 'motor.json', 'w'), separators=(',', ':'))
