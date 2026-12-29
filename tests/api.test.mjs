// PHP_BIN=/path/to/php node --test tests/api.test.mjs
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PHP, PNG, PASSWORD, client, environment, form, install, mailServer, phpServer, root, sql, temporaryDirectory } from './support.mjs'

let mail, env, servers, base, logs, admin, member, guest, uploadsBefore
const db = (statement, values) => sql(env, statement, values)
const png = (name = 'a.png') => [PNG, name, 'image/png']
const addDays = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
const uploads = folder => readdirSync(join(root, 'api/storage/uploads', folder)).filter(name => name !== '.gitkeep').sort()
const stored = (folder, name) => join(root, 'api/storage/uploads', folder, name)
const fields = response => Object.keys(response.errors).sort()

async function signedIn(login, password) {
  const person = client(base)
  const response = await person.login(login, password)
  assert.equal(response.status, 200, `sign in ${login}: ${response.text}`)
  return person
}
const freshBook = (copies = 1) => {
  db('INSERT INTO books (category_id, title, authors) VALUES (1, ?, ?)', ['Sách thử', 'Tác giả'])
  const id = db('SELECT MAX(id) AS id FROM books')[0].id
  for (let i = 1; i <= copies; i++) db('INSERT INTO book_copies (book_id, copy_code, barcode) VALUES (?, ?, ?)', [id, `T${id}-${i}`, `TB${id}x${i}`])
  return id
}
// a free copy of the book, or any copy when none is free
const copyOf = book => db('SELECT c.id FROM book_copies c LEFT JOIN loans l ON l.open_copy = c.id WHERE c.book_id = ? ORDER BY l.id IS NOT NULL, c.id LIMIT 1', [book])[0].id
const basket = (member_id, books, days = 7) => ({ member_id, copy_ids: books.map(copyOf), due_on: addDays(today(), days) })
const lend = async (member_id, book, days = 7, options) => {
  const response = await admin.post('/api/loans', basket(member_id, [book], days), options)
  if (response.status === 201) response.data.id = response.data.items[0].loan_id
  return response
}

before(async () => {
  mail = await mailServer()
  logs = temporaryDirectory()
  env = environment({
    MAIL_TRANSPORT: 'smtp', MAIL_HOST: '127.0.0.1', MAIL_PORT: String(mail.port), MAIL_ENCRYPTION: 'none',
    APP_URL: 'http://localhost:5173', API_URL: 'http://127.0.0.1:8021', BATCH_LOG_DIR: logs.path,
  })
  install(env)
  uploadsBefore = { avatar: uploads('avatar'), cover: uploads('cover') }
  // php -S handles one request at a time, so start a few
  servers = await Promise.all([8021, 8022, 8023].map(port => phpServer(env, port)))
  base = servers[0].url
  guest = client(base)
  admin = await signedIn('admin001')
  member = await signedIn('minh.anh@example.com')
})
after(() => {
  servers?.forEach(server => server.stop())
  mail?.close()
  logs?.remove()
})

