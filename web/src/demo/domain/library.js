// Copies, the reservation queue, notices and the activity log.
// Mirrors api/src/Inventory.php, Holds.php, Notices.php and Audit.php.
//
// `ctx` is what a request knows: ctx.db (the tables), ctx.now (a Date) and ctx.actor.
import { HttpError } from '../errors.js'
import { showTime, stamp, ymd } from '../text.js'

export const SERVICES = ['in_service', 'maintenance', 'lost', 'withdrawn']
export const CONDITIONS = ['unknown', 'good', 'worn', 'damaged']

export const setting = (ctx, name) => ctx.db.get('settings', name).value
export const now = ctx => stamp(ctx.now)
export const today = ctx => ymd(ctx.now)

export function audit(ctx, action, type = null, id = null, details = {}, outcome = 'ok') {
  const [actorType, actorId, actorName] = ctx.actor ?? ['guest', null, null]
  ctx.db.insert('audit_log', {
    happened_at: now(ctx), actor_type: actorType, actor_id: actorId, actor_name: actorName, action,
    target_type: type, target_id: id, outcome,
    details: Object.keys(details).length ? JSON.stringify(details).slice(0, 1000) : null,
  })
}

/** `key` makes a notice unique, so the jobs can run as often as they like. */
export function notice(ctx, memberId, kind, message, key) {
  if (ctx.db.find('notifications', row => row.dedupe_key === key)) return false
  ctx.db.insert('notifications', {
    member_id: memberId, kind, message: [...message].slice(0, 500).join(''), dedupe_key: key, created_at: now(ctx), read_at: null,
  })
  return true
}

/** Who holds which copy. Recompute after writing: it is a snapshot. */
export function stock(db) {
  const open = new Map()
  const held = new Map()
  const unknown = new Map()
  const borrowing = new Map()
  for (const loan of db.all('loans')) {
    if (loan.returned_on !== null) continue
    borrowing.set(loan.book_id, (borrowing.get(loan.book_id) ?? 0) + 1)
    // old loans without a known copy still occupy one
    if (loan.copy_id === null) unknown.set(loan.book_id, (unknown.get(loan.book_id) ?? 0) + 1)
    else open.set(loan.copy_id, loan)
  }
  for (const row of db.all('reservations')) if (row.state === 'ready' && row.copy_id !== null) held.set(row.copy_id, row)
  const byBook = new Map()
  for (const copy of db.all('copies')) {
    if (!byBook.has(copy.book_id)) byBook.set(copy.book_id, [])
    byBook.get(copy.book_id).push(copy)
  }
  const copiesOf = bookId => byBook.get(bookId) ?? []
  const state = copy => (copy.service !== 'in_service' ? copy.service : open.has(copy.id) ? 'on_loan' : held.has(copy.id) ? 'on_hold' : 'available')
  const spare = bookId => copiesOf(bookId).filter(copy => state(copy) === 'available').sort((a, b) => a.id - b.id)
  const free = bookId => Math.max(0, spare(bookId).length - (unknown.get(bookId) ?? 0))
  return { open, held, borrowing, copiesOf, state, spare, free }
}

/** One copy with its title and where it is now. */
export function copyRow(db, copy, snapshot = stock(db)) {
  const book = db.get('books', copy.book_id)
  const loan = snapshot.open.get(copy.id)
  return {
    id: copy.id, book_id: copy.book_id, book_name: book.title, author: book.authors, isbn: book.isbn,
    copy_code: copy.copy_code, barcode: copy.barcode, shelf: copy.shelf, acquired_on: copy.acquired_on,
    condition: copy.item_condition, service: copy.service, note: copy.note, state: snapshot.state(copy),
    loan_id: loan?.id ?? null, due_on: loan?.due_on ?? null,
  }
}

export function findCopy(db, id) {
  const copy = db.get('copies', id)
  if (!copy) throw new HttpError(404, 'Không tìm thấy bản sao.')
  return copyRow(db, copy)
}

