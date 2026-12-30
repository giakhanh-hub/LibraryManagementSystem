// PHP_BIN=/path/to/php node --test tests/e2e.test.mjs   (run `npm ci` in web first)
// Set SCREENSHOTS=<folder> to also save screenshots.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { PASSWORD, PNG, environment, install, mailServer, phpServer, root, sql, temporaryDirectory } from './support.mjs'
import { labelVideo } from './label-video.mjs'

const require = createRequire(join(root, 'web/package.json'))
const { chromium } = require('playwright')

const WEB = 'http://127.0.0.1:5180'
const API = 'http://127.0.0.1:8030'
let mail, env, php, vite, browser, page, images
const problems = []
const db = (statement, params) => sql(env, statement, params)
const uploads = () => ['avatar', 'cover'].flatMap(folder => readdirSync(join(root, 'api/storage/uploads', folder))
  .filter(name => name !== '.gitkeep').map(name => join(root, 'api/storage/uploads', folder, name)))
let existingUploads

before(async () => {
  mail = await mailServer()
  images = temporaryDirectory()
  writeFileSync(join(images.path, 'anh.png'), PNG)
  env = environment({
    MAIL_TRANSPORT: 'smtp', MAIL_HOST: '127.0.0.1', MAIL_PORT: String(mail.port), MAIL_ENCRYPTION: 'none',
    APP_URL: WEB, API_URL: API, VITE_API_TARGET: API,
  })
  install(env)
  existingUploads = uploads()
  php = await phpServer(env, 8030)
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5180', '--strictPort'],
    { cwd: join(root, 'web'), env, stdio: 'ignore' })
  for (let i = 0; ; i++) {
    try { await fetch(WEB); break } catch (error) { if (i > 100) throw error }
    await new Promise(done => setTimeout(done, 100))
  }
  browser = await chromium.launch()
  page = await openPage(browser)
})

