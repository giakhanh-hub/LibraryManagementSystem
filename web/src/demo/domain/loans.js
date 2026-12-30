// Lending rules and the loan book. Mirrors api/src/Lending/Rules.php and LoanBook.php.
import { check, HttpError } from '../errors.js'
import { addDays, daysBetween, showDay, validDate } from '../text.js'
import { audit, findCopy, moveCopy, notice, now, settle, stock, today } from './library.js'

export const LABELS = { teacher: 'Giáo viên', student: 'Sinh viên' }
export const RETURNS = ['good', 'worn', 'damaged', 'lost']

/** Errors by form field, empty if the loan is allowed. */
export function refusals(member, policy, items, dueOn, day) {
  const errors = {}
  const count = items.length
  if (!member) errors.member_id = 'Không tìm thấy người mượn.'
  else if (member.state !== 'active') errors.member_id = 'Tài khoản này đang không hoạt động.'
  else if (!policy) errors.member_id = 'Chưa có quy định mượn cho loại tài khoản này.'
  else if (member.overdue > 0) errors.member_id = `Còn ${member.overdue} sách quá hạn, cần trả trước khi mượn thêm.`
  else if (member.open >= policy.max_open) errors.member_id = `Đã giữ đủ ${policy.max_open} cuốn được phép mượn.`
  else if (member.open + count > policy.max_open) errors.member_id = `Chỉ còn mượn thêm được ${policy.max_open - member.open} cuốn, đang chọn ${count}.`

  const titles = new Set()
  for (const item of items) {
    let problem = null
    if (item.state !== 'available' && item.state !== 'on_hold') {
      problem = { on_loan: 'đang được người khác mượn', maintenance: 'đang bảo trì', lost: 'đã ghi nhận mất' }[item.state] ?? 'đã ngừng lưu thông'
    } else if (item.state === 'on_hold' && !item.mine) problem = 'đang giữ cho người đặt trước'
    else if (item.held || titles.has(item.book_id)) problem = 'trùng tên sách người này đang mượn'
    else if (!item.mine && item.stock < 1) problem = 'không còn bản nào để cho mượn'
    titles.add(item.book_id)
    if (problem) {
      errors.copy_ids = `“${item.title}” ${problem}.`
      break
    }
  }
  if (count === 0) errors.copy_ids = 'Chưa chọn bản sách nào.'

  if (!validDate(dueOn)) errors.due_on = dueOn === '' ? 'Chưa chọn hạn trả.' : 'Hạn trả không phải ngày hợp lệ.'
  else if (dueOn <= day) errors.due_on = 'Hạn trả phải từ ngày mai trở đi.'
  else if (policy && dueOn > addDays(day, policy.loan_days)) errors.due_on = `Chỉ được mượn tối đa ${policy.loan_days} ngày.`
  return errors
}

export function renewalRefusal(loan, policy, day, active = true, waiting = 0) {
  if (loan.returned_on !== null) return 'Sách đã được trả.'
  if (loan.due_on < day) return 'Phiếu đã quá hạn.'
  if (!policy || policy.renewal_days < 1 || loan.renewals >= policy.max_renewals) return 'Đã hết lượt gia hạn.'
  if (!active) return 'Tài khoản đang không hoạt động.'
  return waiting > 0 ? 'Có người đang chờ cuốn này.' : null
}

export function status(dueOn, returnedOn, day) {
  const late = Math.max(0, daysBetween(dueOn, returnedOn ?? day))
  if (returnedOn === null) return [late > 0 ? 'overdue' : 'borrowing', late]
  return [late > 0 ? 'returned_late' : 'returned', late]
}