/** By barcode or copy code, as typed or scanned. */
export function copyByCode(db, code) {
  const wanted = code.toLowerCase()
  const copy = db.find('copies', row => row.barcode.toLowerCase() === wanted || row.copy_code.toLowerCase() === wanted)
  return copy ? copyRow(db, copy) : null
}

const pad = (value, size) => String(value).padStart(size, '0')

/** Returns the ids of the new copies. */
export function addCopies(ctx, bookId, count, shelf, acquiredOn, condition) {
  const { db } = ctx
  const last = Math.max(0, ...db.where('copies', c => c.book_id === bookId).map(c => Number(c.copy_code.split('-').at(-1)) || 0))
  const ids = []
  for (let i = 1; i <= count; i++) {
    const code = `${pad(bookId, 5)}-${pad(last + i, 3)}`
    const id = db.insert('copies', {
      book_id: bookId, copy_code: code, barcode: `new-${code}`, shelf, acquired_on: acquiredOn,
      item_condition: condition, service: 'in_service', note: null,
    })
    // a librarian may have typed this number onto another copy already
    let barcode = `C${pad(id, 7)}`
    while (db.find('copies', c => c.barcode === barcode)) barcode = `C${1000000 + Math.floor(Math.random() * 9000000)}`
    db.update('copies', id, { barcode })
    ids.push(id)
  }
  return ids
}

/** Changes service status and condition and writes the history entry. */
export function moveCopy(ctx, copyId, service, condition, reason, staffId) {
  const copy = ctx.db.get('copies', copyId)
  if (copy.service === service && copy.item_condition === condition) return
  ctx.db.update('copies', copyId, { service, item_condition: condition })
  ctx.db.insert('copy_events', {
    copy_id: copyId, staff_id: staffId, happened_at: now(ctx), service_before: copy.service, service_after: service,
    condition_before: copy.item_condition, condition_after: condition, reason,
  })
}

/* Reservation queue: first come, first served; ties broken by id. */

const queue = (a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id - b.id)
export const isActive = row => row.state === 'waiting' || row.state === 'ready'

/** Expires overdue holds, then hands free copies to the queue. Every change to a title's availability ends here. */
export function settle(ctx, bookId) {
  const { db } = ctx
  const title = db.get('books', bookId)?.title ?? ''
  const at = now(ctx)
  for (const row of db.where('reservations', r => r.book_id === bookId && r.state === 'ready' && r.expires_at <= at)) {
    db.update('reservations', row.id, { state: 'expired', closed_at: at })
    notice(ctx, row.member_id, 'hold_expired', `Đã hết hạn nhận “${title}”. Lượt đặt trước được chuyển cho người tiếp theo.`, `expired:${row.id}`)
    audit(ctx, 'reservation.expire', 'reservation', row.id)
  }
  for (;;) {
    const snapshot = stock(db)
    if (snapshot.free(bookId) <= 0) return
    const next = db.where('reservations', r => r.book_id === bookId && r.state === 'waiting' && db.get('members', r.member_id)?.state === 'active').sort(queue)[0]
    if (!next) return
    const hours = setting(ctx, 'hold_hours')
    const expires = stamp(new Date(ctx.now.getTime() + hours * 3600000))
    db.update('reservations', next.id, { state: 'ready', copy_id: snapshot.spare(bookId)[0].id, ready_at: at, expires_at: expires })
    notice(ctx, next.member_id, 'hold_ready', `“${title}” đã sẵn sàng. Hãy đến nhận trước ${showTime(expires)}.`, `ready:${next.id}:${expires}`)
  }
}

/** Releases the hold on a copy that is leaving service; the reader keeps their place in the queue. */
export function requeue(ctx, copyId) {
  for (const row of ctx.db.where('reservations', r => r.state === 'ready' && r.copy_id === copyId)) {
    ctx.db.update('reservations', row.id, { state: 'waiting', copy_id: null, ready_at: null, expires_at: null })
  }
}