describe('protection', () => {
  test('nothing outside the public entry point is served', async () => {
    for (const path of ['/.env', '/.env.example', '/src/Database.php', '/bin/delete-pending-accounts.php', '/index.php',
      '/storage/uploads/cover/demo-01.jpg', '/files/cover/..%2f..%2f..%2f.env', '/api/../.env', '/files/logs/x.log']) {
      const response = await fetch(base + path)
      await response.arrayBuffer()
      assert.equal(response.status, 404, path)
    }
    const image = await fetch(`${base}/files/cover/demo-01.jpg`)
    await image.arrayBuffer()
    assert.equal(image.status, 200)
  })

  test('changes need the CSRF token and a known origin', async () => {
    const visitor = client(base)
    assert.equal((await visitor.post('/api/session', { login: 'admin001', password: PASSWORD }, { csrf: '' })).status, 403)
    assert.equal((await admin.post('/api/categories', { code: 'X1', name: 'Forged', position: 1 }, { csrf: 'a'.repeat(64) })).status, 403)
    assert.equal((await admin.delete('/api/books/12', { csrf: '' })).status, 403)
    assert.equal((await admin.get('/api/members', { headers: { Origin: 'http://evil.example' } })).status, 403)
    assert.equal(db('SELECT COUNT(*) AS n FROM categories WHERE code = ?', ['X1'])[0].n, 0)
  })

  test('each role reaches only its own endpoints', async () => {
    for (const path of ['/api/categories', '/api/books', '/api/members', '/api/loans', '/api/history', '/api/lending/members', '/api/dashboard', '/api/copies', '/api/reservations', '/api/audit', '/api/settings']) {
      assert.equal((await guest.get(path)).status, 401, path)
      assert.equal((await member.get(path)).status, 403, path)
      assert.equal((await admin.get(path)).status, 200, path)
    }
    for (const path of ['/api/profile', '/api/my-loans']) {
      assert.equal((await guest.get(path)).status, 401, path)
      assert.equal((await admin.get(path)).status, 403, path)
      assert.equal((await member.get(path)).status, 200, path)
    }
    assert.equal((await guest.post('/api/loans', {})).status, 401)
    assert.equal((await member.post('/api/loans', {})).status, 403)
    assert.equal((await member.post('/api/loans/1/return')).status, 403)
    assert.equal((await admin.get('/api/nothing')).status, 404)
    assert.equal((await admin.delete('/api/dashboard')).status, 405)
  })

  test('sign-in failures and states', async () => {
    const visitor = client(base)
    assert.deepEqual(fields(await visitor.login('', '')), ['login', 'password'])
    const wrong = await visitor.login('minh.anh@example.com', 'sai-mat-khau1')
    const unknown = await visitor.login('khong.co@example.com', 'sai-mat-khau1')
    assert.equal(wrong.status, 401)
    assert.equal(wrong.message, unknown.message)
    assert.match((await visitor.login('hai.yen@example.com')).message, /đã bị khóa/)
    assert.match((await visitor.login('thanh.tung@example.com')).message, /chưa được kích hoạt/)
    assert.equal((await visitor.login("' OR 1=1 --@x")).status, 401)
  })

  test('the session carries the role, hides secrets and ends on sign out', async () => {
    const person = client(base)
    const signed = await person.login('admin001')
    assert.equal(signed.data.user.role, 'admin')
    assert.match(signed.data.user.logged_in_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
    assert.ok(!signed.text.includes('password'))
    await person.delete('/api/session')
    assert.equal((await person.get('/api/dashboard')).status, 401)
  })
})

describe('categories', () => {
  let id
  test('validate, add, edit and reject duplicates', async () => {
    assert.deepEqual(fields(await admin.post('/api/categories', { code: 'ab c', name: '', position: 1000 })), ['code', 'name', 'position'])
    const value = { code: 'YHOC', name: 'Y học', position: 20 }
    assert.equal((await admin.post('/api/categories?check=1', value)).status, 200)
    assert.equal(db('SELECT COUNT(*) AS n FROM categories WHERE code = ?', ['YHOC'])[0].n, 0)
    const created = await admin.post('/api/categories', value)
    assert.equal(created.status, 201, created.text)
    id = created.data.id
    assert.deepEqual(fields(await admin.post('/api/categories', { code: 'CNTT', name: 'y học', position: 1 })), ['code', 'name'])
    assert.equal((await admin.post(`/api/categories/${id}`, { ...value, name: 'Y học thường thức' })).status, 200)
    assert.equal((await admin.get(`/api/categories/${id}`)).data.name, 'Y học thường thức')
    assert.equal((await admin.post('/api/categories/99999', value)).status, 404)
  })

  test('search, page and delete', async () => {
    const page = (await admin.get('/api/categories?limit=10&page=2')).data
    assert.deepEqual([page.total, page.total_pages, page.items.length], [16, 2, 6])
    assert.equal((await admin.get('/api/categories?q=CNTT')).data.total, 1)
    assert.equal((await admin.get('/api/categories?q=%25')).data.total, 0, 'percent is not a wildcard')
    assert.match((await admin.delete('/api/categories/1')).message, /Còn sách/)
    assert.equal((await admin.delete(`/api/categories/${id}`)).status, 200)
  })
})

describe('books', () => {
  const value = { category_id: '1', isbn: '978-604-00-0001-1', name: 'Nhập môn kiểm thử', author: 'Nguyễn Văn Thử',
    publisher: 'NXB Mẫu', year: '2025', shelf: 'T1-01', quantity: '2', description: '' }
  let id, cover

  test('every field is validated and uploads are inspected', async () => {
    const bad = await admin.post('/api/books', form(
      { category_id: '999', isbn: '123', name: '', author: 'a'.repeat(251), publisher: 'p'.repeat(101), year: '1899', shelf: 's'.repeat(21), quantity: '0', description: 'd'.repeat(2001) },
      { cover: [Buffer.from('<?php echo 1;'), 'x.png', 'image/png'] },
    ))
    assert.deepEqual(fields(bad), ['author', 'category_id', 'cover', 'description', 'isbn', 'name', 'publisher', 'quantity', 'shelf', 'year'])
    for (const file of [[PNG, 'x.php', 'image/png'], [PNG, 'x.gif', 'image/gif'], [Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]), 'big.png', 'image/png']]) {
      assert.deepEqual(fields(await admin.post('/api/books?check=1', form(value, { cover: file }))), ['cover'], file[1])
    }
    assert.equal((await admin.post('/api/books?check=1', form(value, { cover: png() }))).status, 200)
    assert.deepEqual(uploads('cover'), uploadsBefore.cover, 'rejected and check-only uploads store nothing')
  })

  test('add with a cover, search, edit keeping the cover', async () => {
    const created = await admin.post('/api/books', form(value, { cover: png('bia.png') }))
    assert.equal(created.status, 201, created.text)
    ;({ id, cover } = created.data)
    assert.deepEqual([created.data.isbn, created.data.available], ['9786040000011', 2])
    assert.equal((await fetch(`${base}/files/cover/${cover}`)).status, 200)
    assert.deepEqual(fields(await admin.post('/api/books', form(value))), ['isbn'])
    for (const q of ['kiểm thử', 'Văn Thử', '9786040000011']) {
      assert.equal((await admin.get(`/api/books?q=${encodeURIComponent(q)}`)).data.items[0].id, id, q)
    }
    assert.equal((await admin.get(`/api/books?q=${encodeURIComponent("' OR '1'='1")}`)).data.total, 0)
    assert.ok((await admin.get('/api/books?category_id=1&limit=20')).data.items.every(b => b.category_id === 1))
    const edited = await admin.post(`/api/books/${id}`, form({ ...value, name: 'Nhập môn kiểm thử, tái bản' }))
    assert.equal(edited.status, 200, edited.text)
    assert.equal(edited.data.cover, cover)
  })

  test('availability, catalogue and the copy count', async () => {
    // the copy count comes from the copies; editing the title cannot change it
    const edit = await admin.post(`/api/books/${id}`, form({ ...value, quantity: '1' }))
    assert.equal(edit.data.quantity, 2, edit.text)
    const spare = db('SELECT id FROM book_copies WHERE book_id = ? ORDER BY id DESC LIMIT 1', [id])[0].id
    assert.equal((await admin.post(`/api/copies/${spare}/status`, { service: 'withdrawn', reason: 'Thử nghiệm' })).status, 200)
    assert.equal((await admin.get(`/api/books/${id}`)).data.quantity, 1)
    assert.equal((await lend(9, id)).status, 201)
    assert.ok((await admin.get('/api/books?status[]=out&limit=20')).data.items.some(b => b.id === id && b.available === 0))
    assert.ok((await admin.get('/api/books?status[]=available&limit=20')).data.items.every(b => b.available > 0))
    assert.equal((await guest.get(`/api/catalogue/${id}`)).data.expected_date, addDays(today(), 7))
    assert.ok((await guest.get('/api/catalogue?available=1&limit=20')).data.items.every(b => b.available > 0))
  })

  test('delete is blocked by history and removes the cover otherwise', async () => {
    assert.match((await admin.delete(`/api/books/${id}`)).message, /từng được cho mượn/)
    const spare = await admin.post('/api/books', form({ ...value, isbn: '' }, { cover: png() }))
    assert.equal((await admin.delete(`/api/books/${spare.data.id}`)).status, 200)
    assert.equal(existsSync(stored('cover', spare.data.cover)), false)
    db('DELETE FROM loans WHERE book_id = ?', [id])
    assert.equal((await admin.delete(`/api/books/${id}`)).status, 200)
    assert.deepEqual(uploads('cover'), uploadsBefore.cover)
  })
})

