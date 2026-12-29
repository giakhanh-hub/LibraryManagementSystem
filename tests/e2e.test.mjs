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
  page = await (await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' })).newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => problems.push(`${page.url()} ${error.message}`))
  page.on('console', message => {
    // the browser logs 4xx itself, ignore those
    if (['error', 'warning'].includes(message.type()) && !message.text().startsWith('Failed to load resource')) {
      problems.push(`${page.url()} ${message.text()}`)
    }
  })
})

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
    await see('Tổng quan hôm nay')
    assert.deepEqual(await page.locator('.home-title').allInnerTexts(), ['Thể loại', 'Sách', 'Người dùng', 'Mượn / trả', 'Lịch sử mượn'])
    const borrowed = db('SELECT COUNT(*) AS n FROM loans WHERE returned_on IS NULL')[0].n
    assert.equal(await page.locator('.figures dd').nth(2).innerText(), String(borrowed))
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
    await see('Số thể loại tìm thấy: 1')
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
    await see('Số sách tìm thấy: 24')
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

  test('lends, renews, returns and reads the history', async () => {
    await goto('/muon-sach')
    await button('Xác nhận').click()
    await see('Chưa chọn người mượn.')
    await page.waitForFunction(() => document.querySelector('#member')?.options.length > 3)
    await page.selectOption('#member', '10')
    await page.getByLabel('Tìm sách').fill('Tiêu ít')
    await page.locator('#book option[value="6"]').waitFor({ state: 'attached' })
    await page.selectOption('#book', '6')
    await shot('lend')
    await button('Xác nhận').click()
    await button('Lưu phiếu mượn').click()
    await see('Đã lập phiếu mượn')
    await page.getByRole('link', { name: 'Xem sổ mượn – trả' }).click()
    await see('Số phiếu tìm thấy')
    await shot('ledger')
    await fill({ reader: 'GV003', book: 'Tiêu ít' })
    await button('Tìm kiếm').click()
    await see('Số phiếu tìm thấy: 1')
    await button('Gia hạn').click()
    await page.locator('dialog').getByRole('button', { name: 'Gia hạn' }).click()
    await see('Đã gia hạn')
    await button('Trả').click()
    await page.locator('dialog').getByRole('button', { name: 'Xác nhận trả' }).click()
    await see('Đã nhận trả sách')
    await see('Không tìm thấy dữ liệu phù hợp.')
    await goto('/so-muon-tra?overdue_group=15%2B&status=overdue')
    await see('Quá hạn')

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
    await see('Bạn chưa mượn sách nào.')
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
    await see('Số sách tìm thấy: 24')
    await shot('catalog')
    await fill({ q: 'MySQL' })
    await button('Tìm kiếm').click()
    await see('Số sách tìm thấy: 1')
    await page.getByRole('button', { name: 'Sổ tay truy vấn MySQL', exact: true }).click()
    await page.locator('dialog').getByText('9780000200020').waitFor()
    await page.locator('dialog').getByRole('button', { name: 'Đóng', exact: true }).click()
  })

  test('sees own loans, renews one and cannot open librarian screens', async () => {
    await signIn('minh.anh@example.com')
    assert.deepEqual(await page.locator('.home-title').allInnerTexts(), ['Tra cứu sách', 'Sách của tôi', 'Hồ sơ'])
    await goto('/sach-cua-toi')
    await see('Lịch sử đã trả')
    await shot('my-books')
    await rows().first().waitFor()
    await button('Gia hạn').first().click()
    await page.locator('dialog').getByRole('button', { name: 'Gia hạn' }).click()
    await see('Đã gia hạn “')
    for (const path of ['/the-loai', '/sach', '/ban-doc', '/muon-sach', '/so-muon-tra', '/lich-su-muon']) {
      await goto(path)
      await see('Bạn không có quyền truy cập')
      await page.waitForSelector('[name=login]')
      assert.match(page.url(), /#\/dang-nhap/, path)
    }
  })

  test('is signed out after being locked', async () => {
    db("UPDATE members SET state = 'locked' WHERE id = 1")
    await goto('/sach-cua-toi')
    await page.waitForSelector('[name=login]')
    db("UPDATE members SET state = 'active' WHERE id = 1")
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
        '/muon-sach', '/so-muon-tra', '/lich-su-muon'])
      await signIn('minh.anh@example.com')
      await check(['/', '/tra-cuu', '/sach-cua-toi', '/ho-so'])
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
