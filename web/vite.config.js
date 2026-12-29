import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// proxy keeps the session cookie same-origin in dev
const api = process.env.VITE_API_TARGET || 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [vue()],
  // pre-bundled so the dev server does not reload the page when a later screen first needs them
  optimizeDeps: { include: ['barcode-detector/ponyfill', '@lucide/vue'] },
  server: { proxy: { '/api': api, '/files': api } },
})
