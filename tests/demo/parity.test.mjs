// The browser demo against the PHP API: the same data, the same requests, the same answers.
// Needs PHP and MariaDB like the other suites, and `npm ci` in web/.
//   node --test tests/demo/parity.test.mjs
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { PASSWORD, client, environment, install, phpServer, sql } from '../support.mjs'
import { exportSeed } from '../../db/demo/export-browser-seed.mjs'
import { demoBackend, demoClient } from './helpers.mjs'

// the database runs on +07:00; the adapter uses the clock of its machine
process.env.TZ = 'Asia/Ho_Chi_Minh'

const env = environment({ DB_NAME: process.env.TEST_DB_NAME || 'lib_demo_parity_test', MAIL_TRANSPORT: 'none' })
let php
let backend
const actors = {}

before(async () => {
  install(env)
  const seed = exportSeed(env)
  php = await phpServer(env, 8031)
  backend = demoBackend(seed)
  const demo = demoClient(backend)
  const server = client(php.url)
  actors.guest = { php: client(php.url), demo: demoClient(demoBackend(seed)) }
  actors.admin = { php: server, demo }
  assert.equal((await server.login('admin001')).status, 200)
  assert.equal((await demo.login('admin001')).status, 200)
})
after(() => php?.stop())

// what may differ: the clock time, where pictures are served from and the CSRF token
function normal(value, key = '') {
  if (Array.isArray(value)) return value.map(item => normal(item, key))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([name]) => name !== 'csrf' && name !== 'demo')
      .map(([name, item]) => [name, normal(item, name)]))
  }
  if (typeof value !== 'string') return value
  if (['cover', 'avatar', 'photo'].includes(key)) return value.split('/').at(-1)
  // MariaDB sometimes adds empty microseconds
  return value.replace(/(\d{4}-\d{2}-\d{2})[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?/g, '$1 <time>')
}

// notices are numbered in the order they were written, which is not the same on both sides
const unnumbered = data => (data?.items?.[0]?.kind && data.unread !== undefined ? { ...data, items: data.items.map(({ id, ...rest }) => rest) } : data)
const shown = ({ status, message, errors, data }) => normal({ status, message: message ?? '', errors, data: unnumbered(data ?? null) })

/** Sends the same request to both and returns the PHP answer. */
async function same(who, method, path, body) {
  const answers = []
  for (const side of [actors[who].php, actors[who].demo]) {
    answers.push(await (method === 'GET' ? side.get(path) : method === 'DELETE' ? side.delete(path) : side.post(path, body)))
  }
  assert.deepStrictEqual(shown(answers[1]), shown(answers[0]), `${who} ${method} ${path} ${JSON.stringify(body ?? '')}`)
  return answers[0]
}
const read = async (who, paths) => { for (const path of paths) await same(who, 'GET', path) }

const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
let today

// the server writes them from a scheduled script, the demo when it is opened
test('the reminders written on the first day', async () => {
  const columns = 'member_id, kind, message, dedupe_key'
  const listed = rows => rows.map(r => columns.split(', ').map(c => normal(String(r[c]))).join(' | ')).sort()
  const written = await backend.store.run(db => db.all('notifications'))
  assert.deepStrictEqual(listed(written), listed(sql(env, `SELECT ${columns} FROM notifications`)))
})

test('what a visitor sees without signing in', async () => {
  await read('guest', ['/api/session', '/api/library',
    '/api/catalogue', '/api/catalogue?limit=20&page=3', '/api/catalogue?sort=title&limit=20', '/api/catalogue?sort=author',
    '/api/catalogue?sort=popular&limit=20', '/api/catalogue?q=lap+trinh', '/api/catalogue?q=Python', '/api/catalogue?q=đất',
    '/api/catalogue?q=khong+co+gi', '/api/catalogue?category_id=1&available=1', '/api/catalogue?category_id=999',
    '/api/catalogue/1', '/api/catalogue/17', '/api/catalogue/999999', '/api/catalogue/1/similar', '/api/catalogue/17/similar',
    '/api/catalogue/60/similar', '/api/books', '/api/my-loans'])
})

