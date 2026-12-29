import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// proxy keeps the session cookie same-origin in dev
const api = process.env.VITE_API_TARGET || 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [vue()],
  // loaded on first camera use; pre-bundle it so the dev server does not reload the page then
  optimizeDeps: { include: ['barcode-detector/ponyfill'] },
  server: { proxy: { '/api': api, '/files': api } },
})
