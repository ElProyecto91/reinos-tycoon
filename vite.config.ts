import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { BUNDLED_STAGE, STAGE_CACHE } from './src/data/stages/cache';

/**
 * El motor de físicas trae su WebAssembly escrito como texto dentro del JavaScript (4,1 MB que hay que leer y
 * descodificar en cada arranque). Al compilar se usa el mismo binario como archivo aparte: 3 MB que el navegador
 * compila mientras llegan. Son idénticos byte a byte, así que las físicas no cambian.
 */
const physicsBinary = (): Plugin => ({
  name: 'fisicas-binario',
  apply: 'build',
  transform(code, id) {
    if (!id.endsWith('/rapier3d-compat/dist/rapier.mjs')) return null;
    let found = 0;
    const out = code.replace(/\w+\.toByteArray\("[A-Za-z0-9+/=]+"\)\.buffer/, () => (found++, 'fetch(__binario)'));
    if (!found) this.error('rapier3d-compat ha cambiado: revisa el complemento fisicas-binario');
    return { code: `import __binario from '${id.replace('rapier.mjs', 'rapier_wasm3d_bg.wasm')}?url';\n${out}`, map: null };
  },
});

export default defineConfig({
  base: './',
  plugins: [
    physicsBinary(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Los iconos grandes los pide el sistema al instalar, con conexión: no hace falta guardarlos para jugar.
      includeManifestIcons: false,
      manifest: {
        name: 'Rally Canarias',
        short_name: 'Rally Canarias',
        description: 'Rally 3D privado por turnos en carreteras reales de las islas.',
        lang: 'es',
        start_url: './',
        scope: './',
        display: 'fullscreen',
        orientation: 'any',
        background_color: '#0b0d10',
        theme_color: '#0b0d10',
        icons: [
          // En pequeño el rótulo no se lee: el coche solo.
          { src: 'icons/coche-48.png', sizes: '48x48', type: 'image/png' },
          { src: 'icons/coche-96.png', sizes: '96x96', type: 'image/png' },
          { src: 'icons/logo-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/logo-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/logo-recortable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Enseña los avisos de la liga.
        importScripts: ['avisos-sw.js'],
        // El juego y un tramo se precachean; los demás se guardan al correrlos o al pedirlo.
        globPatterns: ['**/*.{js,css,html,png,svg,woff2,webmanifest,json,bin,jpg,webp,mp3,wasm}'],
        globIgnores: ['avisos-sw.js', 'icons/logo-{512,recortable-512,apple-180}.png', 'sonidos/nombres/**', 'sonidos/copiloto-en.*', '*/hd/**', 'taller/{nave.*,sala.webp,suelo.webp,utillaje.webp,entorno.webp}', 'sonidos/taller.*', `stages/!(${BUNDLED_STAGE}|islas)/**`, 'stages/islas/!(gran-canaria.*|tenerife-lejos.*)'],
        // La nave del taller (2 MB) solo la baja quien entra en una liga, que necesita conexión de todas formas.
        // ignoreVary: las texturas se piden con otra cabecera Origin que la descarga y no casarían.
        // Cada piloto solo descarga su nombre (y el copiloto inglés quien juega en inglés), y queda guardado para correr sin conexión.
        runtimeCaching: [{ urlPattern: /\/sonidos\/(nombres\/|copiloto-en).+/, handler: 'CacheFirst', options: { cacheName: 'nombres', cacheableResponse: { statuses: [200] } } }, { urlPattern: /\/(gente|taller)\/hd\/.+/, handler: 'CacheFirst', options: { cacheName: 'caras', cacheableResponse: { statuses: [200] } } }, { urlPattern: /\/(taller\/(nave|sala|suelo|utillaje|entorno)|sonidos\/taller)\..+/, handler: 'StaleWhileRevalidate', options: { cacheName: 'taller', cacheableResponse: { statuses: [200] } } }, { urlPattern: /\/stages\/.+/, handler: 'CacheFirst', options: { cacheName: STAGE_CACHE, cacheableResponse: { statuses: [200] }, matchOptions: { ignoreVary: true } } }],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    // Aparte y con nombre fijo por contenido: publicar un cambio del juego no obliga a volver a bajar las bibliotecas.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'tres', test: /node_modules[\\/]three[\\/]/ }, { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }] } } },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
  },
});
