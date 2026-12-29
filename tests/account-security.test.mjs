// Account types, password reset links and the sessions they end.
// PHP_BIN=/path/to/php node --test tests/account-security.test.mjs
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { PASSWORD, PHP, client, environment, form, install, mailServer, phpServer, root, sql } from './support.mjs'

const NEW_PASSWORD = 'Matkhau-moi-9'
let mail, env, servers, base, admin
const db = (statement, values) => sql(env, statement, values)
const row = (statement, values) => db(statement, values)[0]

async function signedIn(login, password = PASSWORD, at = base) {
  const person = client(at)
  const response = await person.login(login, password)
  assert.equal(response.status, 200, `sign in ${login}: ${response.text}`)
  return person
}
let serial = 0
function reader() {
  serial++
  const email = `tai.khoan${serial}@example.com`
  db(`INSERT INTO members (member_type, member_code, full_name, email, password_hash, state)
    SELECT 'student', ?, 'Người Thử', ?, password_hash, 'active' FROM members WHERE id = 1`, [`TK${serial}`, email])
  return { id: row('SELECT id FROM members WHERE email = ?', [email]).id, email, code: `TK${serial}` }
}
const profile = (person, extra = {}) =>
  ({ name: 'Người Thử', type: 'student', member_code: person.code, email: person.email, description: 'Ghi chú', ...extra })

