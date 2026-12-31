#!/usr/bin/env python3
"""Crea las voces del público: 26 personas distintas, frases canarias y nombres de piloto.

Uso: python tools/sonido/publico.py CARPETA_VOCES frases            → public/sonidos/publico.mp3 y publico.json
     python tools/sonido/publico.py CARPETA_VOCES nombres [Nombre…] → public/sonidos/nombres/*.mp3 y nombres.json
     (sin nombres, todos los de publico.json; se reparte con PARTE=0/4 … 3/4 y se cierra con «indice»)
Voces de Piper: es_ES-davefx (CC0), es_ES-carlfm (dominio público), es_ES-sharvard (CC BY 3.0), es_MX-ald (Unlicense), es_MX-claude (Apache 2.0).
Cada persona es una de esas voces con otra altura, otro tamaño de garganta y un grito propio (vocoder WORLD).
Necesita piper-tts, pyworld, numpy, scipy y ffmpeg.
"""
import json, os, re, subprocess, sys, unicodedata, warnings
from pathlib import Path
import numpy as np
import scipy.signal as sg
warnings.filterwarnings('ignore')
import pyworld as pw
from piper_tts import PiperVoice, SynthesisConfig

VOICES, MODE, ONLY = Path(sys.argv[1]), sys.argv[2], sys.argv[3:]
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public' / 'sonidos'
SPEC = json.loads(Path(__file__).with_name('publico.json').read_text())
RATE = 22050
FRAME = 5.0
loaded = {}


def canario(text):
    """Escribe la frase como suena: seseo y la ese final aspirada."""
    text = re.sub(r'c(?=[eiéí])', 's', text.lower()).replace('z', 's')
    return re.sub(r'(\w{3,})s\b', r'\1h', text)


def slug(name):
    return re.sub(r'[^a-z0-9]+', '-', unicodedata.normalize('NFD', name.lower()).encode('ascii', 'ignore').decode()).strip('-')


def say(voice, text, pace):
    name, speaker = voice.split(':') if ':' in voice else (voice, None)
    if name not in loaded:
        loaded[name] = PiperVoice.load(str(VOICES / f'{name}.onnx'))
    c = SynthesisConfig(speaker_id=None if speaker is None else int(speaker), length_scale=pace, noise_scale=0.55, noise_w_scale=0.6)
    x = np.concatenate([a.audio_float_array for a in loaded[name].synthesize(canario(text), c)]).astype(np.float64)
    env = np.convolve(abs(x), np.ones(256) / 256, 'same')
    on = np.flatnonzero(env > 0.012 * env.max() / 0.2)
    # El silencio de los bordes evita que el vocoder se coma la primera consonante.
    return np.concatenate([np.zeros(1500), x[max(0, on[0] - 900):on[-1] + 900], np.zeros(600)])


def analyse(x):
    f0, t = pw.dio(x, RATE, f0_floor=70, f0_ceil=450, frame_period=FRAME)
    f0 = pw.stonemask(x, f0, t, RATE)
    return f0, pw.cheaptrick(x, f0, t, RATE), pw.d4c(x, f0, t, RATE)