async function openPage(of) {
  const opened = await (await of.newContext({ viewport: { width: 1366, height: 860 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' })).newPage()
  opened.setDefaultTimeout(8000)
  opened.on('pageerror', error => problems.push(`${opened.url()} ${error.message}`))
  opened.on('console', message => {
    // the browser logs 4xx itself, ignore those
    if (['error', 'warning'].includes(message.type()) && !message.text().startsWith('Failed to load resource')) {
      problems.push(`${opened.url()} ${message.text()}`)
    }
  })
  return opened
}

after(async () => {
  await browser?.close()
  vite?.kill()
  php?.stop()
  mail?.close()
  images?.remove()
  uploads().filter(file => !existingUploads.includes(file)).forEach(file => unlinkSync(file))
})

const goto = async path => { await page.goto(`${WEB}/#${path}`) }
async function visit(path) {
  await page.context().clearCookies()
  await page.goto('about:blank')
  await goto(path)
}
const see = text => page.getByText(text, { exact: false }).first().waitFor()
const button = name => page.getByRole('button', { name, exact: true })
const scan = async code => {
  await page.locator('.scan-row input').fill(code)
  await page.keyboard.press('Enter')
}
const value = (statement, params) => Object.values(db(statement, params)[0])[0]
const freeCopy = book => value('SELECT c.barcode FROM book_copies c LEFT JOIN loans l ON l.open_copy = c.id LEFT JOIN reservations r ON r.held_copy = c.id WHERE c.book_id = ? AND l.id IS NULL AND r.id IS NULL ORDER BY c.id LIMIT 1', [book])
const figure = label => page.locator('.figures > div', { has: page.getByText(label, { exact: true }) }).locator('dd').first().innerText()
const fill = async values => { for (const [name, value] of Object.entries(values)) await page.fill(`[name=${name}]`, value) }
const rows = () => page.locator('main table').first().locator('tbody tr')

async function signIn(login, password = PASSWORD) {
  await visit('/dang-nhap')
  await fill({ login, password })
  await button('Đăng nhập').click()
  await page.locator('.account-button').waitFor()
}

async function shot(name) {
  if (!process.env.SCREENSHOTS) return
  mkdirSync(process.env.SCREENSHOTS, { recursive: true })
  await page.waitForLoadState('networkidle')
  await page.screenshot({ path: join(process.env.SCREENSHOTS, `${name}.png`) })
}

describe('librarian', () => {
  test('signs in, sees live figures and the account menu', async () => {
    await goto('/dang-nhap')
    await button('Đăng nhập').click()
    await see('Chưa nhập email hoặc mã đăng nhập.')
    await see('Chưa nhập mật khẩu.')
    await shot('login')
    await signIn('admin001')
    await see('Trong khoảng thời gian')
    assert.equal(await figure('Đang được mượn'), String(value('SELECT COUNT(*) FROM loans WHERE returned_on IS NULL')))
    assert.equal(await figure('Đầu sách'), String(value('SELECT COUNT(*) FROM books')))
    await button('12 tháng').click()
    await page.locator('svg.chart g title').nth(11).waitFor({ state: 'attached' })
    await button('30 ngày').click()
    await page.locator('svg.chart g title').nth(29).waitFor({ state: 'attached' })
    await shot('dashboard')
    await page.locator('.account-button').click()
    await see('Đăng nhập lúc')
    await page.locator('h1').click()
    assert.equal(await page.locator('.account-menu').count(), 0)
  })

  test('adds, edits, searches and deletes a category', async () => {
    await goto('/the-loai')
    await see('Số thể loại tìm thấy: 15')
    await page.getByRole('link', { name: 'Thêm thể loại' }).click()
    await button('Xác nhận').click()
    await see('Mã gồm chữ in hoa hoặc số, tối đa 10 ký tự.')
    await fill({ code: 'YHOC', name: 'Y học', position: '20' })
    await button('Xác nhận').click()
    await button('Sửa lại').click()
    assert.equal(await page.inputValue('[name=name]'), 'Y học')
    await button('Xác nhận').click()
    await button('Đăng ký').click()
    await see('Đã thêm thể loại mới.')
    await page.getByRole('link', { name: 'Về danh sách' }).click()
    await fill({ q: 'YHOC' })
    await button('Tìm kiếm').click()
    await page.getByText(/^Số thể loại tìm thấy: 1$/).waitFor()
    await page.getByRole('link', { name: 'Sửa' }).click()
    await page.waitForSelector('[name=name]')
    await fill({ name: 'Y học đời sống' })
    await button('Xác nhận').click()
    await button('Cập nhật').click()
    await see('Đã lưu thay đổi của thể loại.')
    await goto('/the-loai?q=YHOC')
    await see('Y học đời sống')
    await button('Xóa').click()
    await page.locator('dialog').getByRole('button', { name: 'Hủy' }).click()
    assert.equal(await rows().count(), 1)
    await button('Xóa').click()
    await page.locator('dialog').getByRole('button', { name: 'Xóa' }).click()
    await see('Đã xóa thể loại')
  })

  test('adds a book with a cover, views it and deletes it', async () => {
    await goto('/sach')
    await see('Số sách tìm thấy: 98')
    await shot('books')
    await page.getByRole('link', { name: 'Thêm sách' }).click()
    // the list page also has a category filter; wait for the form
    await page.waitForSelector('[name=quantity]')
    await page.selectOption('[name=category_id]', '1')
    await fill({ name: '<img src=x onerror=alert(1)>', author: 'Tác giả thử', quantity: '0' })
    await button('Xác nhận').click()
    await see('Nhập số nguyên từ 1 đến 999.')
    await fill({ quantity: '2' })
    await page.setInputFiles('[name=cover]', join(images.path, 'anh.png'))
    await button('Xác nhận').click()
    await see('<img src=x onerror=alert(1)>')
    await button('Đăng ký').click()
    await see('Đã thêm sách vào kho.')
    await page.getByRole('link', { name: 'Về danh sách' }).click()
    await see('<img src=x onerror=alert(1)>')
    assert.equal(await page.locator('main img[src="x"]').count(), 0, 'markup is shown as text')
    await rows().first().locator('.thumb').click()
    await page.locator('dialog img.image-full').waitFor()
    await page.keyboard.press('Escape')
    await rows().first().getByRole('link', { name: 'Sửa' }).click()
    await page.waitForSelector('[name=name]')
    await fill({ name: 'Sách vừa sửa' })
    await button('Xác nhận').click()
    await button('Cập nhật').click()
    await see('Đã lưu thay đổi của sách.')
    await goto('/sach')
    await rows().first().getByRole('button', { name: 'Xóa' }).click()
    await page.locator('dialog').getByRole('button', { name: 'Xóa' }).click()
    await see('Đã xóa sách Sách vừa sửa.')
  })

  test('manages reader accounts and sends a password reset link', async () => {
    await goto('/ban-doc/them')
    await button('Xác nhận').click()
    await see('Chưa chọn ảnh.')
    await fill({ name: 'Phan Kiểm Thử', member_code: 'SVT001', email: 'thu.phan@example.com', password: 'matkhau123', description: 'Sinh viên năm 3' })
    await page.getByLabel('Sinh viên').check()
    await page.setInputFiles('[name=avatar]', join(images.path, 'anh.png'))
    await button('Xác nhận').click()
    await button('Đăng ký').click()
    await see('Đã tạo tài khoản mới.')
    await goto('/ban-doc?q=SVT001')
    await button('Khóa').click()
    await page.locator('dialog').getByRole('button', { name: 'Khóa' }).click()
    await see('Đã khóa tài khoản')
    await button('Mở khóa').click()
    await page.locator('dialog').getByRole('button', { name: 'Mở khóa' }).click()
    await see('Đã mở khóa tài khoản')
    await rows().first().getByRole('link', { name: 'Sửa' }).click()
    await page.waitForSelector('[name=name]')
    await fill({ name: 'Phan Đã Sửa' })
    await button('Xác nhận').click()
    await button('Cập nhật').click()
    await see('Đã lưu thay đổi của tài khoản.')
    await goto('/ban-doc?q=SVT001')
    await button('Xóa').click()
    await page.locator('dialog').getByRole('button', { name: 'Xóa' }).click()
    await see('Đã xóa tài khoản')

    await goto('/ban-doc?reset=1')
    await see('Số người dùng tìm thấy: 1')
    await shot('readers')
    await button('Reset mật khẩu').click()
    await page.locator('dialog').getByRole('button', { name: 'Cấp lại' }).click()
    await see('Đã gửi liên kết đặt lại mật khẩu')

    const token = mail.messages.at(-1).body.match(/dat-lai-mat-khau\?token=([a-f0-9]{64})/)[1]
    await goto(`/dat-lai-mat-khau?token=${token}`)
    await page.waitForFunction(() => !location.href.includes('token='))
    await fill({ password: 'Matkhau-dat-lai-4', password_confirm: 'khac' })
    await button('Đặt mật khẩu').click()
    await see('Hai mật khẩu chưa khớp.')
    await fill({ password_confirm: 'Matkhau-dat-lai-4' })
    await button('Đặt mật khẩu').click()
    await see('Đã đặt lại mật khẩu.')
  })

  test('lends at the desk with scanned codes, then renews and returns', async () => {
    const [first, second] = [freeCopy(90), freeCopy(91)]
    await goto('/muon-sach')
    assert.ok(await page.locator('.scan-row input').evaluate(el => el === document.activeElement), 'scan box has focus')
    await scan('KHONG-CO')
    await see('Không có gì khớp với mã')
    await scan(first)
    await see('Đây là mã sách, không phải mã bạn đọc.')
    await scan('M0000010')
    await see('Quét mã sách')
    // two scans in a row, without waiting for the first answer
    await scan(first)
    await scan(second)
    await see('Sách đang chọn (2)')
    await scan(first)
    await see('đã có trong danh sách')
    await scan(value('SELECT isbn FROM books WHERE id = 90'))
    await see('Đây là mã ISBN của đầu sách')
    await page.locator('tbody tr').nth(1).getByRole('button', { name: /^Bỏ / }).click()
    await shot('lend')
    await button('Cho mượn 1 cuốn').click()
    await see('Phiếu mượn')
    await shot('loan-slip')

    await goto('/so-muon-tra')
    await fill({ reader: value('SELECT member_code FROM members WHERE id = 10') })
    await button('Tìm kiếm').click()
    await see('Số phiếu tìm thấy')
    const title = value('SELECT title FROM books WHERE id = 90')
    const row = rows().filter({ hasText: title })
    await row.getByRole('button', { name: 'Gia hạn' }).click()
    await page.locator('dialog').getByRole('button', { name: 'Gia hạn' }).click()
    await see('Đã gia hạn')
    await shot('ledger')

    await goto('/tra-sach')
    await scan(first)
    await page.getByLabel('Hư hỏng').check()
    await button('Xác nhận trả').click()
    await see('Chưa nhập ghi chú về sự cố.')
    await page.getByLabel('Tốt').check()
    await button('Xác nhận trả').click()
    await see('Đã nhận trong phiên này')
    await scan(first)
    await see('không có phiếu mượn nào đang mở')

    // the normal case needs no mouse: scan, Enter
    await scan(freeCopy(91))
    await see('không có phiếu mượn nào đang mở')
    const held = value("SELECT c.barcode FROM loans l JOIN book_copies c ON c.id = l.copy_id WHERE l.returned_on IS NULL AND l.book_id = 32 LIMIT 1")
    await scan(held)
    await page.getByRole('button', { name: 'Xác nhận trả' }).and(page.locator(':focus')).waitFor()
    await page.keyboard.press('Enter')
    await see('Để riêng cuốn này cho')
    await shot('return')
  })

  test('explains when the camera cannot be used', async () => {
    await goto('/muon-sach')
    const fail = name => page.evaluate(name => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', name))
    }, name)
    for (const [name, message] of [['NotAllowedError', 'Bạn chưa cho phép dùng camera'], ['NotFoundError', 'Không tìm thấy camera'], ['NotReadableError', 'ứng dụng khác đang dùng']]) {
      await fail(name)
      await button('Camera').click()
      await see(message)
    }
    // no camera API at all, as on an insecure page
    await page.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }))
    await button('Camera').click()
    await see('không dùng được camera')
    await page.reload()
  })

  test('reads barcode labels through the camera, one after another', async () => {
    const copies = [freeCopy(92), freeCopy(93)]
    const video = join(images.path, 'labels.y4m')
    writeFileSync(video, labelVideo(copies))
    // Chromium plays the file as the webcam; no physical camera is involved
    const camera = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] })
    const before = page
    const hosts = new Set()
    try {
      page = await openPage(camera)
      page.on('request', request => hosts.add(new URL(request.url()).hostname))
      await signIn('admin001')
      await goto('/muon-sach')
      await scan('M0000010')
      await see('Quét mã sách')
      await button('Camera').click()
      await see('Sách đang chọn (2)')
      for (const code of copies) {
        const copyCode = value('SELECT copy_code FROM book_copies WHERE barcode = ?', [code])
        await rows().filter({ hasText: copyCode }).waitFor()
      }
      await shot('camera')
      await button('Cho mượn 2 cuốn').click()
      await see('Phiếu mượn')

      // the same two labels, returned without touching the keyboard
      await goto('/tra-sach')
      await page.getByLabel('Trả liên tục').check()
      await button('Camera').click()
      await see('Đã nhận trong phiên này (2)')
      assert.equal(value('SELECT COUNT(*) FROM loans l JOIN book_copies c ON c.id = l.copy_id WHERE c.barcode IN (?, ?) AND l.returned_on IS NULL', copies), 0)
      // the decoder comes from this site, not a CDN
      assert.deepEqual([...hosts], ['127.0.0.1'])
    } finally {
      page = before
      await camera.close()
    }
  })

  test('lays labels out on the chosen sheet, skipping used ones', async () => {
    await goto('/in-nhan?book_id=1')
    await see('In nhãn mã vạch')
    const copies = value("SELECT COUNT(*) FROM book_copies WHERE book_id = 1")
    await page.locator('.labels li').nth(copies - 1).waitFor()
    await page.selectOption('[name=size]', 'a4x14')
    await page.fill('[name=start]', '13')
    await page.locator('.labels input').first().uncheck()
    await see(`In ${copies - 1} nhãn`)
    await page.emulateMedia({ media: 'print' })
    const sheets = Math.ceil((12 + copies - 1) / 14)
    assert.equal(await page.locator('.print-sheet').count(), sheets)
    const box = await page.locator('.print-label').nth(12).boundingBox()
    // 99.1 x 38.1 mm at 96 px per inch
    assert.ok(Math.abs(box.width - 374.6) < 1.5 && Math.abs(box.height - 144) < 1.5, `label is ${box.width} x ${box.height}px`)
    assert.equal(await page.locator('.print-label').nth(11).innerText(), '')
    const pdf = await page.pdf({ preferCSSPageSize: true })
    assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g).length, sheets)
    await page.emulateMedia({ media: 'screen' })
    await shot('labels')
  })

  test('records a damaged copy and finds it in reports and the log', async () => {
    const barcode = freeCopy(12)
    const id = value('SELECT id FROM book_copies WHERE barcode = ?', [barcode])
    await goto(`/ban-sao/${id}`)
    await page.selectOption('#service', 'maintenance')
    await button('Cập nhật tình trạng').click()
    await see('Chưa nhập lý do.')
    await page.selectOption('#condition', 'damaged')
    await page.fill('#reason', 'Bung gáy')
    await button('Cập nhật tình trạng').click()
    await see('Đã lưu.')
    await see('Bung gáy')
    await shot('copy')

    await goto(`/in-nhan?book_id=12`)
    await page.locator('.label-card svg rect').first().waitFor({ state: 'attached' })

    await goto('/bao-cao')
    await page.selectOption('#name', 'damaged')
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Tải CSV' }).click()])
    assert.match(download.suggestedFilename(), /^mat-hong-\d{8}\.csv$/)

    await goto('/nhat-ky')
    await see('Đổi tình trạng bản sao')
    await shot('audit')

    await goto('/quy-dinh')
    await page.fill('#hold_hours', '0')
    await button('Lưu quy định').click()
    await see('Nhập từ 1 đến 240.')
    await page.fill('#hold_hours', '48')
    await button('Lưu quy định').click()
    await see('Đã lưu quy định.')

    await goto('/dat-truoc')
    await rows().first().waitFor()
    await shot('reservations')
  })

  test('reads the history', async () => {
    await goto('/lich-su-muon')
    await see('Số đầu sách có lượt mượn')
    await rows().first().waitFor()
    await shot('history')
    await page.selectOption('[name=mode]', 'reader')
    await see('Số bạn đọc có lượt mượn')
    await rows().first().getByRole('button', { name: 'Chi tiết' }).click()
    await page.locator('dialog tbody tr').first().waitFor()
    await page.locator('dialog').getByRole('button', { name: 'Đóng', exact: true }).click()
    await fill({ from: '2030-01-01', to: '2020-01-01' })
    await button('Tìm kiếm').click()
    await see('Ngày bắt đầu không được sau ngày kết thúc.')
  })

  test('opens the right screen from the lookup box in the top bar', async () => {
    await goto('/')
    await page.locator('main h1').waitFor()
    // the desk pages keep the focus in their own scan field, so go to the box itself
    const box = page.getByRole('textbox', { name: 'Quét mã hoặc tìm sách' })
    const lookup = async code => {
      await box.fill(code)
      await box.press('Enter')
    }
    const card = value("SELECT member_code FROM members WHERE state = 'active' AND member_code IS NOT NULL ORDER BY id LIMIT 1")
    await page.keyboard.press('/')
    await page.locator('.quickbox input:focus').waitFor()
    await lookup(card)
    await page.getByRole('heading', { name: 'Mượn sách' }).waitFor()
    await page.locator('aside').getByText(card).waitFor()

    const lent = value('SELECT c.barcode FROM loans l JOIN book_copies c ON c.id = l.copy_id WHERE l.returned_on IS NULL ORDER BY l.id LIMIT 1')
    await lookup(lent)
    await button('Xác nhận trả').waitFor()
    await see(value('SELECT copy_code FROM book_copies WHERE barcode = ?', [lent]))

    await lookup(freeCopy(1))
    await page.waitForURL(/#\/ban-sao\/\d+$/)

    await lookup('MySQL')
    await see('Số sách tìm thấy: 1')
    assert.match(page.url(), /#\/sach\?q=MySQL$/)
  })

  test('neither lends twice nor drops books when an answer is lost', async () => {
    const [one, other, third] = db(`SELECT id, member_code FROM members m WHERE state = 'active' AND member_code IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.member_id = m.id AND l.returned_on IS NULL) ORDER BY id DESC LIMIT 3`)
    const lent = reader => value('SELECT COUNT(*) AS n FROM loans WHERE member_id = ? AND returned_on IS NULL', [reader.id])
    const pick = async (reader, copy) => {
      await scan(reader.member_code)
      await see(`${reader.member_code} ·`)
      await scan(copy)
      await see('Sách đang chọn (1)')
    }
    const lend = () => button('Cho mượn 1 cuốn').click()
    // the server saves the loan, the browser never hears about it
    const lendAndLoseAnswer = async () => {
      await page.route('**/api/loans', async route => {
        await route.fetch()
        await route.abort()
      }, { times: 1 })
      await lend()
      await page.locator('main .alert-error').first().waitFor()
    }

    await goto('/muon-sach')
    await pick(third, freeCopy(72))
    await lendAndLoseAnswer()
    await lend()
    await page.locator('.slip').waitFor()
    assert.equal(lent(third), 1, 'the same slip sent again lends once')
    await button('Lượt mượn mới').click()

    await pick(one, freeCopy(70))
    await lendAndLoseAnswer()
    assert.equal(lent(one), 1)
    await pick(other, freeCopy(71))
    await lend()
    await page.locator('.slip').waitFor()
    assert.equal(lent(other), 1, 'the second reader got the book the screen says was lent')
    db('DELETE FROM loans WHERE member_id IN (?, ?, ?) AND returned_on IS NULL', [one.id, other.id, third.id])
  })

  test('lends where randomUUID is missing, as over plain HTTP on a local network', async () => {
    const reader = db(`SELECT id, member_code FROM members m WHERE state = 'active' AND member_code IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.member_id = m.id AND l.returned_on IS NULL) ORDER BY id DESC LIMIT 1`)[0]
    const before = page
    const opened = await openPage(browser)
    try {
      page = opened
      // browsers only provide it on HTTPS and localhost
      await page.addInitScript(() => delete Crypto.prototype.randomUUID)
      await signIn('admin001')
      await goto('/muon-sach')
      await scan(reader.member_code)
      await see(`${reader.member_code} ·`)
      await scan(freeCopy(73))
      await see('Sách đang chọn (1)')
      await button('Cho mượn 1 cuốn').click()
      await page.locator('.slip').waitFor()
      db('DELETE FROM loans WHERE member_id = ? AND returned_on IS NULL', [reader.id])
    } finally {
      page = before
      await opened.context().close()
    }
  })

  test('keeps the date fields when the dashboard refuses a range', async () => {
    const refusal = 'Ngày bắt đầu không được sau ngày kết thúc.'
    await goto('/')
    await fill({ from: '2030-01-02', to: '2030-01-01' })
    await button('Xem').click()
    await see(refusal)
    await see('Cần xử lý')
    await fill({ from: '2030-01-01' })
    await button('Xem').click()
    await page.getByText(refusal).waitFor({ state: 'detached' })
  })

  test('signs out', async () => {
    await page.locator('.account-button').click()
    await button('Đăng xuất').click()
    await see('Đăng ký tài khoản')
    await goto('/the-loai')
    await page.waitForSelector('[name=login]')
  })
})