/** Asks for a new password, lets the librarian send the link, returns the token in the mail. */
async function mailedToken(person) {
  assert.equal((await client(base).post('/api/password-requests', { email: person.email })).status, 200)
  const sent = await admin.post(`/api/members/${person.id}/reset-password`, {})
  assert.equal(sent.status, 200, sent.text)
  const message = mail.messages.at(-1)
  assert.equal(message.to, person.email)
  return message.body.match(/\/#\/dat-lai-mat-khau\?token=([a-f0-9]{64})/)[1]
}
const reset = (token, password = NEW_PASSWORD, at = base) =>
  client(at).post('/api/password-resets', { token, password, password_confirm: password })
const stillOld = async person => (await client(base).login(person.email, PASSWORD)).status === 200

/** Runs tests/send-link.php, which holds the member's lock until a request is waiting for it. */
function sendingLink(id) {
  const child = spawn(PHP, [join(root, 'tests/send-link.php'), String(id)], { env })
  let output = ''
  const closed = new Promise(done => child.on('close', done))
  const locked = new Promise(done => {
    child.stdout.on('data', chunk => {
      output += chunk
      if (output.includes('locked')) done()
    })
    closed.then(done)
  })
  return { locked, result: closed.then(() => output.trim().split('\n').at(-1)) }
}

before(async () => {
  mail = await mailServer()
  env = environment({
    MAIL_TRANSPORT: 'smtp', MAIL_HOST: '127.0.0.1', MAIL_PORT: String(mail.port), MAIL_ENCRYPTION: 'none',
    APP_URL: 'http://localhost:5173',
  })
  install(env)
  servers = await Promise.all([8061, 8062].map(port => phpServer(env, port)))
  base = servers[0].url
  admin = await signedIn('admin001')
})
after(() => {
  servers?.forEach(server => server.stop())
  mail?.close()
})
// every test talks to the server from one address
const forgetAttempts = () => db('DELETE FROM throttle')

describe('account types', () => {
  test('registering never makes a teacher, whatever is sent', async () => {
    const email = 'tu.dang.ky@example.com'
    const sent = await client(base).post('/api/register', form({
      email, name: 'Tự Đăng Ký', password: NEW_PASSWORD, password_confirm: NEW_PASSWORD, type: 'teacher', member_type: 'teacher',
    }))
    assert.equal(sent.status, 201, sent.text)
    assert.equal(row('SELECT member_type FROM members WHERE email = ?', [email]).member_type, 'student')
  })

  test('only a librarian changes the type', async () => {
    const person = reader()
    const type = () => row('SELECT member_type FROM members WHERE id = ?', [person.id]).member_type
    const self = await signedIn(person.email)
    const asTeacher = form(profile(person, { type: 'teacher' }))
    assert.equal((await self.post(`/api/members/${person.id}`, asTeacher)).status, 403)
    assert.equal((await client(base).post(`/api/members/${person.id}`, form(profile(person, { type: 'teacher' })))).status, 401)
    assert.equal((await self.post('/api/profile', form({ name: 'Người Thử', type: 'teacher', member_type: 'teacher' }))).status, 200)
    assert.equal(type(), 'student')
    assert.equal((await admin.post(`/api/members/${person.id}`, form(profile(person, { type: 'teacher' })))).status, 200)
    assert.equal(type(), 'teacher')
  })
})

describe('registration', () => {
  test('asking which emails are taken is limited, with or without check=1', async () => {
    forgetAttempts()
    const guest = client(base)
    const fields = { email: 'minh.anh@example.com', name: 'Người Thử', password: NEW_PASSWORD, password_confirm: 'khac' }
    const statuses = []
    for (let i = 0; i < 61; i++) statuses.push((await guest.post('/api/register', form(fields))).status)
    assert.deepEqual([statuses[59], statuses[60]], [422, 429])
    forgetAttempts()
  })

  test('the form counts two checks per account and still allows 20 accounts an hour', async () => {
    forgetAttempts()
    const guest = client(base)
    const submit = async number => {
      const fields = { email: `lop.hoc${number}@example.com`, name: 'Người Thử', password: NEW_PASSWORD, password_confirm: NEW_PASSWORD }
      const checked = await guest.post('/api/register?check=1', form(fields))
      const created = await guest.post('/api/register', form(fields))
      return [checked.status, created.status]
    }
    const counted = name => row('SELECT COUNT(*) AS n FROM throttle WHERE bucket = ?',
      [createHash('sha256').update(`${name}|127.0.0.1`).digest('hex')]).n
    assert.deepEqual(await submit(1), [200, 201])
    assert.deepEqual([counted('register-check'), counted('register')], [2, 1])
    assert.equal(row('SELECT COUNT(*) AS n FROM throttle').n, 3, 'nothing else is counted')
    for (let number = 2; number <= 20; number++) assert.deepEqual(await submit(number), [200, 201], `account ${number}`)
    assert.deepEqual(await submit(21), [200, 429])
    assert.deepEqual([counted('register-check'), counted('register')], [42, 20], 'a refused attempt is not counted')
    forgetAttempts()
  })
})

describe('password reset links', () => {
  test('only a librarian can send one, and only after it was asked for', async () => {
    forgetAttempts()
    const [person, other] = [reader(), reader()]
    const path = `/api/members/${person.id}/reset-password`
    assert.equal((await admin.post(path, {})).status, 409, 'nobody asked yet')
    await client(base).post('/api/password-requests', { email: person.email })
    assert.equal((await client(base).post(path, {})).status, 401)
    assert.equal((await (await signedIn(other.email)).post(path, {})).status, 403)
    assert.equal(row('SELECT COUNT(*) AS n FROM password_resets WHERE member_id = ?', [person.id]).n, 0)
  })

  test('the mail carries a link and no password, and the database only a hash', async () => {
    forgetAttempts()
    const person = reader()
    const token = await mailedToken(person)
    assert.doesNotMatch(mail.messages.at(-1).body, /Mật khẩu mới:/)
    const stored = row(`SELECT token_digest, TIMESTAMPDIFF(MINUTE, NOW(), expires_at) AS minutes
      FROM password_resets WHERE member_id = ?`, [person.id])
    assert.equal(stored.token_digest, createHash('sha256').update(token).digest('hex'))
    assert.ok(stored.minutes >= 58 && stored.minutes <= 60, `${stored.minutes} minutes`)
    assert.ok(await stillOld(person), 'sending the link changes nothing yet')
  })

  test('a link sets the password once and ends the older sessions', async () => {
    forgetAttempts()
    const person = reader()
    const sessions = [await signedIn(person.email), await signedIn(person.email, PASSWORD, servers[1].url)]
    const token = await mailedToken(person)
    const weak = await reset(token, 'ngan')
    assert.ok(weak.errors.password, 'a weak password is refused and the link stays usable')
    const done = await reset(token)
    assert.equal(done.status, 200, done.text)
    for (const session of sessions) assert.equal((await session.get('/api/profile')).status, 401)
    assert.equal((await client(base).login(person.email, PASSWORD)).status, 401)
    await signedIn(person.email, NEW_PASSWORD)
    const again = await reset(token, 'Lan-thu-hai-7')
    assert.equal(again.status, 422)
    assert.match(again.message, /đã được sử dụng/)
    await signedIn(person.email, NEW_PASSWORD)
  })

  test('two requests with one link cannot both win', async () => {
    forgetAttempts()
    const person = reader()
    const token = await mailedToken(person)
    const answers = await Promise.all([reset(token, 'Nguoi-thu-nhat-1'), reset(token, 'Nguoi-thu-hai-2', servers[1].url)])
    assert.deepEqual(answers.map(answer => answer.status).sort(), [200, 422])
  })

  test('sending a new link while the old one is being used does not deadlock', { timeout: 30000 }, async () => {
    forgetAttempts()
    const person = reader()
    const token = await mailedToken(person)
    const sender = sendingLink(person.id)
    await sender.locked
    // queues behind the sender, which only goes on once it sees this request waiting
    const answer = await reset(token)
    assert.equal(await sender.result, 'sent')
    assert.equal(answer.status, 422, answer.text)
    assert.ok(await stillOld(person))
  })

  test('expired, wrong and replaced links are refused', async () => {
    forgetAttempts()
    const person = reader()
    const first = await mailedToken(person)
    for (const wrong of [randomBytes(32).toString('hex'), '', 'abc', first.toUpperCase(), ['x'], null]) {
      assert.equal((await reset(wrong)).status, 422, String(wrong))
    }
    const second = await mailedToken(person)
    assert.equal((await reset(first)).status, 422, 'a newer link replaces the old one')
    db('UPDATE password_resets SET expires_at = NOW() - INTERVAL 1 SECOND WHERE member_id = ?', [person.id])
    const late = await reset(second)
    assert.equal(late.status, 422)
    assert.match(late.message, /hết hạn/)
    assert.ok(await stillOld(person))
  })

  test('a link dies when the account is locked or its password or email changes', async () => {
    forgetAttempts()
    const locked = reader()
    const first = await mailedToken(locked)
    assert.equal((await admin.post(`/api/members/${locked.id}/lock`, {})).status, 200)
    assert.equal((await reset(first)).status, 422)
    assert.equal((await admin.post(`/api/members/${locked.id}/unlock`, {})).status, 200)
    assert.equal((await reset(first)).status, 422, 'unlocking does not revive it')

    const changed = reader()
    const second = await mailedToken(changed)
    const self = await signedIn(changed.email)
    const mine = await self.post('/api/profile/password', { current_password: PASSWORD, password: 'Tu-doi-mat-khau-3', password_confirm: 'Tu-doi-mat-khau-3' })
    assert.equal(mine.status, 200, mine.text)
    assert.equal((await reset(second)).status, 422)

    const moved = reader()
    const third = await mailedToken(moved)
    assert.equal((await admin.post(`/api/members/${moved.id}`, form(profile(moved, { email: 'dia.chi.moi@example.com' })))).status, 200)
    assert.equal((await reset(third)).status, 422)
  })

  test('a password set by the librarian closes the request', async () => {
    forgetAttempts()
    const person = reader()
    await client(base).post('/api/password-requests', { email: person.email })
    assert.equal((await admin.post(`/api/members/${person.id}`, form(profile(person, { password: NEW_PASSWORD })))).status, 200)
    assert.equal(row('SELECT password_requested_at FROM members WHERE id = ?', [person.id]).password_requested_at, null)
  })

  test('a mail that cannot be written is not reported as sent', async () => {
    forgetAttempts()
    const person = reader()
    await client(base).post('/api/password-requests', { email: person.email })
    // a file where the mail folder should be
    const broken = await phpServer({ ...env, MAIL_TRANSPORT: 'file', MAIL_DIR: join(root, 'README.md') }, 8063)
    try {
      const librarian = await signedIn('admin001', PASSWORD, broken.url)
      assert.equal((await librarian.post(`/api/members/${person.id}/reset-password`, {})).status, 502)
      assert.ok(row('SELECT password_requested_at FROM members WHERE id = ?', [person.id]).password_requested_at)
    } finally {
      broken.stop()
    }
  })

  test('needs the CSRF token and cannot be tried without limit', async () => {
    forgetAttempts()
    const guest = client(base)
    assert.equal((await guest.post('/api/password-resets', {}, { csrf: '' })).status, 403)
    const statuses = []
    for (let i = 0; i < 31; i++) statuses.push((await reset(randomBytes(32).toString('hex'))).status)
    assert.deepEqual([statuses[29], statuses[30]], [422, 429])
    forgetAttempts()
  })
})

describe('passwords and sessions', () => {
  test('changing the password keeps this session and ends the others', async () => {
    forgetAttempts()
    const person = reader()
    const here = await signedIn(person.email)
    const elsewhere = await signedIn(person.email, PASSWORD, servers[1].url)
    const changed = await here.post('/api/profile/password', { current_password: PASSWORD, password: NEW_PASSWORD, password_confirm: NEW_PASSWORD })
    assert.equal(changed.status, 200, changed.text)
    assert.equal((await here.get('/api/profile')).status, 200)
    assert.equal((await elsewhere.get('/api/profile')).status, 401)
  })

  test('wrong passwords are limited per account', async () => {
    forgetAttempts()
    const person = reader()
    const statuses = []
    for (let i = 0; i < 11; i++) statuses.push((await client(base).login(person.email, 'sai-mat-khau1')).status)
    assert.deepEqual([statuses[9], statuses[10]], [401, 429])
    const accented = await client(base).login(person.email.replace('tai', 'tài'), 'sai-mat-khau1')
    assert.equal(accented.status, 429, 'an accented spelling is the same account')
    forgetAttempts()
  })
})
