// Sessions, access to every route, guessing limits and uploads.
// PHP_BIN=/path/to/php node --test tests/security.test.mjs
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { PHP, PASSWORD, client, environment, form, install, mailServer, phpServer, root, sql, temporaryDirectory } from './support.mjs'

let mail, env, logs, servers, base, routes, admin
const db = (statement, values) => sql(env, statement, values)
const value = (statement, values) => Object.values(db(statement, values)[0] ?? {})[0]
const NEW_PASSWORD = 'Matkhau-moi-9'
const staffTool = (username, password) =>
  execFileSync(PHP, [join(root, 'api/bin/staff.php'), username], { env: { ...env, STAFF_PASSWORD: password }, stdio: 'pipe' }).toString()

async function signedIn(login, password, at = base) {
  const person = client(at)
  const response = await person.login(login, password)
  assert.equal(response.status, 200, `sign in ${login}: ${response.text}`)
  return person
}
let serial = 0
function reader() {
  serial++
  const email = `bao.mat${serial}@example.com`
  db(`INSERT INTO members (member_type, member_code, full_name, email, password_hash, state)
    SELECT 'student', ?, 'Người Thử', ?, password_hash, 'active' FROM members WHERE id = 1`, [`BM${serial}`, email])
  return { id: value('SELECT id FROM members WHERE email = ?', [email]), email, code: `BM${serial}` }
}
const signedOut = async (person, path = '/api/profile') => assert.equal((await person.get(path)).status, 401)

before(async () => {
  mail = await mailServer()
  logs = temporaryDirectory()
  env = environment({
    MAIL_TRANSPORT: 'smtp', MAIL_HOST: '127.0.0.1', MAIL_PORT: String(mail.port), MAIL_ENCRYPTION: 'none', BATCH_LOG_DIR: logs.path,
  })
  install(env)
  servers = await Promise.all([8051, 8052, 8053].map(port => phpServer(env, port)))
  base = servers[0].url
  routes = JSON.parse(execFileSync(PHP, [join(root, 'tests/routes.php')], { env }))
  admin = await signedIn('admin001')
})
after(() => {
  servers?.forEach(server => server.stop())
  mail?.close()
  logs?.remove()
})

describe('every route', () => {
  const send = (person, method, path, options) =>
    method === 'GET' ? person.get(path, options) : method === 'DELETE' ? person.delete(path, options) : person.post(path, {}, options)
  const url = pattern => `/api/${pattern.replace('{id}', '999999')}`

  test('asks guests to sign in and keeps each role to its own screens', async () => {
    const guest = client(base)
    const member = await signedIn(reader().email)
    const guarded = routes.filter(([, , role]) => role !== null)
    // a new public route has to be added here on purpose
    assert.deepEqual(routes.filter(([, , role]) => role === null).map(([method, pattern]) => `${method} ${pattern}`).sort(), [
      'DELETE session', 'GET catalogue', 'GET catalogue/{id}', 'GET catalogue/{id}/similar', 'GET library', 'GET session',
      'POST password-requests', 'POST password-resets', 'POST register', 'POST session',
    ])
    for (const [method, pattern, role] of guarded) {
      assert.equal((await send(guest, method, url(pattern))).status, 401, `guest ${method} ${pattern}`)
      const outsider = role === 'admin' ? member : admin
      assert.equal((await send(outsider, method, url(pattern))).status, 403, `wrong role ${method} ${pattern}`)
    }
  })

  test('answers health checks without starting a session', async () => {
    const answer = await fetch(`${base}/health`)
    assert.equal(answer.status, 200)
    assert.equal(answer.headers.get('set-cookie'), null)
  })

  test('refuses every change without the CSRF token', async () => {
    for (const [method, pattern] of routes.filter(([method]) => method !== 'GET')) {
      const response = await send(admin, method, url(pattern), { csrf: '' })
      assert.equal(response.status, 403, `${method} ${pattern}`)
    }
  })

  test('nobody reads or changes another reader’s data', async () => {
    const [owner, other] = [reader(), reader()]
    db(`INSERT INTO notifications (member_id, kind, message, dedupe_key) VALUES (?, 'reserved', 'Riêng tư', 'idor-1')`, [owner.id])
    const note = value("SELECT id FROM notifications WHERE dedupe_key = 'idor-1'")
    const intruder = await signedIn(other.email)
    assert.equal((await intruder.post(`/api/notifications/${note}/read`, {})).status, 404)
    assert.equal(value('SELECT read_at FROM notifications WHERE id = ?', [note]), null)
    assert.doesNotMatch((await intruder.get('/api/notifications')).text, /Riêng tư/)
    const loan = value('SELECT id FROM loans WHERE returned_on IS NULL AND member_id <> ? LIMIT 1', [other.id])
    assert.equal((await intruder.post(`/api/my-loans/${loan}/renew`, {})).status, 404)
  })
})

