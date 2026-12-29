import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// In development the API is reached through the same origin, so the session cookie just works.
const api = process.env.VITE_API_TARGET || 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [vue()],
  server: { proxy: { '/api': api, '/files': api } },
})