describe('reader', () => {
  test('registers, activates by email, edits the profile and changes the password', async () => {
    await visit('/dang-ky')
    await button('Xác nhận').click()
    await see('Chưa nhập email.')
    await fill({ email: 'moi.dang@example.com', password: 'matkhau123', password_confirm: 'matkhau123', name: 'Đặng Người Mới' })
    await button('Xác nhận').click()
    await button('Đăng ký').click()
    await see('Email kích hoạt đã được gửi tới moi.dang@example.com')
    // one request for each of the three clicks above
    const bucket = createHash('sha256').update('register-check|127.0.0.1').digest('hex')
    assert.equal(db('SELECT COUNT(*) AS n FROM throttle WHERE bucket = ?', [bucket])[0].n, 3)
    const link = mail.messages.at(-1).body.match(/http:\S+token=[a-f0-9]+/)[0]
    await page.goto(link)
    await see('Kích hoạt tài khoản thành công')
    await page.goto(link)
    await see('không hợp lệ hoặc đã được sử dụng')

    await signIn('moi.dang@example.com', 'matkhau123')
    await goto('/sach-cua-toi')
    await see('Bạn không giữ cuốn sách nào.')
    await goto('/ho-so')
    await page.waitForSelector('[name=name]')
    await fill({ name: 'Đặng Tên Mới' })
    await page.setInputFiles('[name=avatar]', join(images.path, 'anh.png'))
    await button('Cập nhật').click()
    await see('Đã cập nhật hồ sơ.')
    await page.locator('.account-name', { hasText: 'Đặng Tên Mới' }).waitFor()
    await button('Đổi mật khẩu').click()
    await see('Mật khẩu hiện tại không đúng.')
    await fill({ current_password: 'matkhau123', password: 'matkhaumoi9', password_confirm: 'matkhaumoi9' })
    await button('Đổi mật khẩu').click()
    await see('Đã đổi mật khẩu.')
    await signIn('moi.dang@example.com', 'matkhaumoi9')
  })

  test('asks for a new password without revealing whether the email exists', async () => {
    await visit('/quen-mat-khau')
    await fill({ email: 'sai-dinh-dang' })
    await button('Gửi yêu cầu').click()
    await see('Địa chỉ email chưa đúng.')
    await fill({ email: 'khong.co@example.com' })
    await button('Gửi yêu cầu').click()
    await see('Đã ghi nhận.')
  })

  test('searches the public catalogue', async () => {
    await visit('/tra-cuu')
    await see('Số sách tìm thấy: 98')
    await shot('catalog')
    await fill({ q: 'MySQL' })
    await button('Tìm kiếm').click()
    await see('Số sách tìm thấy: 1')
    await page.getByRole('button', { name: 'Sổ tay truy vấn MySQL', exact: true }).click()
    await page.locator('dialog').getByText(value('SELECT isbn FROM books WHERE id = 2')).waitFor()
    await page.locator('dialog').getByRole('button', { name: 'Đóng', exact: true }).click()
  })

  test('sees own loans, renews one and cannot open librarian screens', async () => {
    await signIn('minh.anh@example.com')
    await see('Gợi ý theo sách bạn đã đọc')
    assert.equal(await page.locator('.cards li').count(), 6)
    await shot('reader-home')
    await goto('/sach-cua-toi')
    await see('Lịch sử đã trả')
    await shot('my-books')
    await rows().first().waitFor()
    await button('Gia hạn').first().click()
    await page.locator('dialog').getByRole('button', { name: 'Gia hạn' }).click()
    await see('Đã gia hạn “')
    for (const path of ['/the-loai', '/sach', '/ban-doc', '/muon-sach', '/so-muon-tra', '/lich-su-muon', '/ban-sao', '/nhat-ky', '/quy-dinh']) {
      await goto(path)
      await see('Bạn không có quyền truy cập')
      await page.waitForSelector('[name=login]')
      assert.match(page.url(), /#\/dang-nhap/, path)
    }
  })

  test('reserves a book, sees the queue place, cancels and reads notices', async () => {
    await signIn('minh.anh@example.com')
    await goto('/tra-cuu?book=53')
    await page.locator('dialog').getByRole('button', { name: 'Đặt trước' }).click()
    await see('Bạn đang ở vị trí thứ 2.')
    await shot('reserve')
    await page.keyboard.press('Escape')
    await goto('/sach-cua-toi')
    const title = value('SELECT title FROM books WHERE id = 53')
    const item = page.locator('.plain li', { hasText: title })
    await item.getByRole('button', { name: 'Hủy đặt' }).click()
    await page.locator('dialog').getByRole('button', { name: 'Hủy đặt' }).click()
    await see(`Đã hủy đặt “${title}”.`)
    await goto('/thong-bao')
    await button('Đánh dấu đã đọc tất cả').click()
    await see('0 thông báo chưa đọc')
    await shot('notifications')
  })

  test('is signed out after being locked', async () => {
    db("UPDATE members SET state = 'locked' WHERE id = 1")
    await goto('/sach-cua-toi')
    await page.waitForSelector('[name=login]')
    db("UPDATE members SET state = 'active' WHERE id = 1")
  })
})

describe('interface', () => {
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? 'light')

  test('switches to the dark theme and keeps it after a reload', async () => {
    await signIn('admin001')
    assert.equal(await theme(), 'light')
    await page.locator('.account-button').click()
    await shot('account-menu')
    await button('Nền tối').click()
    assert.equal(await theme(), 'dark')
    await page.reload()
    await page.locator('.job').first().waitFor()
    assert.equal(await theme(), 'dark')
    await shot('dashboard-dark')
    await page.locator('.account-button').click()
    await button('Nền sáng').click()
    assert.equal(await theme(), 'light')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.account-menu').count(), 0)
    assert.ok(await page.locator('.account-button').evaluate(node => node === document.activeElement))
  })

  test('moves through the work list with the keyboard', async () => {
    await goto('/')
    const tabs = page.getByRole('tab')
    await tabs.first().focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true')
    assert.ok(await tabs.nth(1).evaluate(node => node === document.activeElement))
    await page.keyboard.press('ArrowLeft')
    const jobs = page.locator('.job')
    await jobs.first().focus()
    await page.keyboard.press('ArrowDown')
    assert.equal(await jobs.nth(1).getAttribute('aria-pressed'), 'true')
    assert.equal(await jobs.first().getAttribute('aria-pressed'), 'false')
  })

  test('survives a dialog that is opened and closed quickly', async () => {
    await goto('/the-loai')
    const remove = page.getByRole('button', { name: /^Xóa/ }).first()
    for (let i = 0; i < 4; i++) {
      await remove.click()
      await page.keyboard.press('Escape')
    }
    await page.waitForFunction(() => !document.querySelector('dialog'))
    await remove.click()
    await page.getByRole('dialog').waitFor()
    await shot('confirm')
    await page.getByRole('dialog').getByRole('button', { name: 'Hủy', exact: true }).click()
    await page.waitForFunction(() => !document.querySelector('dialog'))
    assert.ok(await remove.evaluate(node => node === document.activeElement), 'focus returns to the button')
  })

  test('confirms with a toast that can be closed', async () => {
    await goto('/quy-dinh')
    await button('Lưu quy định').click()
    const toast = page.locator('.toast')
    await toast.getByText('Đã lưu quy định.').waitFor()
    await shot('toast')
    await toast.getByRole('button', { name: 'Tắt thông báo' }).click()
    await page.waitForFunction(() => !document.querySelector('.toast'))
  })

  test('lends with Ctrl+Enter once a reader and a book are in', async () => {
    const before = value('SELECT COUNT(*) FROM loans')
    const reader = value(`SELECT m.member_code FROM members m WHERE m.state = 'active' AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.member_id = m.id AND l.returned_on IS NULL) ORDER BY m.id LIMIT 1`)
    await goto('/muon-sach')
    await scan(reader)
    await page.locator('aside').getByText(reader).first().waitFor()
    await page.keyboard.press('Control+Enter')
    assert.equal(value('SELECT COUNT(*) FROM loans'), before, 'nothing to lend yet')
    await scan(freeCopy(93))
    await see('Sách đang chọn (1)')
    await page.keyboard.press('Control+Enter')
    await page.locator('.slip').waitFor()
    assert.equal(value('SELECT COUNT(*) FROM loans'), before + 1)
  })

  test('works from a phone: menu, filters and password', async () => {
    await page.setViewportSize({ width: 390, height: 780 })
    await goto('/sach')
    await see('Số sách tìm thấy')
    assert.equal(await page.locator('[name=category_id]').isVisible(), false)
    await button('Bộ lọc').click()
    await page.locator('[name=category_id]').waitFor()
    await shot('mobile-filters')
    await button('Menu').click()
    await page.locator('.sidebar.open').waitFor()
    await shot('mobile-menu')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.sidebar.open').count(), 0)
    assert.ok(await button('Menu').evaluate(node => node === document.activeElement))
    await visit('/dang-nhap')
    await page.fill('[name=password]', PASSWORD)
    await button('Hiện mật khẩu').click()
    assert.equal(await page.locator('[name=password]').getAttribute('type'), 'text')
    await button('Ẩn mật khẩu').click()
    assert.equal(await page.locator('[name=password]').getAttribute('type'), 'password')
    await page.setViewportSize({ width: 1366, height: 860 })
  })
})

