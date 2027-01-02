/** Mantiene la pantalla encendida hasta que se llama a lo que devuelve. El sistema la suelta al salir de la app: se vuelve a pedir al entrar. */
export function keepAwake(): () => void {
  if (!('wakeLock' in navigator)) return () => {};
  let lock: WakeLockSentinel | null = null;
  let done = false;
  const ask = () => {
    if (done || document.hidden) return;
    // Con poca batería el sistema puede negarlo: la pantalla se apagará como siempre.
    navigator.wakeLock.request('screen').then((l) => {
      if (done) void l.release();
      else lock = l;
    }, () => {});
  };
  ask();
  document.addEventListener('visibilitychange', ask);
  return () => {
    done = true;
    document.removeEventListener('visibilitychange', ask);
    void lock?.release();
  };
}
