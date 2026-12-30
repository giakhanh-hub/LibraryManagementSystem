// Physical copies and the code scanner. Mirrors CopyController.php.
import { check, HttpError } from '../errors.js'
import { page } from '../input.js'
import { addCopies, audit, CONDITIONS, copyByCode, copyRow, findCopy, moveCopy, requeue, SERVICES, settle, stock, today } from '../domain/library.js'
import { loanRow } from '../domain/loans.js'
import { by, contains, max, positive, required, validDate } from '../text.js'
import { borrower } from './loans.js'

export function filterCopies(db, request) {
  const bookId = request.number('book_id')
  const keyword = request.query('q')
  const state = request.query('state')
  const snapshot = stock(db)
  const wanted = ['available', 'on_loan', 'on_hold', ...SERVICES.slice(1)].includes(state) ? state : null
  return db.where('copies', copy => {
    if (bookId !== null && copy.book_id !== bookId) return false
    if (wanted && snapshot.state(copy) !== wanted) return false
    if (keyword === '') return true
    const book = db.get('books', copy.book_id)
    return contains([book.title, book.isbn, copy.copy_code, copy.barcode, copy.shelf], keyword)
  }).sort(by(c => c.book_id, c => c.copy_code))
}

export function copies({ db, request }) {
  const snapshot = stock(db)
  return [200, page(request, filterCopies(db, request), copy => copyRow(db, copy, snapshot), request.param('limit') === '200' ? 200 : null)]
}

/** One copy with its loans and condition history. */
export function copy(ctx, id) {
  const { db } = ctx
  const found = findCopy(db, id)
  const loans = db.where('loans', l => l.copy_id === id).sort(by([l => l.id, -1])).slice(0, 100).map(l => loanRow(ctx, l))
  const events = db.where('copy_events', e => e.copy_id === id).sort(by([e => e.id, -1])).map(e => ({
    happened_at: e.happened_at, service_before: e.service_before, service_after: e.service_after,
    condition_before: e.condition_before, condition_after: e.condition_after, reason: e.reason,
    staff: db.get('staff', e.staff_id)?.username ?? null,
  }))
  return [200, { ...found, loans, events }]
}

export function createCopies(ctx, bookId) {
  const { db, request } = ctx
  if (!db.get('books', bookId)) throw new HttpError(404, 'Không tìm thấy sách.')
  const count = positive(request.raw('count'))
  const shelf = request.text('shelf')
  const acquired = request.text('acquired_on') || today(ctx)
  const condition = request.text('condition') || 'good'
  check({
    count: count !== null && count <= 100 ? null : 'Nhập từ 1 đến 100 bản.',
    shelf: max(shelf, 20),
    acquired_on: validDate(acquired) && acquired <= today(ctx) ? null : 'Ngày nhập không hợp lệ.',
    condition: ['good', 'worn'].includes(condition) ? null : 'Bản mới nhập phải còn dùng được.',
  })
  const ids = addCopies(ctx, bookId, count, shelf || null, acquired, condition)
  audit(ctx, 'copy.create', 'book', bookId, { count })
  settle(ctx, bookId)
  return [201, { ids }, `Đã thêm ${count} bản sao.`]
}

/** Shelf, barcode and note. */
export function updateCopy(ctx, id) {
  const { db, request } = ctx
  const current = findCopy(db, id)
  const shelf = request.text('shelf')
  const barcode = request.text('barcode') || current.barcode
  const note = request.text('note')
  const same = value => value.toLowerCase() === barcode.toLowerCase()
  check({
    shelf: max(shelf, 20),
    barcode: !/^[A-Za-z0-9-]{3,32}$/.test(barcode) ? 'Mã vạch gồm 3–32 chữ, số hoặc dấu gạch nối.'
      : /^M\d{7}$/i.test(barcode) ? 'Dạng M0000000 dành cho thẻ bạn đọc.'
        : db.find('copies', c => (same(c.barcode) || same(c.copy_code)) && c.id !== id) ? 'Mã này đang dùng cho bản khác.' : null,
    note: max(note, 500),
  })
  db.update('copies', id, { shelf: shelf || null, barcode, note: note || null })
  audit(ctx, 'copy.update', 'copy', id, { barcode, shelf })
  return [200, findCopy(db, id), 'Đã lưu bản sao.']
}

/** Damaged, under repair, lost, withdrawn, or back in service. */
export function move(ctx, id) {
  const { db, request } = ctx
  const current = findCopy(db, id)
  const service = request.text('service')
  const chosen = request.text('condition')
  const condition = chosen || current.condition
  const reason = request.text('reason')
  check({
    service: SERVICES.includes(service) ? null : 'Hãy chọn trạng thái.',
    condition: !CONDITIONS.includes(condition) ? 'Hãy chọn tình trạng.'
      : condition === 'damaged' && service === 'in_service' ? 'Bản hư hỏng chưa thể đưa ra lưu thông.' : null,
    reason: service === 'in_service' ? max(reason, 500) : required(reason, 500, 'lý do'),
  })
  if (current.loan_id !== null) throw new HttpError(409, 'Bản này đang được mượn. Hãy ghi nhận ở màn hình trả sách.')
  if (service !== 'in_service') requeue(ctx, id)
  moveCopy(ctx, id, service, condition, reason || null, ctx.user.id)
  audit(ctx, 'copy.status', 'copy', id, { service, condition })
  settle(ctx, current.book_id)
  return [200, findCopy(db, id), 'Đã cập nhật tình trạng.']
}

/** Tells what a scanned or typed code is: a copy, a library card, or an ISBN. */
export function scan(ctx) {
  const { db, request } = ctx
  const code = request.query('code', 40)
  check({ code: code === '' ? 'Chưa nhập mã.' : null }, 'Chưa nhập mã.')
  const expect = request.query('expect')

  const found = copyByCode(db, code)
  let member = null
  if (!found) {
    const card = /^M(\d{7})$/i.exec(code)
    member = db.find('members', m => m.id === (card ? Number(card[1]) : 0)
      || (m.member_code !== null && m.member_code.toLowerCase() === code.toLowerCase())) ?? null
  }
  const isbn = code.replace(/[- ]/g, '')
  const book = !found && !member && /^(\d{10}|\d{13})$/.test(isbn) ? db.find('books', b => b.isbn === isbn) : null

  const kind = found ? 'copy' : member ? 'member' : book ? 'isbn' : null
  if (!kind) throw new HttpError(404, `Không có gì khớp với mã “${code}”.`)
  if (expect === 'copy' && kind !== 'copy') {
    throw new HttpError(422, kind === 'isbn' ? 'Đây là mã ISBN của đầu sách. Hãy quét mã dán trên từng cuốn.' : 'Đây là mã bạn đọc, không phải mã sách.')
  }
  if (expect === 'member' && kind !== 'member') throw new HttpError(422, 'Đây là mã sách, không phải mã bạn đọc.')
  if (kind === 'copy') return [200, { kind, copy: found }]
  if (kind === 'member') return [200, { kind, member: borrower(ctx, member) }]
  return [200, { kind, book: { id: book.id, name: book.title } }]
}
