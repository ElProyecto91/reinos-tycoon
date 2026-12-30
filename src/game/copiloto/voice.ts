/** Voz del copiloto con SpeechSynthesis (gratuita, del propio dispositivo). */
export class CopilotVoice {
  enabled = true;
  volume = 1;
  private voice: SpeechSynthesisVoice | null = null;

  get available() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  private pick() {
    const voices = window.speechSynthesis.getVoices();
    // Preferimos voces locales: funcionan sin conexión.
    this.voice =
      voices.find((v) => v.lang === 'es-ES' && v.localService) ??
      voices.find((v) => v.lang.startsWith('es') && v.localService) ??
      voices.find((v) => v.lang.startsWith('es')) ??
      null;
  }

  say(text: string) {
    if (!this.available || !this.enabled || this.volume <= 0) return;
    if (!this.voice) this.pick();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = this.voice?.lang ?? 'es-ES';
    if (this.voice) u.voice = this.voice;
    u.rate = 1.35;
    u.volume = this.volume;
    if (window.speechSynthesis.pending) window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  stop() {
    if (this.available) window.speechSynthesis.cancel();
  }
}
