// The browser demo in real browsers: the production build, served with the headers of web/vercel.json.
// No PHP, database or Python is running, and any request to /api counts as a failure.
//   node --test tests/demo/e2e.test.mjs
// DEMO_URL       test a deployed copy instead of a local build (use DEMO_MODEL=1 for the model)
// DEMO_BROWSER   chromium (default), chrome, msedge, firefox or webkit
// DEMO_MODEL=1   also run the real search model (135 MB from huggingface.co), or give
// DEMO_MODEL_DIR a folder that already holds its three files
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { root, temporaryDirectory } from '../support.mjs'
import { labelVideo } from '../label-video.mjs'
import { serve } from './static-server.mjs'

const require = createRequire(join(root, 'web/package.json'))
const playwright = require('playwright')

const NAME = process.env.DEMO_BROWSER || 'chromium'
// installed Chrome and Edge are Chromium with another channel
const CHANNEL = ['chrome', 'msedge'].includes(NAME) ? NAME : undefined
const ENGINE = CHANNEL ? 'chromium' : NAME
const MODEL_DIR = process.env.DEMO_MODEL_DIR
const WITH_MODEL = Boolean(MODEL_DIR || process.env.DEMO_MODEL)
const PORT = 5190
const LOCAL_MODEL = MODEL_DIR ? Object.fromEntries(Object.entries({
  'model_qint8_avx512_vnni.onnx': 'model.onnx', 'tokenizer.json': 'tokenizer.json', 'tokenizer_config.json': 'tokenizer_config.json',
}).map(([name, file]) => [name, join(MODEL_DIR, file)])) : {}

let server, browser, context, page, files
const problems = []
const requests = []

before(async () => {
  if (!process.env.DEMO_SKIP_BUILD && !process.env.DEMO_URL) {
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'demo'], { cwd: join(root, 'web'), stdio: 'pipe' })
  }
  server = process.env.DEMO_URL ? { url: process.env.DEMO_URL.replace(/\/$/, ''), close() {} } : await serve(PORT, LOCAL_MODEL)
  browser = await playwright[ENGINE].launch({ channel: CHANNEL })
  files = temporaryDirectory()
})
after(async () => {
  await browser?.close()
  server?.close()
  files?.remove()
})

