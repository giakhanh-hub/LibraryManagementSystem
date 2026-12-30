// The desk, the ledger, reservations and notifications. Mirrors LoanController.php and ReservationController.php.
import { check, HttpError } from '../errors.js'
import { page } from '../input.js'
import { cancel, copyByCode, holdRow, reserve, today } from '../domain/library.js'
import { counters, findLoan, LABELS, lend, loanRow, memberStanding, receive, RETURNS, renew } from '../domain/loans.js'
import { by, contains, daysBetween, max, positive, required, validDate } from '../text.js'

export const card = id => `M${String(id).padStart(7, '0')}`

export function borrower(ctx, member) {
  const { db } = ctx
  const policy = db.get('policies', member.member_type)
  const count = counters(ctx, member.id)
  return {
    id: member.id, card: card(member.id), member_code: member.member_code, name: member.full_name, state: member.state,
    type: member.member_type, type_label: LABELS[member.member_type], open_count: count.open, overdue_count: count.overdue,
    max_books: policy?.max_open ?? null, loan_days: policy?.loan_days ?? null,
    holds: db.where('reservations', r => r.member_id === member.id && r.state === 'ready' && r.copy_id !== null)
      .sort(by(r => r.expires_at))
      .map(r => ({ book_id: r.book_id, book_name: db.get('books', r.book_id).title, barcode: db.get('copies', r.copy_id).barcode, expires_at: r.expires_at })),
  }
}

export function findMembers(ctx) {
  const keyword = ctx.request.query('q')
  const rows = ctx.db.where('members', m => m.state === 'active' && contains([m.full_name, m.email, m.member_code], keyword))
    .sort(by(m => m.full_name, m => m.id))
  return [200, { ...page(ctx.request, rows, m => borrower(ctx, m), 20), lent_on: today(ctx) }]
}

export function deskMember(ctx, id) {
  const member = memberStanding(ctx, id)
  if (!member) throw new HttpError(404, 'Không tìm thấy người mượn.')
  if (member.state !== 'active') throw new HttpError(422, 'Tài khoản này đang không hoạt động.')
  return [200, { lent_on: today(ctx), member: borrower(ctx, member) }]
}

export function createLoan(ctx) {
  const { request } = ctx
  const dryRun = request.checkOnly()
  const memberId = positive(request.raw('member_id'))
  const copyIds = request.raw('copy_ids')
  const valid = Array.isArray(copyIds) && copyIds.length > 0 && copyIds.length <= 20 && copyIds.every(id => positive(id) !== null)
  const dueOn = request.raw('due_on') ?? ''
  const note = request.raw('note') ?? ''
  const key = request.raw('request_id')
  check({
    member_id: memberId === null ? 'Chưa chọn người mượn.' : null,
    copy_ids: !valid ? 'Chưa chọn bản sách nào.' : new Set(copyIds.map(Number)).size !== copyIds.length ? 'Một bản được chọn hai lần.' : null,
    due_on: typeof dueOn === 'string' ? null : 'Hạn trả không phải ngày hợp lệ.',
    note: typeof note === 'string' ? max(note.trim(), 500) : 'Ghi chú phải là chữ.',
    request_id: key === null || (typeof key === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(key)) ? null : 'Mã yêu cầu không hợp lệ.',
  }, 'Chưa thể lập phiếu mượn.')
  const loan = lend(ctx, memberId, copyIds.map(Number), dueOn, note.trim() || null, ctx.user.id, dryRun, key)
  return dryRun ? [200, loan] : [201, loan, 'Đã lập phiếu mượn.']
}

/** For the return desk: which open loan belongs to the scanned copy. */
export function lookupReturn(ctx) {
  const { db, request } = ctx
  const code = request.query('code', 40)
  const copy = copyByCode(db, code)
  if (!copy) throw new HttpError(404, `Không có bản sách nào mang mã “${code}”.`)
  const loan = copy.loan_id === null ? null : findLoan(ctx, copy.loan_id)
  // old loans without a copy on record: the librarian picks which one this is
  const candidates = loan || copy.state !== 'available' ? []
    : db.where('loans', l => l.book_id === copy.book_id && l.copy_id === null && l.returned_on === null).sort(by(l => l.due_on, l => l.id))
  if (!loan && !candidates.length) throw new HttpError(409, `Bản ${copy.copy_code} không có phiếu mượn nào đang mở.`)
  return [200, { copy, loan, candidates: candidates.map(l => loanRow(ctx, l)) }]
}

/** The from/to filters of a list, validated. */
export function range(request, defaultFrom = null, defaultTo = null) {
  const from = request.query('from') || defaultFrom
  const to = request.query('to') || defaultTo
  check({
    from: from !== null && !validDate(from) ? 'Ngày bắt đầu không hợp lệ.' : null,
    to: to !== null && !validDate(to) ? 'Ngày kết thúc không hợp lệ.' : null,
  }, 'Khoảng ngày chưa đúng.')
  if (from !== null && to !== null && from > to) {
    const message = 'Ngày bắt đầu không được sau ngày kết thúc.'
    throw new HttpError(422, message, { from: message })
  }
  return [from, to]
}

const GROUPS = { '1-3': [1, 3], '4-7': [4, 7], '8-14': [8, 14], '15+': [15, 100000] }