describe('sessions end with the password', () => {
  test('a reader changing the password stays signed in only where it was changed', async () => {
    const person = reader()
    const here = await signedIn(person.email)
    const elsewhere = await signedIn(person.email, PASSWORD, servers[1].url)
    assert.equal((await elsewhere.get('/api/profile')).status, 200)
    const changed = await here.post('/api/profile/password', { current_password: PASSWORD, password: NEW_PASSWORD, password_confirm: NEW_PASSWORD })
    assert.equal(changed.status, 200, changed.text)
    assert.equal((await here.get('/api/profile')).status, 200)
    await signedOut(elsewhere)
    assert.equal((await elsewhere.get('/api/session')).data.user, null)
    assert.equal((await client(base).login(person.email, PASSWORD)).status, 401)
    await signedIn(person.email, NEW_PASSWORD)
  })

  test('using a reset link signs the reader out; asking or sending alone does not', async () => {
    const person = reader()
    const session = await signedIn(person.email)
    assert.equal((await client(base).post('/api/password-requests', { email: person.email })).status, 200)
    assert.equal((await session.get('/api/profile')).status, 200, 'asking alone changes nothing')
    assert.equal((await admin.post(`/api/members/${person.id}/reset-password`, {})).status, 200)
    assert.equal((await session.get('/api/profile')).status, 200, 'the old password still works until the link is used')
    const token = mail.messages.at(-1).body.match(/token=([a-f0-9]{64})/)[1]
    assert.equal((await client(base).post('/api/password-resets', { token, password: NEW_PASSWORD, password_confirm: NEW_PASSWORD })).status, 200)
    await signedOut(session)
  })

  test('a librarian editing a reader signs them out only when the password changes', async () => {
    const person = reader()
    const session = await signedIn(person.email)
    const fields = { name: 'Người Thử', type: 'student', member_code: person.code, email: person.email, description: 'Ghi chú' }
    assert.equal((await admin.post(`/api/members/${person.id}`, form(fields))).status, 200)
    assert.equal((await session.get('/api/profile')).status, 200)
    assert.equal((await admin.post(`/api/members/${person.id}`, form({ ...fields, password: NEW_PASSWORD }))).status, 200)
    await signedOut(session)
  })

  test('the librarian tool creates accounts and ends their sessions on a new password', async () => {
    assert.match(staffTool('thuthu.moi', NEW_PASSWORD), /Created/)
    const session = await signedIn('thuthu.moi', NEW_PASSWORD)
    assert.equal((await session.get('/api/members')).status, 200)
    assert.match(staffTool('thuthu.moi', 'Khac-hoan-toan-7'), /Changed/)
    await signedOut(session, '/api/members')
    await signedIn('thuthu.moi', 'Khac-hoan-toan-7')
    assert.throws(() => staffTool('thuthu.moi', 'short'))
    assert.throws(() => staffTool('a@b.com', NEW_PASSWORD))
    assert.doesNotMatch(JSON.stringify(db("SELECT details FROM audit_log WHERE action = 'staff.password'")), /Khac-hoan/)
  })

  test('idle and old sessions expire', async () => {
    for (const [port, limit] of [[8054, { SESSION_IDLE_SECONDS: '2' }], [8055, { SESSION_MAX_SECONDS: '2' }]]) {
      const server = await phpServer({ ...env, ...limit }, port)
      try {
        const session = await signedIn('admin001', PASSWORD, server.url)
        assert.equal((await session.get('/api/members')).status, 200)
        await new Promise(done => setTimeout(done, 3200))
        assert.equal((await session.get('/api/members')).status, 401, Object.keys(limit)[0])
      } finally {
        server.stop()
      }
    }
  })

  test('the session cookie is closed to scripts and can be forced to HTTPS', async () => {
    const plain = (await client(base).get('/api/session')).headers.get('set-cookie')
    assert.match(plain, /HttpOnly/i)
    assert.match(plain, /SameSite=Lax/i)
    assert.doesNotMatch(plain, /Secure/i)
    const server = await phpServer({ ...env, COOKIE_SECURE: '1' }, 8056)
    try {
      assert.match((await client(server.url).get('/api/session')).headers.get('set-cookie'), /; secure/i)
    } finally {
      server.stop()
    }
  })
})