/** A new visitor: empty storage. */
async function visitor(options = {}, of = browser) {
  const opened = await of.newContext({ viewport: { width: 1366, height: 860 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', acceptDownloads: true, ...options })
  opened.setDefaultTimeout(15000)
  // the model is large and comes from another site: tests that want it say so
  await opened.route('https://huggingface.co/**', route => route.abort())
  opened.on('request', request => requests.push(request.url()))
  opened.on('page', watch)
  return opened
}
function watch(tab) {
  tab.on('pageerror', error => problems.push(`${tab.url()} ${error.message}`))
  tab.on('crash', () => problems.push(`${tab.url()} the page crashed`))
  tab.on('console', message => {
    if (message.type() === 'error' && !/Failed to load resource|huggingface\.co/.test(message.text())) problems.push(`${tab.url()} ${message.text()}`)
  })
  tab.on('response', response => { if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`) })
}

const go = (path, tab = page) => tab.goto(`${server.url}/#${path}`)
// the router follows the address only once the first screen is up, which takes longer over a real network
const reload = async (tab = page) => {
  await tab.reload()
  await tab.locator('main h1').first().waitFor()
}
const see = (text, tab = page) => tab.getByText(text, { exact: false }).first().waitFor()
const button = (name, tab = page) => tab.getByRole('button', { name, exact: true })
const figure = label => page.locator('.figures > div', { has: page.getByText(label, { exact: true }) }).locator('dd').first().innerText()
const rows = () => page.locator('main table').first().locator('tbody tr')
const scan = async code => {
  await page.locator('.scan-row input').fill(code)
  await page.keyboard.press('Enter')
}
const shot = async name => {
  if (!process.env.SCREENSHOTS) return
  mkdirSync(process.env.SCREENSHOTS, { recursive: true })
  await page.screenshot({ path: join(process.env.SCREENSHOTS, `demo-${name}.png`) })
}
async function enter(role, tab = page) {
  await go('/dang-nhap', tab)
  await button(`Vào với vai trò ${role}`, tab).click()
  await tab.locator('.account-button').waitFor()
}
async function switchTo(role) {
  const before = await page.locator('.account-name').textContent()
  await page.locator('.account-button').click()
  await button(`Chuyển sang ${role}`).click()
  await page.waitForFunction(name => (document.querySelector('.account-name')?.textContent ?? name) !== name, before)
}

/** What the browser has stored, read straight from IndexedDB. */
const stored = (tab = page) => tab.evaluate(async () => {
  const done = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
  const db = await done(indexedDB.open('library-demo'))
  const out = {}
  for (const name of ['members', 'books', 'copies', 'loans', 'reservations']) out[name] = await done(db.transaction(name).objectStore(name).getAll())
  db.close()
  return out
})
/** Readers with nothing borrowed, and copies anyone may borrow. */
function onTheShelf(data) {
  const open = data.loans.filter(l => l.returned_on === null)
  const reserved = new Set(data.reservations.filter(r => ['waiting', 'ready'].includes(r.state)).map(r => r.book_id))
  const lent = new Set(open.map(l => l.copy_id))
  const readers = data.members.filter(m => m.state === 'active' && !open.some(l => l.member_id === m.id)
    && !data.reservations.some(r => r.member_id === m.id && ['waiting', 'ready'].includes(r.state)))
  const copies = data.copies.filter(c => c.service === 'in_service' && !lent.has(c.id) && !reserved.has(c.book_id))
  return { readers, copies: [...new Map(copies.map(c => [c.book_id, c])).values()] }
}
const card = member => `M${String(member.id).padStart(7, '0')}`

describe(`a visitor on ${NAME}`, () => {
  before(async () => {
    context = await visitor()
    page = await context.newPage()
  })
  after(() => context.close())

  test('chooses a role and sees figures computed from this browser', async () => {
    await go('/')
    await go('/dang-nhap')
    await see('Chế độ demo — Dữ liệu được lưu trên trình duyệt này.')
    await shot('login')
    await enter('thủ thư')
    await see('Trong khoảng thời gian')
    const data = await stored()
    assert.equal(await figure('Đầu sách'), String(data.books.length))
    assert.equal(await figure('Đang được mượn'), String(data.loans.filter(l => l.returned_on === null).length))
    await shot('dashboard')
  })

  test('lends at the desk, keeps it after a reload, and takes it back', async () => {
    const { readers, copies } = onTheShelf(await stored())
    const [reader] = readers
    const [copy] = copies
    await go('/muon-sach')
    await scan(card(reader))
    await see('Quét mã sách')
    await scan(copy.barcode)
    await see('Sách đang chọn (1)')
    await button('Cho mượn 1 cuốn').click()
    await see(`Đã cho ${reader.full_name} mượn 1 cuốn.`)
    const open = async () => (await stored()).loans.filter(l => l.copy_id === copy.id && l.returned_on === null).length
    assert.equal(await open(), 1)

    await reload()
    await go(`/ban-sao/${copy.id}`)
    await see(reader.full_name)

    await go('/tra-sach')
    await page.getByLabel('Trả liên tục').check()
    await scan(copy.barcode)
    await see('Đã nhận trong phiên này (1)')
    assert.equal(await open(), 0)
  })

  test('adds a book, and the text typed into it stays text', async () => {
    await go('/sach/them')
    await page.waitForSelector('[name=quantity]')
    await page.selectOption('[name=category_id]', '1')
    await page.fill('[name=name]', '<img src=x onerror=alert(1)>')
    await page.fill('[name=author]', 'Tác giả thử')
    await page.fill('[name=quantity]', '2')
    const image = join(files.path, 'bia.png')
    writeFileSync(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpKIgAAAABJRU5ErkJggg==', 'base64'))
    await page.setInputFiles('[name=cover]', image)
    await button('Xác nhận').click()
    await button('Đăng ký').click()
    await see('Đã thêm sách vào kho.')
    await go('/sach')
    await see('<img src=x onerror=alert(1)>')
    assert.equal(await page.locator('main img[src="x"]').count(), 0)
    assert.ok((await rows().first().locator('img').getAttribute('src')).startsWith('data:image/png'))
  })

  test('downloads the reports the page builds itself', async () => {
    await go('/bao-cao')
    for (const [label, extension, signature] of [['Tải CSV', 'csv', 'efbbbf'], ['Tải Excel', 'xlsx', '504b0304']]) {
      const [download] = await Promise.all([page.waitForEvent('download'), button(label).click()])
      assert.ok(download.suggestedFilename().endsWith(`.${extension}`), download.suggestedFilename())
      const bytes = readFileSync(await download.path())
      assert.ok(bytes.toString('hex').startsWith(signature))
    }
  })

  test('switches to the reader, who reserves a title that is out', async () => {
    await switchTo('bạn đọc')
    const data = await stored()
    const me = data.members.find(m => m.email === 'minh.anh@example.com')
    const lent = new Set(data.loans.filter(l => l.returned_on === null).map(l => l.copy_id))
    const busy = new Set([
      ...data.loans.filter(l => l.member_id === me.id && l.returned_on === null).map(l => l.book_id),
      ...data.reservations.filter(r => r.member_id === me.id && ['waiting', 'ready'].includes(r.state)).map(r => r.book_id),
    ])
    const title = data.books.find(b => !busy.has(b.id) && data.copies.some(c => c.book_id === b.id && lent.has(c.id))
      && data.copies.every(c => c.book_id !== b.id || c.service !== 'in_service' || lent.has(c.id)))
    assert.ok(title, 'the sample data has a title with every copy out')
    await go(`/tra-cuu?book=${title.id}`)
    await button('Đặt trước').click()
    await see('Đã đặt trước.')
    const waiting = (await stored()).reservations.filter(r => r.member_id === me.id && r.book_id === title.id && r.state === 'waiting')
    assert.equal(waiting.length, 1)
    await go('/sach-cua-toi')
    await see(title.title)
    // no password is kept, so the profile offers no form to change one
    await go('/ho-so')
    await see('Bản demo không lưu mật khẩu nên không đổi được.')
    assert.equal(await page.locator('[name=current_password]').count(), 0)
    await shot('reader')
  })

  test('keeps a second tab in step', async () => {
    await switchTo('thủ thư')
    const other = await context.newPage()
    await go('/', other)
    await other.locator('.account-button').waitFor()
    await switchTo('bạn đọc')
    // the other tab reloads itself and shows the same account
    await other.getByText('Sách của tôi').first().waitFor()
    await other.close()
    await switchTo('thủ thư')
  })

  test('restores the sample data after asking', async () => {
    await go('/')
    await see('Trong khoảng thời gian')
    const changed = (await stored()).books.length
    await button('Khôi phục dữ liệu').click()
    await page.locator('dialog').getByRole('button', { name: 'Hủy' }).click()
    assert.equal((await stored()).books.length, changed)
    await button('Khôi phục dữ liệu').click()
    await page.locator('dialog').getByRole('button', { name: 'Khôi phục' }).click()
    await see('Đã khôi phục dữ liệu demo.')
    assert.equal((await stored()).books.length, changed - 1)
  })

  test('says so and replaces data left by an older version', async () => {
    await page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('library-demo')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const transaction = db.transaction('meta', 'readwrite')
        const store = transaction.objectStore('meta')
        const read = store.get('seed')
        read.onsuccess = () => store.put({ key: 'seed', value: { ...read.result.value, version: 0 } })
        transaction.oncomplete = () => { db.close(); resolve() }
      }
    }))
    await reload()
    await see('Bản demo có dữ liệu mới')
  })

  test('falls back to keyword search when the model cannot be loaded', async () => {
    await go('/tra-cuu?mode=semantic&q=Python')
    await see('Tìm theo ngữ nghĩa chưa sẵn sàng. Đang dùng tìm kiếm thông thường.')
    await page.locator('.card-title').first().waitFor()
  })
})

test('another visitor has data of their own', async () => {
  const one = await visitor()
  const two = await visitor()
  const [a, b] = [await one.newPage(), await two.newPage()]
  await enter('thủ thư', a)
  await enter('thủ thư', b)
  await go('/the-loai/them', a)
  await a.fill('[name=code]', 'MOT')
  await a.fill('[name=name]', 'Chỉ máy một')
  await a.fill('[name=position]', '40')
  await button('Xác nhận', a).click()
  await button('Đăng ký', a).click()
  await see('Đã thêm thể loại mới.', a)
  await go('/the-loai?q=MOT', b)
  await b.getByText(/^Số thể loại tìm thấy: 0$/).or(b.getByText('Không tìm thấy', { exact: false })).first().waitFor()
  // closing the page and opening it again keeps it
  await a.close()
  const again = await one.newPage()
  await go('/the-loai?q=MOT', again)
  await see('Chỉ máy một', again)
  await one.close()
  await two.close()
})

test('works on a phone without sideways scrolling', async () => {
  const phone = await visitor({ viewport: { width: 390, height: 844 }, hasTouch: true, ...(ENGINE === 'firefox' ? {} : { isMobile: true }) })
  page = await phone.newPage()
  const fits = async name => {
    await page.waitForLoadState('networkidle')
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(over <= 1, `${name} scrolls sideways by ${over}px`)
    await shot(`phone-${name}`)
  }
  await go('/dang-nhap')
  await see('Chế độ demo')
  await fits('login')
  await enter('thủ thư')
  await see('Trong khoảng thời gian')
  await fits('dashboard')
  await go('/sach')
  await see('Số sách tìm thấy')
  await fits('books')
  await button('Menu').click()
  await page.getByRole('link', { name: 'Báo cáo' }).click()
  await button('Tải CSV').waitFor()
  await fits('reports')
  await switchTo('bạn đọc')
  await go('/tra-cuu?mode=semantic')
  await see('Mô hình chạy ngay trên máy bạn')
  await fits('catalogue')
  await phone.close()
})

test('reads barcode labels through the camera', { skip: ENGINE !== 'chromium' && 'only Chromium can play a file as the camera' }, async () => {
  const probe = await visitor()
  page = await probe.newPage()
  await enter('thủ thư')
  await see('Trong khoảng thời gian')
  const { readers, copies } = onTheShelf(await stored())
  await probe.close()
  const video = join(files.path, 'labels.y4m')
  writeFileSync(video, labelVideo([copies[0].barcode, copies[1].barcode]))
  // the seed is the same for every new visitor, so these copies are free in the next one too
  const camera = await playwright.chromium.launch({ channel: CHANNEL, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] })
  try {
    const context = await visitor({}, camera)
    page = await context.newPage()
    await enter('thủ thư')
    await go('/muon-sach')
    await scan(card(readers[0]))
    await see('Quét mã sách')
    await button('Camera').click()
    await see('Sách đang chọn (2)')
  } finally {
    await camera.close()
  }
})

test('searches by meaning with the model running in the page', { skip: !WITH_MODEL && 'set DEMO_MODEL=1 or DEMO_MODEL_DIR', timeout: 600000 }, async () => {
  const context = await visitor()
  await context.unroute('https://huggingface.co/**')
  if (MODEL_DIR) {
    // the files are too large to hand to the browser through the test protocol, so it is sent to them
    await context.route('https://huggingface.co/**', route => route.fulfill({
      status: 302,
      headers: { 'Access-Control-Allow-Origin': '*', Location: `${server.url}/__model/${route.request().url().split('/').at(-1)}` },
    }))
  }
  page = await context.newPage()
  page.setDefaultTimeout(300000)
  const titles = () => page.locator('.card-title').allInnerTexts()
  const fallback = () => page.getByText('Tìm theo ngữ nghĩa chưa sẵn sàng').count()

  const asked = () => requests.filter(url => url.startsWith('https://huggingface.co/')).length
  const before = asked()
  await go('/')
  await see('Tra cứu sách')
  await page.waitForLoadState('networkidle')
  assert.equal(asked(), before, 'the home page does not load the model')
  const query = 'sách giúp tôi học cách quản lý chi tiêu'
  let started = Date.now()
  await go(`/tra-cuu?mode=semantic&q=${encodeURIComponent(query)}`)
  await page.locator('.count').waitFor()
  const cold = Date.now() - started
  assert.equal(await fallback(), 0)
  assert.ok((await titles()).includes('Sổ chi tiêu của sinh viên'), (await titles()).join(', '))

  await page.fill('[name=q]', 'học lập trình web từ đầu')
  started = Date.now()
  await page.keyboard.press('Enter')
  await see('PHP cho người mới bắt đầu')
  const warm = Date.now() - started
  console.log(`model: first search ${cold} ms, next search ${warm} ms`)

  // from the cache after a reload, without another download
  const downloads = requests.filter(url => url.endsWith('.onnx')).length
  await page.reload()
  await see('PHP cho người mới bắt đầu')
  assert.equal(requests.filter(url => url.endsWith('.onnx')).length, downloads)

  // a book added now has no shipped vector: the browser computes it
  await enter('thủ thư')
  await go('/sach/them')
  await page.waitForSelector('[name=quantity]')
  await page.selectOption('[name=category_id]', '1')
  await page.fill('[name=name]', 'Lập kế hoạch chi tiêu hằng tháng')
  await page.fill('[name=author]', 'Tác giả thử')
  await page.fill('[name=quantity]', '1')
  await page.fill('[name=description]', 'Cách ghi chép thu chi, đặt hạn mức và để dành tiền mỗi tháng.')
  await button('Xác nhận').click()
  await button('Đăng ký').click()
  await see('Đã thêm sách vào kho.')
  await go(`/tra-cuu?mode=semantic&q=${encodeURIComponent(query)}`)
  await see('Lập kế hoạch chi tiêu hằng tháng')
  assert.equal(await fallback(), 0)
  await context.close()
})

test('asks no server for data and reports no errors', () => {
  const api = requests.filter(url => url.startsWith(server.url) && new URL(url).pathname.startsWith('/api'))
  assert.deepEqual(api, [])
  const elsewhere = [...new Set(requests.map(url => new URL(url)).filter(url => url.protocol.startsWith('http') && url.hostname !== new URL(server.url).hostname).map(url => url.hostname))]
  // Hugging Face sends the model on from its own download hosts
  assert.deepEqual(elsewhere.filter(host => host !== 'huggingface.co' && !host.endsWith('.hf.co')), [])
  assert.deepEqual(problems, [])
})
