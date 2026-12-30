// Signing in and the reader's own profile. Mirrors AccountController.php and Session.php, without
// the parts that only make sense with a server: passwords, mail, CSRF and rate limits.
import { DEMO, NO_PASSWORDS } from '../config.js'
import { check, HttpError } from '../errors.js'
import { inspect } from '../uploads.js'
import { audit, now } from '../domain/library.js'
import { loose, required, stamp } from '../text.js'
import { card } from './loans.js'

/** The signed-in account, or null. An account that was locked or removed is signed out. */
export function currentUser(db) {
  const session = db.meta.session
  if (!session) return null
  const staff = session.role === 'admin'
  const row = db.get(staff ? 'staff' : 'members', session.id)
  if (!row || (!staff && row.state !== 'active')) {
    db.setMeta('session', null)
    return null
  }
  const shown = staff ? { id: row.id, username: row.username } : { id: row.id, name: row.full_name, avatar: row.photo }
  return { ...shown, role: session.role, logged_in_at: session.since }
}

export const actorOf = user => (!user ? null : user.role === 'admin' ? ['staff', user.id, user.username] : ['member', user.id, user.name])

const snapshot = ctx => ({ user: currentUser(ctx.db), csrf: 'demo', demo: { browser: true, ...DEMO } })

export const current = ctx => [200, snapshot(ctx)]

/** No "@" means a staff username. */
export function signIn(ctx) {
  const { db, request } = ctx
  const login = request.text('login')
  const password = request.secret('password')
  check({
    login: login === '' ? 'Chưa nhập email hoặc mã đăng nhập.' : null,
    password: password === '' ? 'Chưa nhập mật khẩu.' : null,
  })
  const staff = !login.includes('@')
  const row = db.find(staff ? 'staff' : 'members', r => loose(staff ? r.username : r.email) === loose(login))
  if (!row || password !== DEMO.password) {
    audit(ctx, 'session.sign_in', null, null, {}, 'denied')
    // returned, not thrown, so the log entry is kept
    return [401, null, 'Thông tin đăng nhập không đúng.']
  }
  if (!staff) {
    if (row.state === 'pending') throw new HttpError(403, 'Tài khoản chưa được kích hoạt. Hãy mở thư kích hoạt.')
    if (row.state === 'locked') throw new HttpError(403, 'Tài khoản đã bị khóa. Hãy liên hệ thủ thư.')
    db.update('members', row.id, { last_login_at: now(ctx) })
  }
  db.setMeta('session', { role: staff ? 'admin' : 'user', id: row.id, since: stamp(ctx.now).slice(0, 16) })
  ctx.actor = actorOf(currentUser(db))
  audit(ctx, 'session.sign_in')
  return [200, snapshot(ctx), 'Đã đăng nhập.']
}

export function signOut(ctx) {
  ctx.db.setMeta('session', null)
  return [200, snapshot(ctx), 'Đã đăng xuất.']
}

export function unavailable() {
  throw new HttpError(403, NO_PASSWORDS)
}

const profileOf = (db, id) => {
  const m = db.get('members', id)
  return { email: m.email, member_code: m.member_code, type: m.member_type, name: m.full_name, avatar: m.photo, card: card(id) }
}

export const profile = ({ db, user }) => [200, profileOf(db, user.id)]

export function saveProfile({ db, request, user }) {
  const name = request.text('name')
  const [photoError, photo] = inspect(request.files.avatar, ['jpg', 'png', 'gif'])
  check({ name: required(name, 250, 'họ tên'), avatar: photoError })
  db.update('members', user.id, photo ? { full_name: name, photo } : { full_name: name })
  return [200, profileOf(db, user.id), 'Đã lưu hồ sơ.']
}