/** A loan with its title, copy, reader and what can be done with it. */
export function loanRow(ctx, loan) {
  const { db } = ctx
  const book = db.get('books', loan.book_id)
  const member = db.get('members', loan.member_id)
  const copy = loan.copy_id === null ? null : db.get('copies', loan.copy_id)
  const policy = db.get('policies', member.member_type) ?? null
  const waiting = db.where('reservations', r => r.book_id === loan.book_id && r.state === 'waiting').length
  const day = today(ctx)
  let [state, late] = status(loan.due_on, loan.returned_on, day)
  if (loan.outcome === 'lost') state = 'lost'
  const refusal = renewalRefusal(loan, policy, day, member.state === 'active', waiting)
  const renewTo = refusal === null ? addDays(loan.due_on, policy.renewal_days) : null
  return {
    id: loan.id, book_id: loan.book_id, book_name: book.title, isbn: book.isbn, copy_id: loan.copy_id,
    copy_code: copy?.copy_code ?? null, barcode: copy?.barcode ?? null, member_id: loan.member_id,
    member_code: member.member_code, reader_name: member.full_name, lent_on: loan.lent_on, due_on: loan.due_on,
    returned_on: loan.returned_on, outcome: loan.outcome, renewals: loan.renewals, note: loan.note,
    max_renewals: policy?.max_renewals ?? null,
    status: state,
    late_days: late,
    days_left: daysBetween(day, loan.due_on),
    can_return: loan.returned_on === null,
    can_renew: renewTo !== null,
    renew_to: renewTo,
    renew_blocked: loan.returned_on === null ? refusal : null,
  }
}

export const findLoan = (ctx, id) => {
  const loan = ctx.db.get('loans', id)
  return loan ? loanRow(ctx, loan) : null
}

export function counters(ctx, memberId) {
  const open = ctx.db.where('loans', l => l.member_id === memberId && l.returned_on === null)
  const day = today(ctx)
  return {
    open: open.length,
    overdue: open.filter(l => l.due_on < day).length,
    nearest_due: open.map(l => l.due_on).sort()[0] ?? null,
  }
}

export function memberStanding(ctx, id) {
  const member = ctx.db.get('members', id)
  return member ? { ...member, ...counters(ctx, id) } : null
}

/** Lends one or more copies to a reader, all or nothing. A repeated `requestKey` returns the first answer. */
export function lend(ctx, memberId, copyIds, dueOn, note, staffId, dryRun, requestKey = null) {
  const { db } = ctx
  const key = requestKey === null || dryRun ? null : `${staffId}:${requestKey}`
  if (key !== null && db.get('requests', key)) return db.get('requests', key).response
  const member = memberStanding(ctx, memberId)
  const books = new Map()
  for (const copyId of copyIds) {
    const copy = db.get('copies', copyId)
    if (!copy) throw new HttpError(422, 'Không tìm thấy bản sách.', { copy_ids: 'Có mã bản sao không tồn tại.' })
    books.set(copyId, copy.book_id)
  }
  if (!dryRun) for (const bookId of [...new Set(books.values())].sort((a, b) => a - b)) settle(ctx, bookId)

  const items = [...books].map(([copyId, bookId]) => {
    const copy = findCopy(db, copyId)
    const snapshot = stock(db)
    return {
      ...copy,
      title: copy.book_name,
      mine: copy.state === 'on_hold' && snapshot.held.get(copyId)?.member_id === memberId,
      held: db.where('loans', l => l.member_id === memberId && l.book_id === bookId && l.returned_on === null).length > 0,
      stock: snapshot.free(bookId),
    }
  })
  const policy = member ? db.get('policies', member.member_type) ?? null : null
  check(refusals(member, policy, items, dueOn, today(ctx)), 'Chưa thể lập phiếu mượn.')

  const lines = items.map(item => {
    const line = {
      copy_id: item.id, copy_code: item.copy_code, barcode: item.barcode, book_id: item.book_id,
      book_name: item.book_name, author: item.author, shelf: item.shelf,
    }
    if (dryRun) return line
    line.loan_id = db.insert('loans', {
      book_id: item.book_id, copy_id: item.id, member_id: memberId, lent_on: today(ctx), due_on: dueOn,
      returned_on: null, outcome: 'normal', renewals: 0, note, lent_by: staffId, received_by: null,
    })
    const waiting = db.where('reservations', r => r.member_id === memberId && r.book_id === item.book_id && (r.state === 'waiting' || r.state === 'ready'))
    for (const row of waiting) db.update('reservations', row.id, { state: 'collected', closed_at: now(ctx) })
    // if another copy was being held for them it is free now
    if (waiting.length) settle(ctx, item.book_id)
    audit(ctx, 'loan.create', 'loan', line.loan_id, { member_id: memberId, copy: item.copy_code, due_on: dueOn })
    return line
  })
  const result = {
    member_id: memberId, member_code: member.member_code, reader_name: member.full_name,
    type_label: LABELS[member.member_type], open_count: member.open, max_books: policy.max_open,
    items: lines, lent_on: today(ctx), due_on: dueOn, note,
  }
  if (key !== null) db.put('requests', { key, response: result, created_at: now(ctx) })
  return result
}

