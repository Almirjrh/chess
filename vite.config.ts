import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// O app é publicado em https://almirjrh.github.io/chess/
const BASE = '/chess/'

export default defineConfig({
  base: BASE,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'Skabush Chess',
        short_name: 'Skabush',
        description: 'Treino de xadrez personalizado rumo a 1000 no chess.com',
        lang: 'pt-BR',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#161512',
        theme_color: '#161512',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Lembretes: push e sincronização periódica (public/notify-sw.js)
        importScripts: ['notify-sw.js'],
        // Engine (wasm) e banco de táticas ficam disponíveis offline
        globPatterns: ['**/*.{js,css,html,png,svg,wasm,json}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/api\.chess\.com\//,
            handler: 'NetworkFirst',
            options: { cacheName: 'chesscom-api', networkTimeoutSeconds: 8 },
          },
        ],
      },
    }),
  ],
})
