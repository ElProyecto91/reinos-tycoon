#!/usr/bin/env python3
"""Graba las frases del copiloto con la voz libre «davefx» (CC0) de Piper en public/sonidos/copiloto.*

Uso: python3 tools/sonido/voz.py es_ES-davefx-medium.onnx < frases.json
     (frases.json: la lista PHRASES de src/game/copiloto/phrases.ts)
Necesita piper-tts, numpy, scipy y ffmpeg.
"""
import json, re, subprocess, sys
from pathlib import Path
import numpy as np
import scipy.signal as sg
from piper_tts import PiperVoice, SynthesisConfig

OUT = Path(__file__).resolve().parents[2] / 'public' / 'sonidos'
GAP = 0.15
NUM = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis']
voice = PiperVoice.load(sys.argv[1])
rate = voice.config.sample_rate


def spoken(text):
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
for phrase in json.load(sys.stdin):
    x = speak(phrase)
    clips[phrase] = [round(at / rate, 4), round(len(x) / rate, 4)]
    parts += [x, np.zeros(int(GAP * rate))]
    at += len(x) + int(GAP * rate)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(rate), '-ac', '1', '-i', '-', '-b:a', '56k', str(OUT / 'copiloto.mp3')], input=np.concatenate(parts).astype(np.float32).tobytes(), check=True)
json.dump(clips, open(OUT / 'copiloto.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(clips), 'frases', round(at / rate), 's')
