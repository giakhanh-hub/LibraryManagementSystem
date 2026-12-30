// Reader and teacher accounts. Mirrors MemberController.php. Passwords are validated like on the
// server and then thrown away: every demo account signs in with the demo password.
import { check, HttpError } from '../errors.js'
import { page } from '../input.js'
import { inspect } from '../uploads.js'
import { audit, cancelAll, now } from '../domain/library.js'
import { by, containsLoose, email, loose, password, required } from '../text.js'
import { card } from './loans.js'

const present = m => ({
  id: m.id, type: m.member_type, member_code: m.member_code, name: m.full_name, email: m.email, status: m.state,
  avatar: m.photo, description: m.about, reset_requested: m.password_requested_at !== null, card: card(m.id),
})

function find(db, id) {
  const member = db.get('members', id)
  if (!member) throw new HttpError(404, 'Không tìm thấy tài khoản.')
  return present(member)
}

export function members({ db, request }) {
  const type = request.query('type')
  const state = request.query('status')
  const keyword = request.query('q')
  const reset = request.param('reset') === '1'
  const rows = db.where('members', m =>
    (!['teacher', 'student'].includes(type) || m.member_type === type)
    && (!['pending', 'active', 'locked'].includes(state) || m.state === state)
    && (keyword === '' || containsLoose([m.full_name, m.email, m.member_code, m.about], keyword))
    && (!reset || m.password_requested_at !== null))
  return [200, page(request, rows.sort(by([m => m.id, -1])), present)]
}

export const showMember = ({ db }, id) => [200, find(db, id)]
export const createMember = ctx => save(ctx, null)
export function updateMember(ctx, id) {
  find(ctx.db, id)
  return save(ctx, id)
}

function save(ctx, id) {
  const { db, request } = ctx
  const name = request.text('name')
  const type = request.text('type')
  const code = request.text('member_code')
  const address = request.text('email')
  const secret = request.secret('password')
  const about = request.text('description')
  const [photoError, photo] = inspect(request.files.avatar, ['jpg', 'png', 'gif'], id === null)
  const taken = (column, value) => db.find('members', m => m[column] !== null && loose(m[column]) === loose(value) && m.id !== id)
  check({
    name: required(name, 250, 'họ tên'),
    type: ['teacher', 'student'].includes(type) ? null : 'Hãy chọn một loại.',
    member_code: !/^[A-Za-z0-9]{1,10}$/.test(code) ? 'Mã gồm chữ không dấu hoặc số, tối đa 10 ký tự.'
      : taken('member_code', code) ? 'Mã này đã được cấp.' : null,
    email: email(address) ?? (taken('email', address) ? 'Email này đã có tài khoản.' : null),
    password: secret === '' && id !== null ? null : password(secret),
    description: required(about, 1000, 'mô tả'),
    avatar: photoError,
  })
  const row = { full_name: name, member_type: type, member_code: code, email: address, about }
  if (request.checkOnly()) return [200, row]
  if (secret !== '') row.password_requested_at = null
  if (photo) row.photo = photo

  let saved = id
  if (id === null) {
    saved = db.insert('members', {
      photo: null, password_requested_at: null, last_login_at: null, created_at: now(ctx), state: 'active', ...row,
    })
  } else {
    db.update('members', id, row)
  }
  audit(ctx, id === null ? 'member.create' : 'member.update', 'member', saved, { type, member_code: code })
  return [id === null ? 201 : 200, find(db, saved), id === null ? 'Đã tạo tài khoản.' : 'Đã lưu tài khoản.']
}

function move(ctx, id, from, to, refusal) {
  find(ctx.db, id)
  if (ctx.db.get('members', id).state !== from) throw new HttpError(409, refusal)
  ctx.db.update('members', id, { state: to })
  if (to === 'locked') cancelAll(ctx, id)
  audit(ctx, to === 'locked' ? 'member.lock' : 'member.unlock', 'member', id)
  return find(ctx.db, id)
}

export const lockMember = (ctx, id) => [200, move(ctx, id, 'active', 'locked', 'Chỉ khóa được tài khoản đang hoạt động.'), 'Đã khóa tài khoản.']
export const unlockMember = (ctx, id) => [200, move(ctx, id, 'locked', 'active', 'Tài khoản này không bị khóa.'), 'Đã mở khóa tài khoản.']

/** The server mails a link here; the demo only marks the request as handled. */
export function resetPassword(ctx, id) {
  const member = ctx.db.get('members', id)
  if (!member) throw new HttpError(404, 'Không tìm thấy tài khoản.')
  if (member.password_requested_at === null) throw new HttpError(409, 'Tài khoản này không chờ cấp lại mật khẩu.')
  if (member.state !== 'active') throw new HttpError(409, 'Chỉ gửi được cho tài khoản đang hoạt động.')
  ctx.db.update('members', id, { password_requested_at: null })
  audit(ctx, 'member.reset_password', 'member', id)
  return [200, find(ctx.db, id), 'Đã đánh dấu là đã xử lý. Bản demo không gửi thư.']
}

export function deleteMember(ctx, id) {
  const { db } = ctx
  find(db, id)
  if (db.find('loans', l => l.member_id === id && l.returned_on === null)) throw new HttpError(409, 'Tài khoản còn giữ sách. Hãy khóa thay vì xóa.')
  if (db.find('loans', l => l.member_id === id)) throw new HttpError(409, 'Tài khoản đã từng mượn sách nên chỉ có thể khóa.')
  cancelAll(ctx, id)
  for (const row of db.where('reservations', r => r.member_id === id)) db.delete('reservations', row.id)
  for (const row of db.where('notifications', n => n.member_id === id)) db.delete('notifications', row.id)
  db.delete('members', id)
  audit(ctx, 'member.delete', 'member', id)
  return [200, null, 'Đã xóa tài khoản.']
}
