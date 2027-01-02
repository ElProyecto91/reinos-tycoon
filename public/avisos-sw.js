// Parte del service worker que enseña los avisos. Lo carga sw.js.
self.addEventListener('push', (event) => {
  let m = {};
  try { m = event.data.json(); } catch { /* un aviso ilegible se enseña con el texto general */ }
  event.waitUntil((async () => {
    // El juego deja aquí el idioma elegido (src/i18n).
    const lang = await caches.match('idioma', { cacheName: 'idioma' }).then((r) => r?.text()).catch(() => null);
    const text = lang === 'en' ? { title: m.title, body: 'There is news in your league.', ...m.en } : m;
    await self.registration.showNotification(text.title || 'Rally Canarias', {
      body: text.body || 'Hay novedades en tu liga.', tag: m.tag, icon: 'icons/logo-192.png', badge: 'icons/aviso.png', lang: lang === 'en' ? 'en' : 'es', data: { url: m.url || '#campeonatos' },
    });
  })());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Solo se abren páginas de este juego.
  const hash = String(event.notification.data?.url ?? '');
  const url = new URL(hash.startsWith('#') ? hash : './', self.registration.scope).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Una carrera a medias (quizá oficial) no se toca: se abre otra ventana.
    const free = open.find((c) => !c.url.includes('#carrera'));
    if (!free) return self.clients.openWindow(url);
    await free.focus().catch(() => {});
    free.postMessage({ abrir: new URL(url).hash });
  })());
});
