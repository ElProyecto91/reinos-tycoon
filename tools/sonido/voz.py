#!/usr/bin/env python3
"""Graba las frases del copiloto con voces libres de Piper: «davefx» (CC0) en español y «bryce» (dominio público) en inglés.

Uso: python3 tools/sonido/voz.py es_ES-davefx-medium.onnx copiloto < frases.json
     python3 tools/sonido/voz.py en_US-bryce-medium.onnx copiloto-en < frases.json
     (frases.json: cada frase de PHRASES, en src/game/copiloto/phrases.ts, con lo que se lee: {"Izquierda 3": "Left 3"})
Necesita piper-tts, numpy, scipy y ffmpeg.
"""
import json, re, subprocess, sys
from pathlib import Path
import numpy as np
import scipy.signal as sg
from piper_tts import PiperVoice, SynthesisConfig

OUT = Path(__file__).resolve().parents[2] / 'public' / 'sonidos'
GAP = 0.15
voice = PiperVoice.load(sys.argv[1])
name = sys.argv[2]
english = name.endswith('-en')
NUM = ['', 'one', 'two', 'three', 'four', 'five', 'six'] if english else ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis']
rate = voice.config.sample_rate


def distance(n):
    """Como lo cantan en inglés: 120 «one twenty», 1500 «fifteen hundred»."""
    if n % 1000 == 0:
        return f'{n // 1000} thousand'
    if n % 100 == 0:
        return f'{n // 100} hundred'
    return f'{n // 100} {n % 100}' if n > 100 else str(n)


def spoken(text):
    if english and text.isdigit():
        return distance(int(text)) + '.'
    text = re.sub(r'\b([1-6])\b', lambda m: NUM[int(m[1])], text)
    return text + (',' if re.search(r'[a-z] (y|larga|\w+)$', text) and not text.startswith('no ') else '.')


def speak(text):
    x = np.concatenate([c.audio_float_array for c in voice.synthesize(spoken(text), SynthesisConfig(length_scale=1.0 if text[0].isupper() else 0.9, noise_scale=0.45, noise_w_scale=0.3))])
    env = np.convolve(abs(x), np.ones(256) / 256, 'same')
    on = np.flatnonzero(env > 0.004)
    x = x[max(0, on[0] - int(0.04 * rate)):on[-1] + int(0.07 * rate)]
    # Mismo volumen percibido en todas, y picos domados para que suene fuerte sin saturar.
    x = sg.sosfiltfilt(sg.butter(2, 110, 'high', fs=rate, output='sos'), x)
    x *= 0.2 / np.sqrt(np.mean(x[abs(x) > 0.02] ** 2))
    x = np.tanh(x * 1.6) / 1.15
    k = int(0.008 * rate)
    x[:k] *= np.linspace(0, 1, k)
    x[-k:] *= np.linspace(1, 0, k)
    return x


clips, parts, at = {}, [], 0
for phrase, text in json.load(sys.stdin).items():
    x = speak(text)
    clips[phrase] = [round(at / rate, 4), round(len(x) / rate, 4)]
    parts += [x, np.zeros(int(GAP * rate))]
    at += len(x) + int(GAP * rate)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(rate), '-ac', '1', '-i', '-', '-b:a', '56k', str(OUT / f'{name}.mp3')], input=np.concatenate(parts).astype(np.float32).tobytes(), check=True)
json.dump(clips, open(OUT / f'{name}.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(clips), 'frases', round(at / rate), 's')