export function position(db, row) {
  if (row.state !== 'waiting') return null
  return 1 + db.where('reservations', q => q.book_id === row.book_id && q.state === 'waiting' && queue(q, row) < 0).length
}

export function holdRow(db, row) {
  const member = db.get('members', row.member_id)
  const copy = row.copy_id === null ? null : db.get('copies', row.copy_id)
  return {
    id: row.id, book_id: row.book_id, book_name: db.get('books', row.book_id).title, member_id: row.member_id,
    member_code: member.member_code, reader_name: member.full_name, state: row.state, created_at: row.created_at,
    ready_at: row.ready_at, expires_at: row.expires_at, copy_code: copy?.copy_code ?? null, barcode: copy?.barcode ?? null,
    position: position(db, row),
  }
}

export function reserve(ctx, memberId, bookId) {
  const { db } = ctx
  const member = db.get('members', memberId)
  const book = db.get('books', bookId)
  if (!book) throw new HttpError(404, 'Không tìm thấy sách.')
  settle(ctx, bookId)
  const loans = db.where('loans', l => l.member_id === memberId && l.returned_on === null)
  const active = db.where('reservations', r => r.member_id === memberId && isActive(r))
  const snapshot = stock(db)
  let refusal = null
  if (!member || member.state !== 'active') refusal = 'Tài khoản này đang không hoạt động.'
  else if (loans.some(l => l.due_on < today(ctx))) refusal = 'Hãy trả sách quá hạn trước khi đặt thêm.'
  else if (loans.some(l => l.book_id === bookId)) refusal = 'Bạn đang mượn cuốn này.'
  else if (active.some(r => r.book_id === bookId)) refusal = 'Bạn đã đặt trước cuốn này.'
  else if (active.length >= setting(ctx, 'max_reservations')) refusal = 'Bạn đã đặt trước tối đa số cuốn cho phép.'
  else if (!snapshot.copiesOf(bookId).some(c => c.service === 'in_service')) refusal = 'Sách này hiện không lưu thông.'
  else if (snapshot.free(bookId) > 0) refusal = 'Sách còn trên kệ, bạn có thể đến mượn ngay.'
  if (refusal) throw new HttpError(409, refusal)
  // milliseconds keep the queue order of requests made in the same second
  const created = `${now(ctx)}.${String(ctx.now.getMilliseconds()).padStart(3, '0')}000`
  const id = db.insert('reservations', {
    book_id: bookId, member_id: memberId, state: 'waiting', copy_id: null, created_at: created,
    ready_at: null, expires_at: null, closed_at: null,
  })
  notice(ctx, memberId, 'reserved', `Đã đặt trước “${book.title}”.`, `reserved:${id}`)
  audit(ctx, 'reservation.create', 'reservation', id, { book_id: bookId })
  return holdRow(db, db.get('reservations', id))
}

/** `memberId` limits cancelling to that reader's own reservation. */
export function cancel(ctx, id, memberId = null) {
  const row = ctx.db.get('reservations', id)
  if (!row || (memberId !== null && row.member_id !== memberId)) throw new HttpError(404, 'Không tìm thấy yêu cầu đặt trước.')
  if (!isActive(row)) throw new HttpError(409, 'Yêu cầu này đã kết thúc.')
  ctx.db.update('reservations', id, { state: 'cancelled', closed_at: now(ctx) })
  audit(ctx, 'reservation.cancel', 'reservation', id)
  settle(ctx, row.book_id)
}

/** Drops every active reservation of a reader, e.g. when the account is locked. */
export function cancelAll(ctx, memberId) {
  for (const row of ctx.db.where('reservations', r => r.member_id === memberId && isActive(r))) {
    ctx.db.update('reservations', row.id, { state: 'cancelled', closed_at: now(ctx) })
    settle(ctx, row.book_id)
  }
}
