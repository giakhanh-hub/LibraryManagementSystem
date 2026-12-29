// Copies, reservations, notifications, reports and search.
// PHP_BIN=/path/to/php node --test tests/library.test.mjs
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { PHP, PASSWORD, client, environment, install, mailServer, phpServer, root, sql, temporaryDirectory } from './support.mjs'

const run = promisify(execFile)
let mail, env, servers, logs, admin, admins, guest, readers
const db = (statement, values) => sql(env, statement, values)
const value = (statement, values) => Object.values(db(statement, values)[0] ?? {})[0]
const addDays = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
const script = join(root, 'api/bin/notify.php')
const jobs = () => run(PHP, [script], { env }).then(r => r.stdout)
const statuses = responses => responses.map(r => r.status).sort()

let serial = 0
async function signedIn(login, base = servers[0].url) {
  const person = client(base)
  const response = await person.login(login)
  assert.equal(response.status, 200, `sign in ${login}: ${response.text}`)
  return person
}
// a new student without loans, holds or notices
async function reader() {
  serial++
  const email = `doc.gia.thu${serial}@example.com`
  db(`INSERT INTO members (member_type, member_code, full_name, email, password_hash, state)
    SELECT 'student', ?, ?, ?, password_hash, 'active' FROM members WHERE id = 1`, [`THU${serial}`, `Người Thử ${serial}`, email])
  const id = value('SELECT id FROM members WHERE email = ?', [email])
  return { id, email, card: `M${String(id).padStart(7, '0')}` }
}
async function book(copies = 1, title = 'Sách nghiệp vụ') {
  const data = new FormData()
  for (const [name, field] of Object.entries({ category_id: '1', name: title, author: 'Tác Giả Thử', quantity: String(copies), shelf: 'T9-01', isbn: '' })) {
    data.append(name, field)
  }
  const created = await admin.post('/api/books', data)
  assert.equal(created.status, 201, created.text)
  const rows = db('SELECT id, copy_code, barcode FROM book_copies WHERE book_id = ? ORDER BY id', [created.data.id])
  return { id: created.data.id, title, copies: rows }
}
const lend = (member, copies, extra = {}, who = admin) =>
  who.post('/api/loans', { member_id: member.id, copy_ids: copies.map(c => c.id), due_on: addDays(today(), 7), ...extra })
async function lent(member, copy) {
  const response = await lend(member, [copy])
  assert.equal(response.status, 201, response.text)
  return response.data.items[0].loan_id
}
const reservation = id => db('SELECT state, copy_id, member_id FROM reservations WHERE id = ?', [id])[0]
const stateOf = async copy => (await admin.get(`/api/copies/${copy.id}`)).data.state

before(async () => {
  mail = await mailServer()
  logs = temporaryDirectory()
  env = environment({
    MAIL_TRANSPORT: 'smtp', MAIL_HOST: '127.0.0.1', MAIL_PORT: String(mail.port), MAIL_ENCRYPTION: 'none', BATCH_LOG_DIR: logs.path,
  })
  install(env)
  servers = await Promise.all([8041, 8042, 8043].map(port => phpServer(env, port)))
  guest = client(servers[0].url)
  admin = await signedIn('admin001')
  // separate sessions, so parallel requests do not queue behind one session file
  admins = [admin, await signedIn('admin001', servers[1].url), await signedIn('admin001', servers[2].url)]
})
after(() => {
  servers?.forEach(server => server.stop())
  mail?.close()
  logs?.remove()
})