test('the librarian screens', async () => {
  today = (await actors.admin.php.get('/api/dashboard')).data.to
  await read('admin', ['/api/dashboard', `/api/dashboard?from=${addDays(today, -90)}&to=${today}`,
    '/api/books', '/api/books?q=python', '/api/books?category_id=2&limit=20', '/api/books?page=2', '/api/books/1', '/api/books/17',
    '/api/categories', '/api/categories/1',
    '/api/copies', '/api/copies?state=on_loan&limit=20', '/api/copies?state=lost', '/api/copies?state=maintenance', '/api/copies?q=BC',
    '/api/copies?book_id=1', '/api/copies/1', '/api/copies/40', '/api/copies/999999',
    '/api/members', '/api/members?q=minh', '/api/members?page=2&limit=20', '/api/members/1',
    '/api/lending/members?q=an', '/api/lending/members/1', '/api/lending/members/2',
    '/api/loans', '/api/loans?status=overdue&limit=20', '/api/loans?status[]=borrowing&status[]=overdue', '/api/loans?status[]=borrowing', '/api/loans?status[]=returned&from=2026-01-01&limit=20', '/api/loans?q=python',
    '/api/history', '/api/history?limit=20&page=4', '/api/reservations', '/api/settings', '/api/scan?code=khong-co'])
})

test('the spreadsheets are the same, byte for byte', async () => {
  for (const name of ['catalogue', 'stock', 'copies', 'damaged', 'reservations']) {
    for (const format of ['csv', 'xlsx']) {
      const path = `/api/reports?name=${name}&format=${format}`
      const file = (await actors.admin.php.get(path)).bytes
      const [, , content] = (await backend.send(path)).payload.data.download
      // MariaDB can print empty microseconds after a time
      const text = bytes => Buffer.from(bytes).toString().replace(/(\d{2}:\d{2}):\d{2}(\.\d+)?/g, '$1')
      if (format === 'csv') assert.equal(text(content), text(file), path)
      else assert.ok(Buffer.from(content).equals(file), path)
    }
  }
})

test('lending, returning and renewing', async () => {
  const members = []
  for (let page = 1; page <= 3; page++) members.push(...(await actors.admin.php.get(`/api/members?limit=20&page=${page}`)).data.items)
  const desk = []
  for (const member of members) desk.push((await same('admin', 'GET', `/api/lending/members/${member.id}`)).data?.member)
  const free = desk.filter(m => m && m.open_count === 0 && m.overdue_count === 0)
  assert.ok(free.length >= 2, 'the seed has readers without loans')
  const [first, second] = free
  const late = desk.find(m => m?.overdue_count > 0)
  assert.ok(late, 'the seed has a reader with an overdue book')
  const copies = (await actors.admin.php.get('/api/copies?state=available&limit=200')).data.items
  const titles = [...new Map(copies.map(c => [c.book_id, c])).values()]
  const [a, b, c] = titles
  const loan = (member, list, due = addDays(today, 7)) => same('admin', 'POST', '/api/loans', { member_id: member.id, copy_ids: list.map(x => x.id), due_on: due })

  await same('admin', 'GET', `/api/scan?code=${a.barcode}`)
  await loan(first, [], today)
  await loan(first, [a], addDays(today, -1))
  await loan(first, [a], addDays(today, 400))
  const made = await loan(first, [a, b])
  assert.equal(made.status, 201, made.message)
  await loan(second, [a])
  await loan(late, [c])
  await loan(first, titles.slice(2, 12))
  const [one, two] = made.data.items.map(item => item.loan_id)

  await same('admin', 'GET', `/api/returns/lookup?code=${a.barcode}`)
  await same('admin', 'POST', `/api/loans/${one}/renew`, {})
  await same('admin', 'POST', `/api/loans/${one}/renew`, {})
  await same('admin', 'POST', `/api/loans/${one}/renew`, {})
  await same('admin', 'POST', `/api/loans/${one}/return`, { condition: 'good', note: '' })
  await same('admin', 'POST', `/api/loans/${one}/return`, { condition: 'good' })
  await same('admin', 'POST', `/api/loans/${two}/return`, { condition: 'damaged', note: 'Rách bìa' })
  await same('admin', 'POST', '/api/loans/999999/return', { condition: 'good' })
  const third = await loan(second, [a])
  await same('admin', 'POST', `/api/loans/${third.data.items[0].loan_id}/return`, { condition: 'lost' })
  await read('admin', [`/api/copies/${a.id}`, `/api/copies/${b.id}`, `/api/lending/members/${first.id}`, '/api/dashboard', '/api/loans', '/api/history'])
})