/** Records a return. `copyId` identifies the copy of an old loan that never had one. */
export function receive(ctx, id, staffId, result = 'good', note = null, copyId = null) {
  const { db } = ctx
  const loan = db.get('loans', id)
  if (!loan) throw new HttpError(404, 'Không tìm thấy phiếu mượn.')
  if (loan.returned_on !== null) throw new HttpError(409, 'Cuốn này đã được ghi nhận trả từ trước.')
  let copy = loan.copy_id
  if (copy === null && copyId !== null) {
    const found = findCopy(db, copyId)
    if (found.book_id !== loan.book_id || found.state !== 'available') {
      throw new HttpError(422, 'Bản sách không khớp với phiếu mượn.', { copy_id: 'Chọn một bản của đúng đầu sách này.' })
    }
    copy = copyId
  }
  if (copy === null && (result === 'damaged' || result === 'lost')) {
    throw new HttpError(422, 'Cần biết bản sách nào bị hỏng hoặc mất.', { copy_id: 'Chọn bản sách.' })
  }
  db.update('loans', id, {
    copy_id: copy, returned_on: today(ctx), received_by: staffId,
    outcome: result === 'damaged' || result === 'lost' ? result : 'normal',
  })
  if (copy !== null) {
    const current = db.get('copies', copy)
    const service = result === 'damaged' ? 'maintenance' : result === 'lost' ? 'lost' : current.service
    moveCopy(ctx, copy, service, result === 'lost' ? current.item_condition : result, note, staffId)
  }
  audit(ctx, 'loan.return', 'loan', id, { result })
  settle(ctx, loan.book_id)
  const hold = copy === null ? null : stock(db).held.get(copy)
  const holder = hold ? db.get('members', hold.member_id) : null
  return {
    ...findLoan(ctx, id),
    held_for: holder ? { reader_name: holder.full_name, member_code: holder.member_code, expires_at: hold.expires_at } : null,
  }
}

/** Pass `memberId` when a reader renews their own loan. */
export function renew(ctx, id, memberId = null) {
  const loan = ctx.db.get('loans', id)
  if (!loan || (memberId !== null && loan.member_id !== memberId)) throw new HttpError(404, 'Không tìm thấy phiếu mượn.')
  const current = findLoan(ctx, id)
  if (!current.can_renew) throw new HttpError(409, `Không gia hạn được: ${current.renew_blocked}`)
  ctx.db.update('loans', id, { due_on: current.renew_to, renewals: loan.renewals + 1 })
  notice(ctx, loan.member_id, 'renewed', `Đã gia hạn “${current.book_name}” đến ${showDay(current.renew_to)}.`, `renewed:${id}:${current.renew_to}`)
  audit(ctx, 'loan.renew', 'loan', id, { due_on: current.renew_to })
  return findLoan(ctx, id)
}