describe('copies and codes', () => {
  test('every copy has its own code and barcode', async () => {
    const b = await book(3)
    assert.equal(new Set(b.copies.map(c => c.copy_code)).size, 3)
    assert.equal(new Set(b.copies.map(c => c.barcode)).size, 3)
    const more = await admin.post(`/api/books/${b.id}/copies`, { count: 2, shelf: 'T9-02' })
    assert.equal(more.status, 201, more.text)
    assert.equal((await admin.get(`/api/books/${b.id}`)).data.quantity, 5)
  })

  test('scanning tells the kinds of code apart', async () => {
    const b = await book()
    const person = await reader()
    db("UPDATE books SET isbn = '2000000999990' WHERE id = ?", [b.id])
    const scan = (code, expect = '') => admin.get(`/api/scan?code=${encodeURIComponent(code)}&expect=${expect}`)
    assert.equal((await scan(b.copies[0].barcode)).data.copy.id, b.copies[0].id)
    assert.equal((await scan(b.copies[0].copy_code.toLowerCase())).data.kind, 'copy')
    assert.equal((await scan(person.card)).data.member.id, person.id)
    assert.equal((await scan('2000000999990')).data.kind, 'isbn')
    assert.equal((await scan('C9999999')).status, 404)
    assert.match((await scan('2000000999990', 'copy')).message, /ISBN/)
    assert.equal((await scan(person.card, 'copy')).status, 422)
    assert.equal((await scan(b.copies[0].barcode, 'member')).status, 422)
  })

  test('a barcode cannot be shared or look like a library card', async () => {
    const b = await book(2)
    const set = barcode => admin.post(`/api/copies/${b.copies[0].id}`, { barcode, shelf: 'T9-01' })
    for (const bad of [b.copies[1].barcode, b.copies[1].copy_code, 'M0000001', 'a b']) assert.equal((await set(bad)).status, 422, bad)
    assert.equal((await set('KHO-0001')).data.barcode, 'KHO-0001')
  })

  test('damaged, lost and withdrawn copies cannot be lent; history is kept', async () => {
    const b = await book(1)
    const copy = b.copies[0]
    const person = await reader()
    const move = (service, condition = 'good', reason = 'Kiểm kê') => admin.post(`/api/copies/${copy.id}/status`, { service, condition, reason })
    assert.equal((await move('in_service', 'damaged')).status, 422)
    assert.equal((await move('lost', 'good', '')).status, 422)
    for (const service of ['maintenance', 'lost', 'withdrawn']) {
      assert.equal((await move(service)).status, 200)
      assert.equal((await lend(person, [copy])).status, 422, service)
    }
    assert.equal((await move('in_service', 'worn')).data.state, 'available')
    const detail = (await admin.get(`/api/copies/${copy.id}`)).data
    assert.equal(detail.events.length, 4)
    assert.equal(detail.events[0].staff, 'admin001')
    await lent(person, copy)
    assert.equal((await move('lost')).status, 409, 'a lent copy is recorded at the return desk')
    assert.equal((await admin.delete(`/api/books/${b.id}`)).status, 409)
  })
})

describe('lending desk', () => {
  test('a basket is lent together or not at all', async () => {
    const person = await reader()
    const [a, b, c] = [await book(), await book(), await book()]
    await admin.post(`/api/copies/${c.copies[0].id}/status`, { service: 'maintenance', reason: 'Bung gáy' })
    const refused = await lend(person, [a.copies[0], b.copies[0], c.copies[0]])
    assert.equal(refused.status, 422)
    assert.equal(value('SELECT COUNT(*) FROM loans WHERE member_id = ?', [person.id]), 0)
    const done = await lend(person, [a.copies[0], b.copies[0]])
    assert.equal(done.status, 201, done.text)
    assert.equal(done.data.items.length, 2)
  })

  test('two librarians cannot lend one copy', async () => {
    for (let round = 0; round < 5; round++) {
      const b = await book()
      const [first, second] = [await reader(), await reader()]
      const results = await Promise.all([lend(first, b.copies, {}, admins[1]), lend(second, b.copies, {}, admins[2])])
      assert.deepEqual(statuses(results), [201, 422], results.map(r => r.text).join('\n'))
      assert.equal(value('SELECT COUNT(*) FROM loans WHERE open_copy = ?', [b.copies[0].id]), 1)
    }
  })

  test('a repeated request answers the same without lending twice', async () => {
    const b = await book(2)
    const person = await reader()
    const body = { request_id: 'desk-0001-abcdef' }
    const results = await Promise.all([lend(person, [b.copies[0]], body, admins[1]), lend(person, [b.copies[0]], body, admins[2])])
    assert.deepEqual(statuses(results), [201, 201], results.map(r => r.text).join('\n'))
    assert.equal(results[0].data.items[0].loan_id, results[1].data.items[0].loan_id)
    assert.equal((await lend(person, [b.copies[0]], body)).data.items[0].loan_id, results[0].data.items[0].loan_id)
    assert.equal(value('SELECT COUNT(*) FROM loans WHERE member_id = ?', [person.id]), 1)
  })

  test('damage and loss are recorded while returning', async () => {
    const b = await book(2)
    const person = await reader()
    const loans = [await lent(person, b.copies[0])]
    const receive = (id, body) => admin.post(`/api/loans/${id}/return`, body)
    assert.equal((await receive(loans[0], { condition: 'lost' })).status, 422, 'needs a note')
    assert.equal((await receive(loans[0], { condition: 'lost', note: 'Bạn đọc báo mất' })).data.status, 'lost')
    assert.equal(await stateOf(b.copies[0]), 'lost')
    const second = await lent(person, b.copies[1])
    assert.equal((await receive(second, { condition: 'damaged', note: 'Rách bìa' })).status, 200)
    assert.equal(await stateOf(b.copies[1]), 'maintenance')
    assert.equal((await admin.get(`/api/books/${b.id}`)).data.available, 0)
  })

  test('an old loan without a copy is matched when the book comes back', async () => {
    const b = await book(2)
    const person = await reader()
    db('INSERT INTO loans (book_id, member_id, lent_on, due_on, lent_by) VALUES (?, ?, CURDATE(), CURDATE() + INTERVAL 7 DAY, 1)', [b.id, person.id])
    assert.equal((await admin.get(`/api/books/${b.id}`)).data.available, 1, 'it still occupies one copy')
    const found = await admin.get(`/api/returns/lookup?code=${b.copies[0].barcode}`)
    assert.equal(found.data.candidates.length, 1, found.text)
    const done = await admin.post(`/api/loans/${found.data.candidates[0].id}/return`, { copy_id: b.copies[0].id })
    assert.equal(done.data.barcode, b.copies[0].barcode)
    assert.equal((await admin.get(`/api/returns/lookup?code=${b.copies[0].barcode}`)).status, 409)
  })
})