describe('member accounts', () => {
  const value = { name: 'Phan Kiểm Thử', type: 'student', member_code: 'SVT001', email: 'thu.phan@example.com', password: 'matkhau123', description: 'Sinh viên năm 3' }
  let id

  test('staff add an active account with a photo', async () => {
    const bad = await admin.post('/api/members', form({ name: '', type: 'other', member_code: 'có dấu', email: 'x', password: 'abc', description: '' }))
    assert.deepEqual(fields(bad), ['avatar', 'description', 'email', 'member_code', 'name', 'password', 'type'])
    const checked = await admin.post('/api/members?check=1', form(value, { avatar: png() }))
    assert.equal(checked.status, 200)
    assert.ok(!checked.text.includes(value.password))
    const created = await admin.post('/api/members', form(value, { avatar: png() }))
    assert.equal(created.status, 201, created.text)
    id = created.data.id
    assert.equal(created.data.status, 'active')
    assert.ok(!created.text.includes('password_hash'))
    assert.deepEqual(fields(await admin.post('/api/members', form(value, { avatar: png() }))), ['email', 'member_code'])
    await signedIn(value.email, value.password)
  })

  test('editing keeps the password and photo when left blank', async () => {
    const before = db('SELECT password_hash, photo FROM members WHERE id = ?', [id])[0]
    const edited = await admin.post(`/api/members/${id}`, form({ ...value, name: 'Phan Đã Sửa', password: '' }))
    assert.equal(edited.status, 200, edited.text)
    assert.deepEqual(db('SELECT password_hash, photo FROM members WHERE id = ?', [id])[0], before)
  })

  test('filters', async () => {
    const count = async q => (await admin.get(`/api/members?${q}`)).data.total
    assert.equal(await count('status=locked'), 1)
    assert.equal(await count('status=pending'), 1)
    assert.equal(await count('reset=1'), 1)
    assert.equal(await count('q=SVT001'), 1)
    assert.equal(await count('q=' + encodeURIComponent('năm 3')), 1)
    assert.ok(await count('type=teacher') < await count(''))
  })

  test('locking ends the session at the next request', async () => {
    const person = await signedIn(value.email, value.password)
    assert.equal((await admin.post(`/api/members/${id}/lock`)).status, 200)
    assert.equal((await person.get('/api/my-loans')).status, 401)
    assert.equal((await admin.post(`/api/members/${id}/lock`)).status, 409)
    assert.equal((await admin.post(`/api/members/${id}/unlock`)).status, 200)
    assert.equal((await admin.post(`/api/members/${id}/unlock`)).status, 409)
  })

  test('forgotten password: request, mail failure, then a single-use link', async () => {
    const visitor = client(base)
    const known = await visitor.post('/api/password-requests', { email: value.email })
    const unknown = await visitor.post('/api/password-requests', { email: 'khong.co@example.com' })
    assert.equal(known.message, unknown.message)
    assert.equal(mail.messages.length, 0, 'requesting sends nothing')
    for (let i = 0; i < 3; i++) await visitor.post('/api/password-requests', { email: value.email })
    assert.equal((await visitor.post('/api/password-requests', { email: value.email })).status, 429)

    const state = () => db(`SELECT password_hash, password_requested_at,
      (SELECT COUNT(*) FROM password_resets r WHERE r.member_id = members.id) AS links FROM members WHERE id = ?`, [id])[0]
    const before = state()
    assert.ok(before.password_requested_at)
    mail.state.fail = true
    assert.equal((await admin.post(`/api/members/${id}/reset-password`)).status, 502)
    mail.state.fail = false
    assert.deepEqual(state(), before, 'nothing changes when the mail fails')

    const done = await admin.post(`/api/members/${id}/reset-password`)
    assert.equal(done.status, 200, done.text)
    const sent = mail.messages.at(-1)
    assert.equal(sent.to, value.email)
    const token = sent.body.match(/token=([a-f0-9]{64})/)[1]
    assert.ok(!done.text.includes(token))
    const password = 'Matkhau-dat-lai-4'
    assert.equal((await visitor.post('/api/password-resets', { token, password, password_confirm: password })).status, 200)
    await signedIn(value.email, password)
    assert.equal((await admin.post(`/api/members/${id}/reset-password`)).status, 409)
  })

  test('delete rules', async () => {
    assert.match((await admin.delete('/api/members/1')).message, /còn giữ sách/)
    db('INSERT INTO loans (book_id, member_id, lent_on, due_on, returned_on, lent_by) VALUES (3, ?, CURDATE(), CURDATE(), CURDATE(), 1)', [id])
    assert.match((await admin.delete(`/api/members/${id}`)).message, /từng mượn/)
    db('DELETE FROM loans WHERE member_id = ?', [id])
    assert.equal((await admin.delete(`/api/members/${id}`)).status, 200)
    assert.deepEqual(uploads('avatar'), uploadsBefore.avatar)
  })
})