test('catalogue maintenance', async () => {
  await same('admin', 'POST', '/api/categories', { code: '', name: '', position: 'x' })
  const category = await same('admin', 'POST', '/api/categories', { code: 'THU', name: 'Thể loại thử', position: '90' })
  assert.equal(category.status, 201, category.message)
  await same('admin', 'POST', '/api/categories', { code: 'THU', name: 'Thể loại thử', position: '91' })
  await same('admin', 'POST', '/api/books', { category_id: '999', name: '', author: '', quantity: '0', isbn: '123' })
  const book = await same('admin', 'POST', '/api/books', { category_id: String(category.data.id), name: 'Sách đối chiếu', author: 'Tác Giả', quantity: '2', shelf: 'T9-01', isbn: '' })
  assert.equal(book.status, 201, book.message)
  const id = book.data.id
  await same('admin', 'POST', `/api/books/${id}`, { category_id: '1', name: 'Sách đối chiếu (in lại)', author: 'Tác Giả', year: '2024', isbn: '', description: 'Mô tả', keywords: 'thử' })
  await same('admin', 'POST', `/api/books/${id}/copies`, { count: '2', shelf: 'T9-02', condition: 'good' })
  await read('admin', [`/api/books/${id}`, `/api/copies?book_id=${id}`, '/api/categories'])
  const copy = (await actors.admin.php.get(`/api/copies?book_id=${id}`)).data.items[0]
  await same('admin', 'POST', `/api/copies/${copy.id}`, { shelf: 'T9-03', barcode: '', note: 'Ghi chú' })
  await same('admin', 'POST', `/api/copies/${copy.id}/status`, { service: 'maintenance', condition: 'damaged', reason: 'Đóng lại bìa' })
  await same('admin', 'POST', `/api/copies/${copy.id}/status`, { service: 'nonsense' })
  await read('admin', [`/api/copies/${copy.id}`, `/api/books/${id}`])
  await same('admin', 'DELETE', `/api/categories/${category.data.id}`)
  await same('admin', 'DELETE', '/api/books/1')
  await same('admin', 'DELETE', `/api/books/${id}`)
  await same('admin', 'DELETE', '/api/categories/999999')
})

test('readers and the lending rules', async () => {
  await same('admin', 'POST', '/api/members', { name: '', type: 'x', member_code: '', email: 'sai', password: '' })
  await same('admin', 'POST', '/api/members/1/lock', {})
  await same('admin', 'GET', '/api/members/1')
  await same('admin', 'POST', '/api/members/1/unlock', {})
  await same('admin', 'DELETE', '/api/members/1')
  const current = (await same('admin', 'GET', '/api/settings')).data
  const policies = Object.fromEntries(current.policies.map(p => [p.member_type, p]))
  await same('admin', 'POST', '/api/settings', { policies, settings: { ...current.settings, hold_hours: 0 } })
  await same('admin', 'POST', '/api/settings', { policies, settings: { ...current.settings, hold_hours: 24 } })
  await read('admin', ['/api/settings', '/api/library'])
})

test('a reader reserving, waiting and renewing', async () => {
  const readers = {}
  for (const name of ['minh.anh@example.com']) {
    readers[name] = { php: client(php.url), demo: demoClient(backend) }
  }
  Object.assign(actors, readers)
  const who = 'minh.anh@example.com'
  // the demo keeps one account signed in per browser, so the librarian is done from here on
  assert.equal((await actors[who].php.login(who, PASSWORD)).status, 200)
  assert.equal((await actors[who].demo.login(who)).status, 200)
  await read(who, ['/api/session', '/api/my-loans', '/api/my-reservations', '/api/notifications', '/api/notifications/unread',
    '/api/recommendations', '/api/profile', '/api/catalogue', '/api/dashboard'])

  const items = []
  for (let page = 1; page <= 5; page++) items.push(...(await actors[who].php.get(`/api/catalogue?limit=20&page=${page}`)).data.items)
  const gone = items.find(b => !b.available && b.quantity > 0)
  const there = items.find(b => b.available > 0)
  await same(who, 'POST', '/api/reservations', { book_id: there.id })
  if (gone) {
    await same(who, 'POST', '/api/reservations', { book_id: gone.id })
    await same(who, 'POST', '/api/reservations', { book_id: gone.id })
    const mine = await same(who, 'GET', '/api/my-reservations')
    const waiting = mine.data.items.find(r => r.book_id === gone.id && r.state === 'waiting')
    if (waiting) await same(who, 'DELETE', `/api/my-reservations/${waiting.id}`)
  }
  const loans = (await same(who, 'GET', '/api/my-loans')).data
  for (const loan of loans.open.slice(0, 3)) await same(who, 'POST', `/api/my-loans/${loan.id}/renew`, {})
  await same(who, 'POST', '/api/notifications/read-all', {})
  await read(who, ['/api/my-loans', '/api/notifications', '/api/my-reservations', '/api/recommendations'])
})