describe('reservations', () => {
  let b, holder, first, second, third
  const reserve = async person => (await signedIn(person.email)).post('/api/reservations', { book_id: b.id })

  before(async () => {
    b = await book(1, 'Sách được chờ')
    holder = await reader()
    ;[first, second, third] = [await reader(), await reader(), await reader()]
  })

  test('only when no copy is free, once per reader', async () => {
    assert.match((await reserve(first)).message, /còn trên kệ/)
    await lent(holder, b.copies[0])
    assert.match((await reserve(holder)).message, /đang mượn/)
    const one = await reserve(first)
    assert.equal(one.status, 201, one.text)
    assert.equal(one.data.position, 1)
    assert.equal((await reserve(first)).status, 409)
    assert.equal((await reserve(second)).data.position, 2)
    assert.equal((await guest.post('/api/reservations', { book_id: b.id })).status, 401)
    assert.equal((await admin.post('/api/reservations', { book_id: b.id })).status, 403)
  })

  test('two readers reserving at once both get a place in order', async () => {
    const other = await book(1)
    await lent(await reader(), other.copies[0])
    const people = [await reader(), await reader()]
    const sessions = [await signedIn(people[0].email, servers[1].url), await signedIn(people[1].email, servers[2].url)]
    const results = await Promise.all(sessions.map(s => s.post('/api/reservations', { book_id: other.id })))
    assert.deepEqual(statuses(results), [201, 201])
    assert.deepEqual(results.map(r => r.data.position).sort(), [1, 2])
  })

  test('a waiting reader blocks renewal', async () => {
    const loan = value('SELECT id FROM loans WHERE member_id = ? AND returned_on IS NULL', [holder.id])
    assert.match((await admin.post(`/api/loans/${loan}/renew`)).message, /đang chờ/)
  })

  test('the returned copy goes to the head of the queue', async () => {
    const loan = value('SELECT id FROM loans WHERE member_id = ? AND returned_on IS NULL', [holder.id])
    const done = await admin.post(`/api/loans/${loan}/return`)
    assert.equal(done.data.held_for.member_code, value('SELECT member_code FROM members WHERE id = ?', [first.id]))
    assert.equal(await stateOf(b.copies[0]), 'on_hold')
    assert.equal((await admin.get(`/api/books/${b.id}`)).data.available, 0)
    assert.match((await lend(third, b.copies)).errors.copy_ids, /giữ cho người đặt trước/)
    const person = await signedIn(first.email)
    const notices = (await person.get('/api/notifications')).data
    assert.ok(notices.items.some(n => n.kind === 'hold_ready'))
    const unread = notices.unread
    await person.post(`/api/notifications/${notices.items[0].id}/read`)
    assert.equal((await person.get('/api/notifications/unread')).data.unread, unread - 1)
    const other = await signedIn(third.email)
    assert.equal((await other.post(`/api/notifications/${notices.items[0].id}/read`)).status, 404)
  })

  test('cancelling a held copy passes it on; nobody cancels for others', async () => {
    const [mine] = db("SELECT id FROM reservations WHERE member_id = ? AND state = 'ready'", [first.id])
    assert.equal((await (await signedIn(third.email)).delete(`/api/my-reservations/${mine.id}`)).status, 404)
    assert.equal((await (await signedIn(first.email)).delete(`/api/my-reservations/${mine.id}`)).status, 200)
    const [next] = db("SELECT id, member_id FROM reservations WHERE copy_id = ? AND state = 'ready'", [b.copies[0].id])
    assert.equal(next.member_id, second.id)
  })

  test('an expired hold moves to the next reader, once, even with two jobs at the same time', async () => {
    assert.equal((await reserve(third)).status, 201)
    db("UPDATE reservations SET expires_at = NOW() - INTERVAL 1 MINUTE WHERE book_id = ? AND state = 'ready'", [b.id])
    await Promise.all([jobs(), jobs(), jobs()])
    const [expired] = db("SELECT id FROM reservations WHERE member_id = ? AND state = 'expired'", [second.id])
    assert.ok(expired)
    const [now] = db("SELECT member_id FROM reservations WHERE copy_id = ? AND state = 'ready'", [b.copies[0].id])
    assert.equal(now.member_id, third.id)
    assert.equal(value('SELECT COUNT(*) FROM notifications WHERE dedupe_key = ?', [`expired:${expired.id}`]), 1)
  })

  test('the reader it is held for borrows it', async () => {
    const [mine] = db("SELECT id FROM reservations WHERE member_id = ? AND state = 'ready'", [third.id])
    await lent(third, b.copies[0])
    assert.equal(reservation(mine.id).state, 'collected')
  })

  test('a copy leaving service returns its reader to the queue', async () => {
    const other = await book(1)
    const [out, waiting] = [await reader(), await reader()]
    const loan = await lent(out, other.copies[0])
    const session = await signedIn(waiting.email)
    const { id } = (await session.post('/api/reservations', { book_id: other.id })).data
    await admin.post(`/api/loans/${loan}/return`)
    await admin.post(`/api/copies/${other.copies[0].id}/status`, { service: 'maintenance', reason: 'Bung gáy' })
    assert.equal(reservation(id).state, 'waiting')
    await admin.post(`/api/copies/${other.copies[0].id}/status`, { service: 'in_service', condition: 'good' })
    assert.equal(reservation(id).state, 'ready')
    await admin.post(`/api/members/${waiting.id}/lock`)
    assert.equal(reservation(id).state, 'cancelled')
    assert.equal(await stateOf(other.copies[0]), 'available')
  })

  test('the limit on active reservations applies', async () => {
    const person = await reader()
    const session = await signedIn(person.email)
    const answers = []
    for (let i = 0; i < 4; i++) {
      const title = await book(1)
      await lent(await reader(), title.copies[0])
      answers.push((await session.post('/api/reservations', { book_id: title.id })).status)
    }
    assert.deepEqual(answers, [201, 201, 201, 409])
  })
})

