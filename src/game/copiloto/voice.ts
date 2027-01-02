import { currentLanguage, locale, tr } from '../../i18n';
import type { AudioEngine } from '../audio/audioEngine';

/** Cada frase grabada: segundo donde empieza y duración dentro de `copiloto.mp3`. */
export type CopilotClips = Record<string, [number, number]>;

/** Voz del copiloto: grabaciones propias y, si faltan, la voz del dispositivo. */
export class CopilotVoice {
  enabled = true;
  /** 0-1, independiente del volumen del juego. */
  volume = 1;
  private voice: SpeechSynthesisVoice | null = null;

  constructor(private readonly audio: AudioEngine) {}

  private get synth() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  }

  private pick(synth: SpeechSynthesis) {
    const voices = synth.getVoices();
    // Preferimos voces locales: funcionan sin conexión.
    this.voice =
      voices.find((v) => v.lang === locale() && v.localService) ??
      voices.find((v) => v.lang.startsWith(currentLanguage()) && v.localService) ??
      voices.find((v) => v.lang.startsWith(currentLanguage())) ??
      null;
  }

  say(phrases: string[]) {
    if (!this.enabled || this.volume <= 0 || this.audio.speak(phrases)) return;
    const synth = this.synth;
    if (!synth) return;
    if (!this.voice) this.pick(synth);
    const u = new SpeechSynthesisUtterance(phrases.map(tr).join(', '));
    u.lang = this.voice?.lang ?? locale();
    if (this.voice) u.voice = this.voice;
    u.rate = 1.35;
    u.volume = this.volume;
    u.onstart = () => this.audio.duck(phrases.length * 0.8);
    if (synth.pending) synth.cancel();
    synth.speak(u);
  }

  stop() {
    this.audio.hush();
    this.synth?.cancel();
  }
}
