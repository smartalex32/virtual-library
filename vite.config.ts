import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      manifest: false,
      injectRegister: 'script',
      workbox: {
        globPatterns: ['**/*.{html,css,js,woff2,svg}'],
        // Only the guest app shell is available offline.
        navigateFallbackAllowlist: [/^\/(?:index\.html)?(?:\?|$)/],
      },
    }),
  ],
})