describe('reminders', () => {
  test('due and overdue notices are sent once, and failed mail is retried', async () => {
    db('DELETE FROM notifications')
    const person = await reader()
    const b = await book(2)
    db('INSERT INTO loans (book_id, copy_id, member_id, lent_on, due_on, lent_by) VALUES (?, ?, ?, CURDATE() - INTERVAL 9 DAY, CURDATE() - INTERVAL 1 DAY, 1)', [b.id, b.copies[0].id, person.id])
    const mine = () => db('SELECT kind FROM notifications WHERE member_id = ?', [person.id]).map(r => r.kind)
    mail.state.fail = true
    await assert.rejects(jobs(), error => error.code === 2)
    assert.deepEqual(mine(), ['overdue'])
    mail.state.fail = false
    await Promise.all([jobs(), jobs()])
    assert.deepEqual(mine(), ['overdue'])
    assert.equal(mail.messages.filter(m => m.to === person.email).length, 0, 'waits before retrying')
    db('UPDATE email_outbox SET next_attempt_at = NOW() - INTERVAL 1 SECOND WHERE sent_at IS NULL')
    await Promise.all([jobs(), jobs()])
    assert.equal(mail.messages.filter(m => m.to === person.email).length, 1)
  })

  test('the job fails loudly without a database', () => {
    assert.throws(() => execFileSync(PHP, [script], { env: { ...env, DB_NAME: 'no_such_database_test' }, stdio: 'pipe' }), error => error.status === 1)
  })
})

