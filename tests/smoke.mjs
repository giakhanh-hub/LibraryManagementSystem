// Checks a running deployment that was seeded with demo data:
//   SMOKE_URL=http://localhost:8080 DEMO_PASSWORD=... node --test tests/smoke.mjs
// It adds a category and lends one book, so do not point it at real data.
// SMOKE_STATE=<file> remembers what was added; run again after recreating the containers to prove it survived.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG, root, temporaryDirectory } from './support.mjs'
import { labelVideo } from './label-video.mjs'

const require = createRequire(join(root, 'web/package.json'))
const { chromium } = require('playwright')

const URL_BASE = (process.env.SMOKE_URL ?? 'http://localhost:8080').replace(/\/$/, '')
const PASSWORD = process.env.DEMO_PASSWORD
const STATE = process.env.SMOKE_STATE
const earlier = STATE && existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : null
assert.ok(PASSWORD, 'set DEMO_PASSWORD to the value the deployment was seeded with')

let browser, context, page, folder, copy
const problems = []

async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {}
  if (method !== 'GET') {
    const session = await (await context.request.get(`${URL_BASE}/api/session`)).json()
    Object.assign(headers, { 'X-CSRF-Token': session.data.csrf, Origin: URL_BASE })
  }
  const response = await context.request.fetch(URL_BASE + path, { method, headers, data: body, multipart: form })
  const payload = await response.json()
  assert.ok(response.ok(), `${method} ${path}: ${response.status()} ${payload.message}`)
  return payload.data
}

before(async () => {
  folder = temporaryDirectory()
  // the camera needs its video before the browser starts, so ask for a free copy first
  const probe = await chromium.launch()
  context = await probe.newContext()
  await api('/api/session', { method: 'POST', body: { login: 'admin001', password: PASSWORD } })
  const list = await api('/api/copies?state=available')
  copy = list.items[0]
  await probe.close()

  const video = join(folder.path, 'label.y4m')
  writeFileSync(video, labelVideo([copy.barcode]))
  browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] })
  context = await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: 'vi-VN' })
  page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => problems.push(error.message))
  page.on('console', message => {
    if (['error', 'warning'].includes(message.type()) && !message.text().startsWith('Failed to load resource')) problems.push(message.text())
  })
})

after(async () => {
  await browser?.close()
  folder?.remove()
})

describe('deployment', () => {
  test('serves the client with its security headers', async () => {
    const response = await page.goto(`${URL_BASE}/`)
    assert.equal(response.status(), 200)
    assert.match(response.headers()['content-security-policy'], /default-src 'self'/)
    assert.equal(response.headers()['x-frame-options'], 'DENY')
  })

  test('signs in with a protected cookie and shows the dashboard', async () => {
    await page.fill('[name=login]', 'admin001')
    await page.fill('[name=password]', PASSWORD)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await page.getByRole('heading', { name: 'Cần xử lý' }).waitFor()
    const cookie = (await context.cookies()).find(item => item.name === 'library_session')
    assert.equal(cookie.httpOnly, true)
    assert.equal(cookie.sameSite, 'Lax')
  })

  test('keeps what an earlier run added', { skip: !earlier && 'no earlier run recorded' }, async () => {
    const { items } = await api('/api/categories?limit=20')
    assert.ok(items.some(item => item.name === earlier.category), earlier.category)
    const cover = await context.request.get(`${URL_BASE}/files/cover/${earlier.cover}`)
    assert.equal(cover.status(), 200)
  })

  test('stores an uploaded cover and serves it back', async () => {
    const stamp = String(Date.now()).slice(-8)
    const category = `Thử triển khai ${stamp}`
    await api('/api/categories', { method: 'POST', body: { code: `S${stamp}`, name: category, position: '90' } })
    const { items } = await api('/api/categories?limit=20')
    const book = await api('/api/books', { method: 'POST', form: {
      name: `Sách thử ${stamp}`, author: 'Kiểm thử', category_id: String(items.find(item => item.name === category).id),
      quantity: '1', shelf: 'T-01', cover: { name: 'bia.png', mimeType: 'image/png', buffer: PNG },
    } })
    const saved = await api(`/api/books/${book.id}`)
    const cover = await context.request.get(`${URL_BASE}/files/cover/${saved.cover}`)
    assert.equal(cover.status(), 200)
    assert.equal(cover.headers()['content-type'], 'image/png')
    if (STATE) writeFileSync(STATE, JSON.stringify({ category, cover: saved.cover }))
  })

  test('reads a barcode with the camera under the content security policy', async () => {
    await page.goto(`${URL_BASE}/#/muon-sach`)
    await page.locator('.scan-row input').fill('M0000010')
    await page.keyboard.press('Enter')
    await page.getByText('Quét mã sách').first().waitFor()
    await page.getByRole('button', { name: 'Camera' }).click()
    await page.locator('main table tbody tr').filter({ hasText: copy.copy_code }).waitFor()
  })

  test('logs no script or policy errors', () => assert.deepEqual(problems, []))
})