describe('registration and activation', () => {
  const value = { email: 'moi.dang@example.com', password: 'matkhau123', password_confirm: 'matkhau123', name: 'Đặng Người Mới' }
  const token = () => mail.messages.at(-1).body.match(/\/activate\?token=([a-f0-9]{64})/)[1]
  const activate = async t => (await fetch(`${base}/activate?token=${t}`, { redirect: 'manual' })).headers.get('location')

  test('validation, activation mail and single-use link', async () => {
    const visitor = client(base)
    const bad = await visitor.post('/api/register', form({ email: 'minh.anh@example.com', password: 'abcdefgh', password_confirm: 'x', name: '' }))
    assert.deepEqual(fields(bad), ['email', 'name', 'password', 'password_confirm'])
    assert.equal((await visitor.post('/api/register?check=1', form(value))).status, 200)
    const created = await visitor.post('/api/register', form(value))
    assert.equal(created.status, 201, created.text)
    const row = db(`SELECT state, member_type, member_code, password_hash, activation_digest,
      TIMESTAMPDIFF(HOUR, created_at, activation_expires_at) AS hours FROM members WHERE email = ?`, [value.email])[0]
    assert.deepEqual([row.state, row.member_type, row.member_code, row.hours], ['pending', 'student', null, 24])
    assert.notEqual(row.password_hash, value.password)
    const link = token()
    assert.notEqual(row.activation_digest, link, 'only a digest of the token is stored')
    assert.match(await activate(link), /result=ok$/)
    assert.match(await activate(link), /result=invalid$/)
    assert.match(await activate('abc'), /result=invalid$/)
    await signedIn(value.email, value.password)
  })

  test('expired link and registering again after a day', async () => {
    const other = { ...value, email: 'cham.tre@example.com' }
    await client(base).post('/api/register', form(other, { avatar: png() }))
    const link = token()
    assert.deepEqual(fields(await client(base).post('/api/register', form(other))), ['email'])
    db('UPDATE members SET created_at = NOW() - INTERVAL 25 HOUR, activation_expires_at = NOW() - INTERVAL 1 HOUR WHERE email = ?', [other.email])
    assert.match(await activate(link), /result=expired$/)
    assert.equal((await client(base).post('/api/register', form(other))).status, 201)
    assert.deepEqual(uploads('avatar'), uploadsBefore.avatar, 'the replaced photo is removed')
  })

  test('a failed activation mail leaves no account', async () => {
    mail.state.fail = true
    const response = await client(base).post('/api/register', form({ ...value, email: 'loi.thu@example.com' }, { avatar: png() }))
    mail.state.fail = false
    assert.equal(response.status, 502)
    assert.equal(db('SELECT COUNT(*) AS n FROM members WHERE email = ?', ['loi.thu@example.com'])[0].n, 0)
    assert.deepEqual(uploads('avatar'), uploadsBefore.avatar)
  })
})