describe('reports, settings and search', () => {
  const download = async path => {
    const response = await fetch(servers[0].url + path, { headers: { Cookie: adminCookie } })
    return { status: response.status, type: response.headers.get('content-type'), body: Buffer.from(await response.arrayBuffer()) }
  }
  let adminCookie
  before(async () => {
    const start = await fetch(`${servers[0].url}/api/session`)
    const cookie = start.headers.get('set-cookie').split(';')[0]
    const { data } = await start.json()
    const signed = await fetch(`${servers[0].url}/api/session`, {
      method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': data.csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: 'admin001', password: PASSWORD }),
    })
    await signed.arrayBuffer()
    adminCookie = signed.headers.get('set-cookie')?.split(';')[0] ?? cookie
  })

  test('CSV keeps Vietnamese and defuses formulas; XLSX is a zip', async () => {
    await book(1, '=HYPERLINK("http://x","bấm")')
    const csv = await download('/api/reports?name=catalogue')
    assert.equal(csv.status, 200)
    assert.match(csv.type, /text\/csv/)
    const text = csv.body.toString('utf8')
    assert.ok(text.startsWith('﻿'))
    assert.ok(text.includes(`"'=HYPERLINK(""http://x"",""bấm"")"`))
    for (const name of ['stock', 'copies', 'damaged', 'open-loans', 'overdue', 'transactions', 'reservations']) {
      const report = await download(`/api/reports?name=${name}`)
      assert.equal(report.status, 200, name)
      assert.ok(!/password|@example\.com/.test(report.body.toString()), name)
    }
    const xlsx = await download('/api/reports?name=catalogue&format=xlsx')
    assert.equal(xlsx.body.subarray(0, 2).toString(), 'PK')
    assert.ok(xlsx.body.includes('xl/worksheets/sheet1.xml'))
    assert.equal((await download('/api/reports?name=members')).status, 404)
    assert.equal((await guest.get('/api/reports?name=catalogue')).status, 401)
    assert.equal((await (await signedIn('minh.anh@example.com')).get('/api/reports?name=catalogue')).status, 403)
  })

  test('the activity log records actions without secrets', async () => {
    await client(servers[0].url).login('admin001', 'sai-mat-khau-1')
    const log = (await admin.get('/api/audit?limit=20')).data
    assert.ok(log.total > 0)
    const denied = (await admin.get('/api/audit?action=session')).data.items.find(r => r.outcome === 'denied')
    assert.equal(denied.actor_type, 'guest')
    const all = JSON.stringify(db('SELECT * FROM audit_log'))
    assert.ok(!all.includes('sai-mat-khau-1') && !all.includes(PASSWORD))
    for (const action of ['loan.create', 'loan.return', 'copy.status', 'reservation.create', 'report.export', 'member.lock']) {
      assert.ok(value('SELECT COUNT(*) FROM audit_log WHERE action = ?', [action]) > 0, action)
    }
    assert.equal((await (await signedIn('minh.anh@example.com')).get('/api/audit')).status, 403)
  })

  test('rules are validated and take effect', async () => {
    const current = (await admin.get('/api/settings')).data
    const policies = Object.fromEntries(current.policies.map(p => [p.member_type, p]))
    const bad = await admin.post('/api/settings', { policies, settings: { ...current.settings, hold_hours: 0 } })
    assert.deepEqual(Object.keys(bad.errors), ['hold_hours'])
    assert.equal((await admin.post('/api/settings', { policies, settings: { ...current.settings, hold_hours: 24 } })).status, 200)
    assert.equal(value("SELECT value FROM settings WHERE name = 'hold_hours'"), 24)
  })

  test('dashboard figures follow the data and the date range', async () => {
    const data = (await admin.get('/api/dashboard')).data
    assert.equal(data.copies, value("SELECT COUNT(*) FROM book_copies WHERE service <> 'withdrawn'"))
    assert.equal(data.reservations, value("SELECT COUNT(*) FROM reservations WHERE state IN ('waiting', 'ready')"))
    assert.equal(data.damaged_or_lost, value("SELECT COUNT(*) FROM book_copies WHERE service IN ('maintenance', 'lost')"))
    assert.equal(data.series.length, 30)
    assert.equal(data.series.reduce((sum, d) => sum + d.loans, 0), data.loans)
    const year = (await admin.get(`/api/dashboard?from=${addDays(today(), -300)}&to=${today()}`)).data
    assert.equal(year.granularity, 'month')
    assert.equal(year.loans, value('SELECT COUNT(*) FROM loans WHERE lent_on >= ?', [addDays(today(), -300)]))
    assert.equal((await admin.get('/api/dashboard?from=2026-13-01')).status, 422)
  })

  test('search ignores accents and finds copy codes, keywords and shelves', async () => {
    const find = async q => (await guest.get(`/api/catalogue?limit=20&q=${encodeURIComponent(q)}`)).data
    const accented = (await find('lập trình')).total
    assert.ok(accented > 0)
    assert.equal((await find('lap trinh')).total, accented)
    assert.ok((await find('duong ha vi')).total > 0)
    const [copy] = db('SELECT copy_code, barcode, book_id FROM book_copies WHERE book_id = 30 LIMIT 1')
    for (const code of [copy.copy_code, copy.barcode]) assert.equal((await find(code)).items[0].id, copy.book_id)
    for (const q of ["' OR 1=1 --", '%', '_', 'z'.repeat(100)]) assert.equal((await find(q)).total, 0, q)
    const sorted = (await guest.get('/api/catalogue?sort=title&limit=20')).data.items.map(i => i.id)
    assert.deepEqual(sorted, db('SELECT id FROM books ORDER BY title, id LIMIT 20').map(r => r.id))
    const second = (await guest.get('/api/catalogue?sort=title&limit=20&page=2')).data.items.map(i => i.id)
    assert.deepEqual(second, db('SELECT id FROM books ORDER BY title, id LIMIT 20 OFFSET 20').map(r => r.id))
  })

  test('suggestions are explained, skip known books and handle a new reader', async () => {
    const similar = (await guest.get('/api/catalogue/25/similar')).data.items
    assert.ok(similar.length > 0 && similar.every(i => i.id !== 25 && i.reason))
    assert.equal(similar[0].id, 26, 'same author and subject come first')
    const fresh = await reader()
    const cold = (await (await signedIn(fresh.email)).get('/api/recommendations')).data
    assert.equal(cold.personal, false)
    assert.equal(cold.items.length, 6)
    const [copy] = db('SELECT id FROM book_copies c WHERE book_id = 25 AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.open_copy = c.id) LIMIT 1')
    await lent(fresh, copy)
    const mine = (await (await signedIn(fresh.email)).get('/api/recommendations')).data
    assert.equal(mine.personal, true)
    assert.ok(mine.items.every(i => i.id !== 25))
    assert.equal(mine.items[0].id, 26)
  })

  test('suggestions follow a change to the catalogue', async () => {
    const [first, second] = [await book(1, 'Nuôi ong trên sân thượng'), await book(1, 'Sổ tay người làm vườn')]
    const similar = async () => (await guest.get(`/api/catalogue/${first.id}/similar`)).data.items.map(i => i.id)
    await similar()
    db("UPDATE books SET keywords = 'ong mật, tổ ong, lấy mật' WHERE id IN (?, ?)", [first.id, second.id])
    assert.equal((await similar())[0], second.id)
  })

  test('repeated failed sign-ins are slowed down', async () => {
    const visitor = client(servers[0].url)
    const answers = []
    for (let i = 0; i < 11; i++) answers.push((await visitor.login('khoa.thu@example.com', 'sai-mat-khau1')).status)
    assert.deepEqual([answers[9], answers[10]], [401, 429])
    // one address trying many accounts is stopped too
    const bucket = createHash('sha256').update('sign-in|127.0.0.1').digest('hex')
    for (let i = 0; i < 100; i++) db('INSERT INTO throttle (bucket, at) VALUES (?, ?)', [bucket, `${today()} 23:59:59`])
    assert.equal((await visitor.login('ai.do@example.com', 'sai-mat-khau1')).status, 429)
    db('DELETE FROM throttle WHERE bucket = ?', [bucket])
  })
})
