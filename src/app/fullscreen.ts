import { useSettings } from '../stores/settings';

export const usesTouch = () => {
  const { touch } = useSettings.getState();
  return touch === 'si' || (touch === 'auto' && window.matchMedia('(pointer: coarse)').matches);
};

/** La pantalla completa solo se puede pedir desde un gesto del usuario. */
export function enterFullscreen() {
  if (usesTouch()) void document.documentElement.requestFullscreen?.().catch(() => {});
}