describe('cleanup job', () => {
  const script = join(root, 'api/bin/delete-pending-accounts.php')
  const run = () => execFileSync(PHP, [script], { env }).toString()

  test('removes only accounts pending for more than a day, with their photo', async () => {
    const value = { email: 'bo.quen@example.com', password: 'matkhau123', password_confirm: 'matkhau123', name: 'Bỏ Quên' }
    await client(base).post('/api/register', form(value, { avatar: png() }))
    const { photo } = db('SELECT photo FROM members WHERE email = ?', [value.email])[0]
    db("UPDATE members SET created_at = NOW() - INTERVAL 30 DAY WHERE state <> 'pending'")
    db("UPDATE members SET created_at = NOW() WHERE state = 'pending'")
    db('UPDATE members SET created_at = NOW() - INTERVAL 25 HOUR WHERE email = ?', [value.email])
    const count = () => db('SELECT COUNT(*) AS n FROM members')[0].n
    const before = count()
    assert.match(run(), /deleted 1 accounts/)
    assert.equal(count(), before - 1)
    assert.equal(existsSync(stored('avatar', photo)), false)
    assert.match(run(), /deleted 0 accounts/, 'running again is harmless')
    assert.match(readFileSync(join(logs.path, 'delete-pending-accounts.log'), 'utf8'), /deleted 1 accounts/)
  })

  test('logs an error and exits 1 when the database is unreachable', () => {
    assert.throws(() => execFileSync(PHP, [script], { env: { ...env, DB_NAME: 'no_such_database_test' }, stdio: 'pipe' }),
      error => error.status === 1)
    assert.match(readFileSync(join(logs.path, 'delete-pending-accounts.log'), 'utf8'), /ERROR .*no_such_database_test/)
  })
})

describe('profile', () => {
  test('name, photo and password', async () => {
    const person = await signedIn('quoc.khanh@example.com')
    assert.equal((await person.get('/api/profile')).data.member_code, 'GV001')
    assert.deepEqual(fields(await person.post('/api/profile', form({ name: '' }, { avatar: [Buffer.from('nope'), 'a.jpg', 'image/jpeg'] }))), ['avatar', 'name'])
    const saved = await person.post('/api/profile', form({ name: 'Phan Quốc Khánh', email: 'doi@example.com' }, { avatar: png() }))
    assert.equal(saved.data.email, 'quoc.khanh@example.com', 'email cannot be changed')
    const replaced = await person.post('/api/profile', form({ name: 'Phan Quốc Khánh' }, { avatar: png('b.png') }))
    assert.equal(existsSync(stored('avatar', saved.data.avatar)), false)
    execFileSync(PHP, ['-r', `unlink(${JSON.stringify(stored('avatar', replaced.data.avatar).replaceAll('\\', '/'))});`])
    db('UPDATE members SET photo = NULL WHERE id = 2')

    const wrong = await person.post('/api/profile/password', { current_password: 'x', password: 'short', password_confirm: '' })
    assert.deepEqual(fields(wrong), ['current_password', 'password', 'password_confirm'])
    const same = await person.post('/api/profile/password', { current_password: PASSWORD, password: PASSWORD, password_confirm: PASSWORD })
    assert.deepEqual(fields(same), ['password'])
    const changed = await person.post('/api/profile/password', { current_password: PASSWORD, password: 'matkhaumoi9', password_confirm: 'matkhaumoi9' })
    assert.equal(changed.status, 200, changed.text)
    await signedIn('quoc.khanh@example.com', 'matkhaumoi9')
  })
})