export function filterLoans(ctx) {
  const { db, request } = ctx
  const day = today(ctx)
  const bookWords = request.query('book')
  const reader = request.query('reader')
  const states = {
    borrowing: l => l.returned_on === null && l.due_on >= day,
    overdue: l => l.returned_on === null && l.due_on < day,
    returned: l => l.returned_on !== null && l.lent_on <= day,
  }
  const chosen = request.choices('status').map(name => states[name]).filter(Boolean)
  const group = GROUPS[request.query('overdue_group')]
  const [from, to] = range(request)
  return db.where('loans', loan => {
    if (bookWords !== '') {
      const book = db.get('books', loan.book_id)
      const copy = loan.copy_id === null ? null : db.get('copies', loan.copy_id)
      if (!contains([book.title, book.isbn, copy?.copy_code, copy?.barcode], bookWords)) return false
    }
    if (reader !== '') {
      const member = db.get('members', loan.member_id)
      if (!contains([member.member_code, member.full_name, member.email], reader)) return false
    }
    if (chosen.length && !chosen.some(test => test(loan))) return false
    if (group) {
      const late = daysBetween(loan.due_on, day)
      if (loan.returned_on !== null || late < group[0] || late > group[1]) return false
    }
    return (from === null || loan.lent_on >= from) && (to === null || loan.lent_on <= to)
  })
}

export const ledger = ctx => [200, page(ctx.request, filterLoans(ctx).sort(by(l => l.due_on, l => l.id)), l => loanRow(ctx, l))]

export function receiveLoan(ctx, id) {
  const { request } = ctx
  const result = request.raw('condition') ?? 'good'
  const note = request.text('note')
  const copy = request.raw('copy_id')
  check({
    condition: RETURNS.includes(result) ? null : 'Tình trạng khi trả không hợp lệ.',
    note: result === 'damaged' || result === 'lost' ? required(note, 500, 'ghi chú về sự cố') : max(note, 500),
    copy_id: copy === null || positive(copy) !== null ? null : 'Bản sách không hợp lệ.',
  }, 'Chưa thể ghi nhận trả sách.')
  return [200, receive(ctx, id, ctx.user.id, result, note || null, copy === null ? null : Number(copy)), 'Đã ghi nhận trả sách.']
}

export const renewLoan = (ctx, id) => [200, renew(ctx, id), 'Đã gia hạn.']
export const renewMine = (ctx, id) => [200, renew(ctx, id, ctx.user.id), 'Đã gia hạn.']

export function myLoans(ctx) {
  const { db } = ctx
  const id = ctx.user.id
  const profile = memberStanding(ctx, id)
  const policy = db.get('policies', profile.member_type)
  const open = db.where('loans', l => l.member_id === id && l.returned_on === null).sort(by(l => l.due_on, l => l.id))
  const closed = db.where('loans', l => l.member_id === id && l.returned_on !== null).sort(by([l => l.returned_on, -1], [l => l.id, -1]))
  return [200, {
    summary: {
      type_label: LABELS[profile.member_type], open_count: profile.open, max_books: policy?.max_open ?? null,
      overdue_count: profile.overdue, nearest_due: profile.nearest_due, card: card(id),
    },
    open: open.map(l => loanRow(ctx, l)),
    history: page(ctx.request, closed, l => loanRow(ctx, l), 10),
  }]
}

/* Reservations */

export function myReservations({ db, user }) {
  const rows = db.where('reservations', r => r.member_id === user.id).sort(by([r => r.id, -1])).slice(0, 50)
  return [200, { items: rows.map(r => holdRow(db, r)) }]
}

export function createReservation(ctx) {
  const bookId = positive(ctx.request.raw('book_id'))
  check({ book_id: bookId === null ? 'Chưa chọn sách.' : null })
  return [201, reserve(ctx, ctx.user.id, bookId), 'Đã đặt trước.']
}

export function cancelMine(ctx, id) {
  cancel(ctx, id, ctx.user.id)
  return [200, null, 'Đã hủy đặt trước.']
}

export function reservations({ db, request }) {
  const state = request.query('state') || 'active'
  const keyword = request.query('q')
  const rows = db.where('reservations', row => {
    if (state === 'active' && row.state !== 'waiting' && row.state !== 'ready') return false
    if (['waiting', 'ready', 'collected', 'cancelled', 'expired'].includes(state) && row.state !== state) return false
    if (keyword === '') return true
    const member = db.get('members', row.member_id)
    return contains([db.get('books', row.book_id).title, member.full_name, member.member_code], keyword)
  })
  // ready holds first, then each title's queue in order
  rows.sort(by([r => (r.state === 'ready' ? 1 : 0), -1], r => db.get('books', r.book_id).title, r => r.created_at, r => r.id))
  return [200, page(request, rows, r => holdRow(db, r))]
}

export function cancelReservation(ctx, id) {
  cancel(ctx, id)
  return [200, null, 'Đã hủy yêu cầu.']
}

const unread = (db, memberId) => db.where('notifications', n => n.member_id === memberId && n.read_at === null).length

export function notifications({ db, request, user }) {
  const rows = db.where('notifications', n => n.member_id === user.id).sort(by([n => n.id, -1]))
  const shape = n => ({ id: n.id, kind: n.kind, message: n.message, created_at: n.created_at, read_at: n.read_at })
  return [200, { ...page(request, rows, shape, 20), unread: unread(db, user.id) }]
}

export const unreadCount = ({ db, user }) => [200, { unread: unread(db, user.id) }]

export function readNotification(ctx, id) {
  const { db, user } = ctx
  const row = db.get('notifications', id)
  if (!row || row.member_id !== user.id) throw new HttpError(404, 'Không tìm thấy thông báo.')
  if (row.read_at === null) db.update('notifications', id, { read_at: ctx.stamp })
  return [200, { unread: unread(db, user.id) }]
}

export function readAll(ctx) {
  const { db, user } = ctx
  for (const row of db.where('notifications', n => n.member_id === user.id && n.read_at === null)) {
    db.update('notifications', row.id, { read_at: ctx.stamp })
  }
  return [200, { unread: 0 }]
}