describe('public demo', () => {
  let demo
  before(async () => { demo = await phpServer({ ...env, DEMO_MODE: '1' }, 8054) })
  after(() => demo?.stop())

  test('only lending, returning and reading are open to visitors', async () => {
    const person = await signedIn('admin001', PASSWORD, demo.url)
    const open = [
      'POST session', 'DELETE session', 'POST loans', 'POST loans/{id}/return', 'POST loans/{id}/renew', 'POST my-loans/{id}/renew',
      'POST reservations', 'DELETE reservations/{id}', 'DELETE my-reservations/{id}', 'POST notifications/read-all', 'POST notifications/{id}/read',
    ]
    // signing in and out would end this session; they are covered above
    for (const [method, pattern] of routes.filter(([method, pattern]) => method !== 'GET' && pattern !== 'session')) {
      const path = `/api/${pattern.replace('{id}', '999999')}`
      const response = method === 'DELETE' ? await person.delete(path) : await person.post(path, {})
      const refused = response.text.includes('Bản demo')
      assert.equal(refused, !open.includes(`${method} ${pattern}`), `${method} ${pattern}: ${response.status}`)
    }
  })

  test('notes typed by a visitor are not kept for the next one', async () => {
    const person = await signedIn('admin001', PASSWORD, demo.url)
    const borrower = reader()
    const copy = value(`SELECT c.id FROM book_copies c WHERE c.service = 'in_service'
      AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.book_id = c.book_id AND l.returned_on IS NULL)
      AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.book_id = c.book_id AND r.state IN ('waiting', 'ready')) ORDER BY c.id LIMIT 1`)
    const lent = await person.post('/api/loans', { member_id: borrower.id, copy_ids: [copy], due_on: value('SELECT DATE_ADD(CURDATE(), INTERVAL 7 DAY)'), note: 'Gọi tôi theo số 0900 000 000' })
    assert.equal(lent.status, 201, lent.text)
    const loan = value('SELECT id FROM loans WHERE member_id = ?', [borrower.id])
    const stored = () => value('SELECT note FROM loans WHERE id = ?', [loan])
    assert.doesNotMatch(stored(), /0900/)
    const returned = await person.post(`/api/loans/${loan}/return`, { condition: 'damaged', note: 'Số 0911 111 111' })
    assert.equal(returned.status, 200, returned.text)
    assert.doesNotMatch(stored(), /0911/)
  })

  test('the session says it is a demo and failed sign-ins are not quoted', async () => {
    const visitor = client(demo.url)
    assert.equal((await visitor.get('/api/session')).data.demo.librarian, 'admin001')
    assert.equal((await client(base).get('/api/session')).data.demo, undefined)
    await visitor.login('khach.la@example.com', 'sai-mat-khau1')
    assert.equal(value("SELECT COUNT(*) FROM audit_log WHERE details LIKE '%khach.la%'"), 0)
  })

  test('the reset tool refuses to run outside demo mode', () => {
    assert.throws(() => execFileSync(PHP, [join(root, 'docker/reset.php'), '--now'], { env: { ...env, DEMO_MODE: '0' }, stdio: 'pipe' }),
      error => /only runs with DEMO_MODE=1/.test(error.stderr.toString()))
  })
})

describe('limits and input', () => {
  test('parallel password guesses cannot pass the limit', async () => {
    const person = reader()
    const guessers = await Promise.all(Array.from({ length: 30 }, async (_, i) => {
      const guesser = client(servers[i % 3].url)
      await guesser.get('/api/session')
      return guesser
    }))
    const answers = await Promise.all(guessers.map(guesser => guesser.login(person.email, 'sai-mat-khau-1')))
    const tried = answers.filter(answer => answer.status === 401).length
    assert.ok(tried >= 10 && tried <= 12, `${tried} guesses were checked`)
    assert.equal(answers.filter(answer => answer.status === 429).length, 30 - tried)
    assert.equal((await client(base).login(person.email)).status, 429, 'the right password waits too')
  })

  test('successful sign-ins do not use up the limit', async () => {
    const person = reader()
    for (let i = 0; i < 13; i++) await signedIn(person.email)
  })

  test('the current password cannot be guessed through a signed-in session', async () => {
    const session = await signedIn(reader().email)
    const attempt = current => session.post('/api/profile/password',
      { current_password: current, password: NEW_PASSWORD, password_confirm: NEW_PASSWORD })
    for (let i = 0; i < 10; i++) assert.equal((await attempt('sai-mat-khau-1')).status, 422)
    assert.equal((await attempt('sai-mat-khau-1')).status, 429)
    assert.equal((await attempt(PASSWORD)).status, 429)
  })

  test('the registration check cannot list accounts without limit', async () => {
    const visitor = client(base)
    const check = () => visitor.post('/api/register?check=1', form({ email: 'ai.do@example.com' }))
    for (let i = 0; i < 60; i++) assert.equal((await check()).status, 422)
    assert.equal((await check()).status, 429)
  })

  test('passwords that are not text are refused', async () => {
    const response = await client(base).post('/api/session', { login: 'admin001', password: [PASSWORD] })
    assert.equal(response.status, 422, response.text)
    assert.doesNotMatch(servers[0].log(), /Array to string/)
  })

  test('a file that only starts like an image is refused', async () => {
    const png = width => {
      const bytes = Buffer.alloc(33)
      bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
      bytes.write('IHDR', 12)
      bytes.writeUInt32BE(width, 16)
      bytes.writeUInt32BE(width, 20)
      bytes.set([8, 6], 24)
      return bytes
    }
    const before = value('SELECT COUNT(*) FROM books')
    for (const content of [Buffer.concat([png(0), Buffer.from('<?php echo 1;')]), png(20000)]) {
      const response = await admin.post('/api/books',
        form({ category_id: '1', name: 'Ảnh giả', author: 'Thử', quantity: '1' }, { cover: [content, 'bia.png', 'image/png'] }))
      assert.equal(response.status, 422, response.text)
      assert.ok(response.errors.cover)
    }
    assert.equal(value('SELECT COUNT(*) FROM books'), before)
  })
})
