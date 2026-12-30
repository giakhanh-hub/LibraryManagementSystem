// Serves web/dist the way Vercel does with web/vercel.json: its headers, its 404 and its fallback.
// The browser tests use it, so the Content-Security-Policy of the deployment is in force.
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { root } from '../support.mjs'

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
}

/** `models` maps a file name to a local file, served under /__model/ in place of huggingface.co. */
export async function serve(port, models = {}) {
  const dist = join(root, 'web/dist')
  const { routes } = JSON.parse(readFileSync(join(root, 'web/vercel.json'), 'utf8'))
  const file = async path => {
    const full = join(dist, normalize(path))
    if (!full.startsWith(dist)) return null
    const info = await stat(full).catch(() => null)
    if (info?.isFile()) return full
    return info?.isDirectory() ? file(`${path}/index.html`) : null
  }
  const server = createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    const headers = {}
    const model = path.startsWith('/__model/') ? models[path.slice('/__model/'.length)] : null
    if (model) return response.writeHead(200, { 'Access-Control-Allow-Origin': '*' }).end(await readFile(model))
    let status = 200
    let found = null
    for (const route of routes) {
      if (route.handle === 'filesystem') {
        found = await file(path)
        if (found) break
      } else if (new RegExp(`^${route.src}$`).test(path)) {
        Object.assign(headers, route.headers)
        if (route.status) { status = route.status; break }
        if (route.dest) { found = await file(route.dest); break }
      }
    }
    if (!found) return response.writeHead(status === 200 ? 404 : status, headers).end()
    response.writeHead(status, { ...headers, 'Content-Type': TYPES[extname(found)] ?? 'application/octet-stream' })
    response.end(await readFile(found))
  })
  await new Promise(done => server.listen(port, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() }
}
