/** Captura el aviso de instalación de la PWA (Chrome/Edge/Android). */
interface InstallPrompt extends Event {
  prompt(): Promise<void>;
}

let prompt: InstallPrompt | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  prompt = e as InstallPrompt;
});

export const canInstall = () => prompt !== null;
export const install = async () => {
  await prompt?.prompt();
  prompt = null;
};