describe('circulation', () => {
  before(async () => {
    install(env)
    admin = await signedIn('admin001')
    member = await signedIn('minh.anh@example.com')
  })

  test('the dashboard matches the database', async () => {
    const data = (await admin.get('/api/dashboard')).data
    const sums = db(`SELECT COUNT(*) AS borrowed, SUM(due_on < CURDATE()) AS overdue,
      SUM(due_on BETWEEN CURDATE() AND CURDATE() + INTERVAL 3 DAY) AS due_soon FROM loans WHERE returned_on IS NULL`)[0]
    assert.deepEqual([data.borrowed, data.overdue, data.due_soon], [sums.borrowed, Number(sums.overdue), Number(sums.due_soon)])
    assert.equal(data.titles, db('SELECT COUNT(*) AS n FROM books')[0].n)
    assert.equal(data.longest_overdue.length, 5)
    assert.ok(data.longest_overdue[0].late_days >= data.longest_overdue[4].late_days)
  })

  test('borrowing rules', async () => {
    assert.match((await lend(4, 7)).errors.member_id, /không hoạt động/)
    assert.match((await lend(3, 9)).errors.member_id, /quá hạn/)
    assert.match((await lend(1, 4)).errors.copy_ids, /trùng tên/)
    assert.match((await lend(1, 7, 15)).errors.due_on, /tối đa 14 ngày/)
    assert.deepEqual(fields(await lend(1, 7, 0)), ['due_on'])
    const books = [1, 2, 3, 4, 5, 6].map(() => freshBook())
    db('DELETE FROM loans WHERE member_id = 12')
    for (const book of books.slice(0, 5)) assert.equal((await lend(12, book)).status, 201)
    assert.match((await lend(12, books[5])).errors.member_id, /đủ 5 cuốn/)
    assert.match((await lend(11, books[0])).errors.copy_ids, /người khác mượn/)
  })

  test('the server decides the loan date, the librarian and the note limit', async () => {
    const body = basket(2, [freshBook(3)], 3)
    assert.deepEqual(fields(await admin.post('/api/loans', { ...body, note: 'a'.repeat(501) })), ['note'])
    const saved = await admin.post('/api/loans', { ...body, note: 'a'.repeat(500), lent_on: '2000-01-01', lent_by: 999, renewals: 5 })
    assert.equal(saved.status, 201, saved.text)
    const row = db('SELECT lent_on, lent_by, renewals, CHAR_LENGTH(note) AS length FROM loans WHERE id = ?', [saved.data.items[0].loan_id])[0]
    assert.deepEqual(row, { lent_on: today(), lent_by: 1, renewals: 0, length: 500 })
  })

  test('conditions are checked again when saving after the preview', async () => {
    const book = freshBook()
    const body = basket(2, [book], 3)
    assert.equal((await admin.post('/api/loans?check=1', body)).status, 200)
    db("UPDATE members SET state = 'locked' WHERE id = 2")
    assert.deepEqual(fields(await admin.post('/api/loans', body)), ['member_id'])
    db("UPDATE members SET state = 'active' WHERE id = 2")
    assert.equal((await lend(10, book)).status, 201)
    assert.deepEqual(fields(await admin.post('/api/loans', body)), ['copy_ids'])
    assert.equal(db('SELECT COUNT(*) AS n FROM loans WHERE book_id = ?', [book])[0].n, 1)
  })

  test('stock agrees everywhere before lending, while lent and after return', async () => {
    const book = freshBook(2)
    const available = async () => [(await admin.get(`/api/books/${book}`)).data.available, (await guest.get(`/api/catalogue/${book}`)).data.available]
    assert.deepEqual(await available(), [2, 2])
    const { id } = (await lend(2, book)).data
    assert.deepEqual(await available(), [1, 1])
    await admin.post(`/api/loans/${id}/return`)
    assert.deepEqual(await available(), [2, 2])
    assert.equal((await admin.get(`/api/books/${book}`)).data.quantity, 2, 'lending never changes the copy count')
  })

  test('the lending screen refuses bad parameters and never saves by accident', async () => {
    const body = basket(2, [freshBook()], 3)
    const count = () => db('SELECT COUNT(*) AS n FROM loans')[0].n
    const before = count()
    for (const value of ['0', 'true', '']) assert.equal((await admin.post(`/api/loans?check=${value}`, body)).status, 422, value)
    for (const bad of [{ member_id: 'abc' }, { copy_ids: [-1] }, { copy_ids: [] }, { copy_ids: 'x' }, { copy_ids: [body.copy_ids[0], body.copy_ids[0]] }, { copy_ids: [999999] }, { member_id: null }, { due_on: 20270101 }, { note: ['x'] }]) {
      assert.equal((await admin.post('/api/loans', { ...body, ...bad })).status, 422, JSON.stringify(bad))
    }
    assert.equal((await admin.get('/api/lending/members/999999')).status, 404)
    assert.equal((await admin.get('/api/lending/members/4')).status, 422)
    assert.equal((await admin.get('/api/lending/members/abc')).status, 404)
    for (const q of ['%', '_', "' OR 1=1 --"]) {
      assert.equal((await admin.get(`/api/copies?q=${encodeURIComponent(q)}`)).data.total, 0, q)
      assert.equal((await admin.get(`/api/scan?code=${encodeURIComponent(q)}`)).status, 404, q)
    }
    assert.equal((await admin.get('/api/copies?limit=20')).data.items.length, 20)
    assert.equal((await admin.get(`/api/copies?q=${'a'.repeat(101)}`)).status, 422)
    assert.equal((await admin.get(`/api/scan?code=${'a'.repeat(41)}`)).status, 422)
    assert.equal(count(), before)
  })

  test('a failed insert is rolled back and hides the details', async () => {
    const run = statement => execFileSync(PHP, ['-r', `require 'api/src/bootstrap.php'; Library\\Database::pdo()->exec(${JSON.stringify(statement)});`], { cwd: root, env })
    const book = freshBook()
    const body = basket(2, [book], 3)
    run("CREATE TRIGGER fail_loan BEFORE INSERT ON loans FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'secret detail'")
    try {
      const failed = await admin.post('/api/loans', body)
      assert.equal(failed.status, 500, failed.text)
      assert.ok(!failed.text.includes('secret detail'))
    } finally {
      run('DROP TRIGGER fail_loan')
    }
    assert.equal(db('SELECT COUNT(*) AS n FROM loans WHERE book_id = ?', [book])[0].n, 0)
    assert.equal((await admin.post('/api/loans', body)).status, 201)
  })

  test('ledger filters', async () => {
    const ledger = async q => (await admin.get(`/api/loans?limit=20&${q}`)).data
    assert.ok((await ledger('status[]=borrowing&status[]=overdue')).items.every(l => ['borrowing', 'overdue'].includes(l.status)))
    for (const [group, low, high] of [['1-3', 1, 3], ['4-7', 4, 7], ['8-14', 8, 14], ['15%2B', 15, 9999]]) {
      const found = await ledger(`overdue_group=${group}`)
      assert.ok(found.total > 0 && found.items.every(l => l.late_days >= low && l.late_days <= high), group)
    }
    assert.ok((await ledger('status[]=returned')).items.every(l => l.status.startsWith('returned')))
    assert.ok((await ledger('reader=SV001&status[]=returned')).items.every(l => l.member_id === 1))
    assert.ok((await ledger('book=MySQL')).items.every(l => l.book_name.includes('MySQL')))
    assert.deepEqual(fields(await admin.get(`/api/loans?from=${today()}&to=${addDays(today(), -1)}`)), ['from'])
    assert.equal((await admin.get('/api/loans?from=abc')).status, 422)
    const due = (await ledger('status[]=borrowing&status[]=overdue')).items.map(l => l.due_on)
    assert.deepEqual(due, [...due].sort())
  })

  test('renewal and return happen once', async () => {
    const { id } = (await lend(11, freshBook(2))).data
    assert.equal((await admin.post(`/api/loans/${id}/renew`)).data.due_on, addDays(today(), 14))
    assert.equal((await admin.post(`/api/loans/${id}/renew`)).status, 409)
    const overdue = db('SELECT id FROM loans WHERE returned_on IS NULL AND due_on < CURDATE() LIMIT 1')[0].id
    assert.equal((await admin.post(`/api/loans/${overdue}/renew`)).status, 409)
    assert.equal((await admin.post(`/api/loans/${id}/return`)).status, 200)
    assert.equal((await admin.post(`/api/loans/${id}/return`)).status, 409)
    assert.equal((await admin.post('/api/loans/999999/return')).status, 404)
  })

  test('a member sees and renews only their own loans', async () => {
    const mine = (await member.get('/api/my-loans')).data
    assert.ok([...mine.open, ...mine.history.items].every(l => l.member_id === 1))
    assert.deepEqual([mine.summary.max_books, mine.history.limit], [5, 10])
    const other = db('SELECT id, due_on FROM loans WHERE member_id <> 1 AND returned_on IS NULL AND due_on >= CURDATE() AND renewals = 0 LIMIT 1')[0]
    assert.equal((await member.post(`/api/my-loans/${other.id}/renew`)).status, 404)
    assert.equal(db('SELECT due_on FROM loans WHERE id = ?', [other.id])[0].due_on, other.due_on)
    const own = mine.open.find(l => l.can_renew)
    assert.equal((await member.post(`/api/my-loans/${own.id}/renew`)).data.due_on, own.renew_to)
    assert.equal((await member.post(`/api/my-loans/${own.id}/renew`)).status, 409)
  })

  test('history by book and by member', async () => {
    const byBook = (await admin.get('/api/history')).data
    const counts = byBook.items.map(i => i.loan_count)
    assert.deepEqual(counts, [...counts].sort((a, b) => b - a))
    // the list is paged, so add up every page of both groupings
    const loansIn = async mode => {
      let sum = 0, groups = 0, page = 1, data
      do {
        data = (await admin.get(`/api/history?mode=${mode}&page=${page++}`)).data
        assert.ok(data.items.length <= 20)
        sum += data.items.reduce((n, i) => n + i.loan_count, 0)
        groups += data.items.length
      } while (page <= data.total_pages)
      assert.equal(groups, data.total)
      return sum
    }
    assert.equal(await loansIn('reader'), await loansIn('book'))
    const detail = (await admin.get(`/api/history?book_id=${byBook.items[0].book_id}`)).data
    assert.equal(detail.total, byBook.items[0].loan_count)
    assert.equal((await admin.get(`/api/history?from=${today()}&to=${addDays(today(), -1)}`)).status, 422)
  })

  describe('concurrency', () => {
    // each request goes to a different PHP process
    const together = requests => Promise.all(requests.map((send, i) => send({ base: servers[i % servers.length].url })))
    const statuses = responses => responses.map(r => r.status).sort()

    test('the last copy goes to one member', async () => {
      for (let round = 0; round < 5; round++) {
        const book = freshBook()
        const body = [9, 10, 11].map(who => basket(who, [book]))
        const results = await together(body.map(value => options => admin.post('/api/loans', value, options)))
        assert.deepEqual(statuses(results), [201, 422, 422], results.map(r => r.text).join('\n'))
        assert.equal(db('SELECT COUNT(*) AS n FROM loans WHERE book_id = ?', [book])[0].n, 1)
        db('DELETE FROM loans WHERE book_id = ?', [book])
      }
    })

    test('a member cannot pass the limit with parallel loans', async () => {
      db('DELETE FROM loans WHERE member_id = 12')
      for (let i = 0; i < 4; i++) assert.equal((await lend(12, freshBook())).status, 201)
      const books = [freshBook(), freshBook(), freshBook()]
      const values = books.map(book => basket(12, [book]))
      await together(values.map(value => options => admin.post('/api/loans', value, options)))
      assert.equal(db('SELECT COUNT(*) AS n FROM loans WHERE member_id = 12 AND returned_on IS NULL')[0].n, 5)
    })

    test('one return and one renewal win', async () => {
      const { id } = (await lend(11, freshBook())).data
      const send = action => options => admin.post(`/api/loans/${id}/${action}`, undefined, options)
      assert.deepEqual(statuses(await together([send('return'), send('return')])), [200, 409])
      const second = (await lend(11, freshBook())).data.id
      const renew = options => admin.post(`/api/loans/${second}/renew`, undefined, options)
      assert.deepEqual(statuses(await together([renew, renew])), [200, 409])
      assert.equal(db('SELECT renewals FROM loans WHERE id = ?', [second])[0].renewals, 1)
    })

    test('a loan that waits too long for a lock is refused with a retry message', async () => {
      const book = freshBook()
      const body = basket(2, [book], 3)
      const holder = spawn(PHP, ['-r', `require 'api/src/bootstrap.php'; $db = Library\\Database::pdo(); $db->beginTransaction();
        $db->query('SELECT id FROM members WHERE id = 2 FOR UPDATE')->fetchAll(); echo 'locked'; sleep(9);`], { cwd: root, env })
      try {
        await new Promise((done, fail) => {
          holder.stdout.once('data', done)
          holder.once('exit', code => fail(new Error(`lock holder stopped with ${code}`)))
        })
        const response = await admin.post('/api/loans', body)
        assert.equal(response.status, 409, response.text)
        assert.match(response.message, /thử lại/)
        assert.equal(db('SELECT COUNT(*) AS n FROM loans WHERE book_id = ?', [book])[0].n, 0)
      } finally {
        holder.kill()
      }
    })
  })
})