def shout(parts, who):
    f0, sp, ap = parts
    n = len(f0)
    # Quien grita alarga la última vocal.
    voiced = np.flatnonzero(f0 > 0)
    speed = np.ones(n)
    if len(voiced) > 12:
        tail = voiced[int(len(voiced) * 0.72):]
        speed[tail] = who['alarga']
    at = np.interp(np.arange(int(speed.sum())), np.cumsum(speed), np.arange(n))
    i = at.round().astype(int).clip(0, n - 1)
    f0, sp, ap = f0[i].copy(), sp[i], ap[i]
    v = f0 > 0
    if v.any():
        mean = np.exp(np.log(f0[v]).mean())
        t = np.linspace(0, 1, len(f0))
        # Sube de altura, exagera la melodía y tiembla un poco: la voz humana nunca es exacta.
        rng = np.random.default_rng(who['semilla'])
        shake = np.interp(t, np.linspace(0, 1, 40), rng.normal(0, 0.012, 40))
        f0[v] = who['altura'] * (f0[v] / mean) ** 1.35 * (1 + 0.1 * np.sin(np.pi * t[v]) + shake[v])
    bins = sp.shape[1]
    warp = np.arange(bins) / who['garganta']
    lo = warp.clip(0, bins - 1).astype(int)
    k = (warp - lo).clip(0, 1)
    hi = (lo + 1).clip(0, bins - 1)
    sp = np.exp(np.log(sp[:, lo] + 1e-16) * (1 - k) + np.log(sp[:, hi] + 1e-16) * k)
    ap = ap[:, lo] * (1 - k) + ap[:, hi] * k
    f = np.arange(bins) / (bins - 1) * RATE / 2
    # Al gritar sobra energía entre 1 y 4 kHz y faltan graves.
    db = 11 * np.exp(-(np.log2((f + 1) / 2100) / 1.15) ** 2) - 5 * np.exp(-(f / 260) ** 2)
    sp = sp * 10 ** (db / 10)
    ap = np.clip(ap + who['ronca'] * (f / RATE) , 1e-4, 1 - 1e-4)
    y = pw.synthesize(f0, np.ascontiguousarray(sp), np.ascontiguousarray(ap), RATE, FRAME)
    y = sg.sosfilt(sg.butter(2, 160, 'high', fs=RATE, output='sos'), y)
    y *= 0.2 / np.sqrt(np.mean(y[abs(y) > 0.02 * abs(y).max()] ** 2))
    y = np.tanh(y * 1.9) / 1.25
    # Rebote en la ladera de enfrente.
    y = np.concatenate([y, np.zeros(int(0.22 * RATE))])
    soft = sg.sosfilt(sg.butter(1, 2200, 'low', fs=RATE, output='sos'), y)
    for delay, level in ((0.061, 0.17), (0.104, 0.11), (0.163, 0.07)):
        d = int(delay * RATE)
        y[d:] += soft[:-d] * level
    k = int(0.05 * RATE)
    y[-k:] *= np.linspace(1, 0, k)
    y[:60] *= np.linspace(0, 1, 60)
    return y / max(1, abs(y).max() / 0.97)


def mp3(x, path, bitrate):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-b:a', bitrate, str(path)], input=x.astype(np.float32).tobytes(), check=True)


PEOPLE = SPEC['personas']
if MODE == 'frases':
    index, parts, at = {}, [], 0
    for who in PEOPLE:
        mine = index[who['id']] = {}
        for kind, phrases in who['frases'].items():
            mine[kind] = []
            for text in phrases:
                y = shout(analyse(say(who['voz'], text, who['ritmo'])), who)
                mine[kind].append([round(at / RATE, 3), round(len(y) / RATE, 3), text])
                parts += [y, np.zeros(int(0.12 * RATE))]
                at += len(y) + len(parts[-1])
    mp3(np.concatenate(parts), OUT / 'publico.mp3', '40k')
    (OUT / 'publico.json').write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')))
    print(sum(len(p) for m in index.values() for p in m.values()), 'frases', round(at / RATE), 's')
elif MODE == 'nombres':
    (OUT / 'nombres').mkdir(exist_ok=True)
    names = ONLY or SPEC['nombres']
    part, of = map(int, os.environ.get('PARTE', '0/1').split('/'))
    for name in names[part::of]:
        # La voz «ald» pronuncia mal las palabras sueltas: para los nombres se usa «davefx» con el mismo timbre.
        own = [w['voz'].replace('es_MX-ald', 'es_ES-davefx') for w in PEOPLE]
        base = {v: analyse(say(v, f'¡{name}!', 1.0)) for v in set(own)}
        clips = [shout(base[v], w) for v, w in zip(own, PEOPLE)]
        # Todas ocupan lo mismo: la persona n empieza en n/26 del archivo.
        size = max(map(len, clips))
        mp3(np.concatenate([np.pad(c, (0, size - len(c))) for c in clips]), OUT / 'nombres' / f'{slug(name)}.mp3', '32k')
else:
    known = sorted(p.stem for p in (OUT / 'nombres').glob('*.mp3'))
    (OUT / 'nombres.json').write_text(json.dumps(known, separators=(',', ':')))
    print(len(known), 'nombres')