describe('layout', () => {
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

  async function check(paths) {
    for (const path of paths) {
      await goto(path)
      await page.locator('main h1').waitFor()
      await page.waitForLoadState('networkidle')
      assert.ok(await overflow() <= 0, `${path} scrolls sideways by ${await overflow()}px at ${page.viewportSize().width}px`)
    }
  }

  test('no screen scrolls sideways on phone, tablet or desktop', async () => {
    for (const width of [360, 820, 1366]) {
      await page.setViewportSize({ width, height: 800 })
      await signIn('admin001')
      await check(['/', '/the-loai', '/the-loai/them', '/sach', '/sach/them', '/sach/1/sua', '/ban-doc', '/ban-doc/1/sua',
        '/muon-sach', '/tra-sach', '/dat-truoc', '/ban-sao', '/ban-sao/1', '/in-nhan?book_id=1', '/so-muon-tra', '/lich-su-muon',
        '/bao-cao', '/nhat-ky', '/quy-dinh'])
      await signIn('minh.anh@example.com')
      await check(['/', '/tra-cuu', '/sach-cua-toi', '/thong-bao', '/gioi-thieu', '/ho-so'])
    }
    await page.setViewportSize({ width: 390, height: 780 })
    await goto('/sach-cua-toi')
    await see('Lịch sử đã trả')
    await shot('mobile-my-books')
    await button('Menu').click()
    await page.getByRole('link', { name: 'Tra cứu sách' }).click()
    await see('Số sách tìm thấy')
    assert.equal(await page.locator('.sidebar.open').count(), 0)
  })

  test('no script errors were logged', () => assert.deepEqual(problems, []))
})
