import { cpSync, createReadStream, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// proxy keeps the session cookie same-origin in dev
const api = process.env.VITE_API_TARGET || 'http://127.0.0.1:8000'

/** The browser demo serves the book covers of the full-stack seed, without keeping a second copy. */
function demoCovers() {
  const covers = resolve(import.meta.dirname, '../db/demo/covers')
  let output
  return {
    name: 'demo-covers',
    configResolved(config) { output = resolve(config.root, config.build.outDir) },
    configureServer(server) {
      server.middlewares.use('/demo-covers', (request, response, next) => {
        const name = request.url.split('?')[0].slice(1)
        if (!/^demo-\d+\.jpg$/.test(name) || !existsSync(join(covers, name))) return next()
        response.setHeader('Content-Type', 'image/jpeg')
        createReadStream(join(covers, name)).pipe(response)
      })
    },
    closeBundle() { cpSync(covers, join(output, 'demo-covers'), { recursive: true }) },
  }
}

export default defineConfig(({ mode }) => {
  // VITE_APP_MODE=demo (or `vite --mode demo`): no server, everything runs in the browser
  const demo = mode === 'demo' || process.env.VITE_APP_MODE === 'demo'
  return {
    plugins: [vue(), demo && demoCovers()],
    // a constant, so the full-stack build leaves the demo code out
    define: { 'import.meta.env.VITE_APP_MODE': JSON.stringify(demo ? 'demo' : '') },
    // and never reads it: the model runtime would otherwise be copied into the build
    resolve: { alias: { '@demo': resolve(import.meta.dirname, demo ? 'src/demo/index.js' : 'src/demo/none.js') } },
    // pre-bundled so the dev server does not reload the page when a later screen first needs them
    optimizeDeps: { include: ['barcode-detector/ponyfill', '@lucide/vue'] },
    server: demo ? {} : { proxy: { '/api': api, '/files': api } },
  }
})
