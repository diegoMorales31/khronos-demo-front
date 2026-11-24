/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

import { cloudflare } from '@cloudflare/vite-plugin'

// The API has no CORS config, so in development every /api call goes through this proxy
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [
      react(),
      // Installable app: manifest plus the service worker in src/sw.ts. The worker is only built
      // for production (npm run build / preview); the dev server runs without it
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        injectRegister: false,
        manifest: {
          name: 'Khronos',
          short_name: 'Khronos',
          description: 'Turnos, horas, caja e inventario de tu local',
          lang: 'es',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          theme_color: '#1f1b16',
          background_color: '#f8f7f5',
          icons: [
            { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,ico}'] },
      }),
      cloudflare(),
    ],
    server: {
      port: 5173,
      proxy: {
        '/api': { target: env.KHRONOS_API_URL || 'http://localhost:8080', changeOrigin: true },
      },
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      restoreMocks: true,
      // The session is kept in localStorage, which jsdom keeps across the tests of a file
      setupFiles: ['src/test/setup.ts'],
      // Tests leave CSS out, except the stylesheet, which a test checks for what would widen a phone's page
      css: { include: [/app\.css/] },
    },
  }
})
