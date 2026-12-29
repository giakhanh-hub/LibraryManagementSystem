// Shared test harness: fresh test database, PHP servers, SMTP capture and an API client.
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = resolve(fileURLToPath(import.meta.url), '../..')
export const PHP = process.env.PHP_BIN || 'php'
export const PASSWORD = `T3st-${Math.random().toString(36).slice(2, 10)}`

/** Plain SMTP server that keeps what it receives. */
export async function mailServer() {
  const messages = []
  const state = { fail: false }
  const server = createServer(socket => {
    let buffer = ''
    let data = null
    let to = ''
    socket.on('error', () => {})
    socket.write('220 test\r\n')
    socket.on('data', chunk => {
      buffer += chunk
      let index
      while ((index = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        if (data !== null) {
          if (line === '.') {
            const body = data.join('\n').split('\n\n').slice(1).join('')
            messages.push({ to, raw: data.join('\n'), body: Buffer.from(body.replace(/\s/g, ''), 'base64').toString() })
            data = null
            socket.write('250 ok\r\n')
          } else data.push(line)
          continue
        }
        if (/^RCPT TO:/i.test(line)) to = line.slice(line.indexOf('<') + 1, line.indexOf('>'))
        if (state.fail && /^MAIL FROM/i.test(line)) socket.write('451 unavailable\r\n')
        else if (/^DATA/i.test(line)) { data = []; socket.write('354 go\r\n') }
        else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n')
        else socket.write('250 ok\r\n')
      }
    })
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  return { messages, state, port: server.address().port, close: () => server.close() }
}

export function environment(extra = {}) {
  return {
    ...process.env,
    DB_NAME: process.env.TEST_DB_NAME || 'library_management_system_test',
    DEMO_PASSWORD: PASSWORD,
    ...extra,
  }
}

export function install(env) {
  execFileSync(PHP, [join(root, 'db/install.php'), '--fresh'], { env, stdio: 'pipe' })
}

export function sql(env, statement, params = []) {
  const out = execFileSync(PHP, [join(root, 'tests/sql.php')], { env, input: JSON.stringify([statement, params]) })
  return JSON.parse(out)
}

export async function phpServer(env, port) {
  const child = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', 'api/public', 'api/public/index.php'], { cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'] })
  let log = ''
  child.stderr.on('data', chunk => { log += chunk })
  const url = `http://127.0.0.1:${port}`
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`${url}/api/session`)
      return { url, stop: () => child.kill(), log: () => log }
    } catch { await new Promise(done => setTimeout(done, 100)) }
  }
  child.kill()
  throw new Error(`PHP did not start: ${log}`)
}

export function temporaryDirectory() {
  const path = mkdtempSync(join(tmpdir(), 'library-test-'))
  return { path, remove: () => rmSync(path, { recursive: true, force: true }) }
}

/** Cookie and CSRF aware client, one per signed-in person. */
export function client(base) {
  let cookie = ''
  let csrf = ''
  async function call(method, path, body, options = {}) {
    if (method !== 'GET' && !csrf && options.csrf === undefined) await call('GET', '/api/session')
    const headers = { ...options.headers }
    if (cookie) headers.Cookie = cookie
    if (method !== 'GET') headers['X-CSRF-Token'] = options.csrf ?? csrf
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(body)
    }
    const response = await fetch((options.base || base) + path, { method, headers, body, redirect: 'manual' })
    const set = response.headers.get('set-cookie')
    if (set) cookie = [...set.matchAll(/library_session=([^;,]*)/g)].map(m => `library_session=${m[1]}`).at(-1) ?? cookie
    const text = await response.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    if (json?.data?.csrf) csrf = json.data.csrf
    return { status: response.status, data: json?.data, errors: json?.errors ?? {}, message: json?.message, text, headers: response.headers }
  }
  return {
    get: (path, options) => call('GET', path, undefined, options),
    post: (path, body, options) => call('POST', path, body, options),
    delete: (path, options) => call('DELETE', path, undefined, options),
    login: (login, password = PASSWORD) => call('POST', '/api/session', { login, password }),
  }
}

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpKIgAAAABJRU5ErkJggg==', 'base64')

export function form(fields, files = {}) {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.append(name, value)
  for (const [name, [content, filename, type]] of Object.entries(files)) data.append(name, new Blob([content], { type }), filename)
  return data
}
