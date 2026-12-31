import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { BUNDLED_STAGE, STAGE_CACHE } from './src/data/stages/cache';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'icons/icon.svg'],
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
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // El juego y un tramo se precachean; los demás se guardan al correrlos o al pedirlo.
        globPatterns: ['**/*.{js,css,html,png,svg,woff2,webmanifest,json,bin,jpg,webp,mp3}'],
        globIgnores: ['sonidos/nombres/**', '*/hd/**', `stages/!(${BUNDLED_STAGE}|islas)/**`, 'stages/islas/!(gran-canaria|tenerife-lejos)*'],
        // ignoreVary: las texturas se piden con otra cabecera Origin que la descarga y no casarían.
        // Cada piloto solo descarga su nombre, y queda guardado para correr sin conexión.
        runtimeCaching: [{ urlPattern: /\/sonidos\/nombres\/.+/, handler: 'CacheFirst', options: { cacheName: 'nombres', cacheableResponse: { statuses: [200] } } }, { urlPattern: /\/(gente|taller)\/hd\/.+/, handler: 'CacheFirst', options: { cacheName: 'caras', cacheableResponse: { statuses: [200] } } }, { urlPattern: /\/stages\/.+/, handler: 'CacheFirst', options: { cacheName: STAGE_CACHE, cacheableResponse: { statuses: [200] }, matchOptions: { ignoreVary: true } } }],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 3000,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
  },
});
