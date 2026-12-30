// Dashboard, borrowing history, exports, the activity log and lending rules. Mirrors ReportController.php.
import { check, HttpError } from '../errors.js'
import { page } from '../input.js'
import { audit, copyRow, setting, stock, today } from '../domain/library.js'
import { loanRow } from '../domain/loans.js'
import { csv, xlsx } from '../spreadsheet.js'
import { addDays, by, contains, daysBetween, loose } from '../text.js'
import { filterBooks, presenter } from './books.js'
import { filterCopies } from './copies.js'
import { filterLoans, range } from './loans.js'

/** rows grouped by a key, with how many there are of each */
const tally = (rows, key) => {
  const counts = new Map()
  for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1)
  return counts
}

export function dashboard(ctx) {
  const { db, request } = ctx
  const day = today(ctx)
  const [from, to] = range(request, addDays(day, -29), day)
  const soon = setting(ctx, 'due_soon_days')
  const snapshot = stock(db)
  const books = db.all('books')
  const loans = db.all('loans')
  const open = loans.filter(l => l.returned_on === null)
  const copies = db.all('copies')
  const reservations = db.all('reservations')

  const lent = loans.filter(l => l.lent_on >= from && l.lent_on <= to)
  const returned = loans.filter(l => l.returned_on !== null && l.returned_on >= from && l.returned_on <= to && l.outcome !== 'lost')
  const late = returned.filter(l => l.returned_on > l.due_on).length

  // one point per day up to two months, then per month
  const daily = daysBetween(from, to) <= 62
  const cut = date => (daily ? date : date.slice(0, 7))
  const series = new Map()
  for (let at = daily ? from : `${from.slice(0, 7)}-01`; at <= to && series.size < 400;) {
    series.set(cut(at), { label: cut(at), loans: 0, returns: 0 })
    at = daily ? addDays(at, 1) : `${addDays(`${at.slice(0, 7)}-28`, 4).slice(0, 7)}-01`
  }
  for (const loan of lent) series.get(cut(loan.lent_on)).loans++
  for (const loan of returned) series.get(cut(loan.returned_on)).returns++

  const perBook = tally(lent, l => l.book_id)
  const named = id => db.get('books', id).title
  const counted = book => ({ id: book.id, name: book.title, loans: perBook.get(book.id) ?? 0 })
  const inService = new Set(copies.filter(c => c.service === 'in_service').map(c => c.book_id))
  const perCategory = tally(lent, l => db.get('books', l.book_id).category_id)
  const waiting = tally(reservations.filter(r => r.state === 'waiting'), r => r.book_id)

  return [200, {
    today: day, due_soon_days: soon, from, to, granularity: daily ? 'day' : 'month',
    titles: books.length,
    copies: copies.filter(c => c.service !== 'withdrawn').length,
    available: books.reduce((sum, book) => sum + snapshot.free(book.id), 0),
    borrowed: open.length,
    overdue: open.filter(l => l.due_on < day).length,
    due_soon: open.filter(l => l.due_on >= day && l.due_on <= addDays(day, soon)).length,
    damaged_or_lost: copies.filter(c => c.service === 'maintenance' || c.service === 'lost').length,
    reservations: reservations.filter(r => r.state === 'waiting' || r.state === 'ready').length,
    loans: lent.length,
    active_members: new Set(lent.map(l => l.member_id)).size,
    returns: returned.length,
    late_returns: late,
    late_rate: returned.length > 0 ? Math.round(1000 * late / returned.length) / 10 : null,
    series: [...series.values()],
    top_books: books.filter(b => perBook.has(b.id)).map(counted).sort(by([r => r.loans, -1], r => r.name)).slice(0, 8),
    idle_books: books.filter(b => inService.has(b.id)).map(counted).sort(by(r => r.loans, r => r.name)).slice(0, 8),
    categories: [...perCategory].map(([id, count]) => ({ name: db.get('categories', id).title, loans: count }))
      .sort(by([r => r.loans, -1], r => r.name)).slice(0, 8),
    demand: [...waiting].map(([id, count]) => ({
      id, name: named(id), waiting: count, copies: snapshot.copiesOf(id).filter(c => c.service === 'in_service').length,
    })).sort(by([r => r.waiting, -1], r => r.name)).slice(0, 8),
    longest_overdue: open.filter(l => l.due_on < day).sort(by(l => l.due_on, l => l.id)).slice(0, 5).map(l => loanRow(ctx, l)),
  }]
}

/** Loans grouped by book or by member, or the individual loans of one of them. */
export function history(ctx) {
  const { db, request } = ctx
  const day = today(ctx)
  const lastYear = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`
  const [from, to] = range(request, day.endsWith('-02-29') ? `${lastYear.slice(0, 8)}28` : lastYear, day)
  const bookWords = request.query('book')
  const reader = request.query('reader')
  const rows = db.where('loans', loan => {
    if (loan.lent_on < from || loan.lent_on > to) return false
    if (bookWords !== '') {
      const book = db.get('books', loan.book_id)
      if (!contains([book.title, book.isbn], bookWords)) return false
    }
    if (reader !== '') {
      const member = db.get('members', loan.member_id)
      if (!contains([member.member_code, member.full_name], reader)) return false
    }
    return true
  })
  for (const key of ['book_id', 'member_id']) {
    const id = request.number(key)
    if (id !== null) {
      const items = rows.filter(l => l[key] === id).sort(by([l => l.lent_on, -1], [l => l.id, -1])).map(l => loanRow(ctx, l))
      return [200, { items, total: items.length }]
    }
  }
  const byMember = request.param('mode') === 'reader'
  const groups = new Map()
  for (const loan of rows) {
    const id = byMember ? loan.member_id : loan.book_id
    if (!groups.has(id)) groups.set(id, { id, loan_count: 0, borrowing_count: 0, late_return_count: 0, last_lent_on: '' })
    const group = groups.get(id)
    group.loan_count++
    if (loan.returned_on === null) group.borrowing_count++
    else if (loan.returned_on > loan.due_on) group.late_return_count++
    if (loan.lent_on > group.last_lent_on) group.last_lent_on = loan.lent_on
  }
  const sorted = [...groups.values()].sort(by([g => g.loan_count, -1], [g => g.last_lent_on, -1], g => g.id))
  const shape = ({ id, ...figures }) => {
    if (byMember) {
      const member = db.get('members', id)
      return { member_id: id, member_code: member.member_code, name: member.full_name, reader_type: member.member_type, ...figures }
    }
    const book = db.get('books', id)
    return { book_id: id, book_name: book.title, category_name: db.get('categories', book.category_id).title, ...figures }
  }
  return [200, page(request, sorted, shape, 20)]
}

const STATES = {
  available: 'Có sẵn', on_loan: 'Đang mượn', on_hold: 'Đang giữ', maintenance: 'Bảo trì', lost: 'Mất', withdrawn: 'Ngừng lưu thông',
}
const CONDITIONS = { unknown: 'Chưa kiểm tra', good: 'Tốt', worn: 'Cũ', damaged: 'Hư hỏng' }
const LOAN_STATES = { borrowing: 'Đang mượn', overdue: 'Quá hạn', returned: 'Đã trả', returned_late: 'Trả muộn', lost: 'Mất' }
const text = value => String(value ?? '')

/** One report as [file name, header, rows]. Filters are the same as on the matching screen. */
function table(name, ctx) {
  const { db, request } = ctx
  if (name === 'catalogue' || name === 'stock') {
    const present = presenter(db)
    const rows = filterBooks(db, request, request.choices('status')).sort(by(b => b.title, b => b.id)).slice(0, 20000).map(present)
    if (name === 'catalogue') {
      return ['danh-muc-sach', ['Tên sách', 'Tác giả', 'Thể loại', 'ISBN', 'Nhà xuất bản', 'Năm', 'Vị trí'],
        rows.map(r => [r.name, r.author, r.category_name, text(r.isbn), text(r.publisher), r.year ?? '', text(r.shelves)])]
    }
    return ['ton-kho', ['Tên sách', 'Số bản', 'Đang mượn', 'Còn trên kệ', 'Đang chờ'],
      rows.map(r => [r.name, r.quantity, r.borrowing, r.available, r.waiting])]
  }
  if (name === 'copies' || name === 'damaged') {
    const snapshot = stock(db)
    let rows = filterCopies(db, request)
    if (name === 'damaged') rows = rows.filter(c => c.service === 'maintenance' || c.service === 'lost' || c.item_condition === 'damaged')
    return [name === 'copies' ? 'ban-sao' : 'mat-hong',
      ['Mã bản sao', 'Mã vạch', 'Tên sách', 'Vị trí', 'Ngày nhập', 'Tình trạng', 'Trạng thái', 'Ghi chú'],
      rows.slice(0, 20000).map(copy => copyRow(db, copy, snapshot)).map(r =>
        [r.copy_code, r.barcode, r.book_name, text(r.shelf), text(r.acquired_on), CONDITIONS[r.condition], STATES[r.state], text(r.note)])]
  }
  if (['open-loans', 'overdue', 'transactions'].includes(name)) {
    let rows = filterLoans(ctx)
    if (name !== 'transactions') rows = rows.filter(l => l.returned_on === null && (name !== 'overdue' || l.due_on < today(ctx)))
    const files = { 'open-loans': 'dang-muon', overdue: 'qua-han', transactions: 'giao-dich' }
    return [files[name], ['Sách', 'Mã bản sao', 'Mã bạn đọc', 'Bạn đọc', 'Ngày mượn', 'Hạn trả', 'Ngày trả', 'Gia hạn', 'Tình trạng'],
      rows.sort(by(l => l.lent_on, l => l.id)).slice(0, 20000).map(l => loanRow(ctx, l)).map(r => [
        r.book_name, text(r.copy_code), text(r.member_code), r.reader_name, r.lent_on, r.due_on, text(r.returned_on), r.renewals,
        LOAN_STATES[r.status]])]
  }
  if (name === 'reservations') {
    const groups = new Map()
    for (const row of db.all('reservations')) {
      if (!groups.has(row.book_id)) {
        groups.set(row.book_id, { title: db.get('books', row.book_id).title, waiting: 0, ready: 0, collected: 0, cancelled: 0, expired: 0, total: 0 })
      }
      const group = groups.get(row.book_id)
      group[row.state]++
      group.total++
    }
    return ['dat-truoc', ['Tên sách', 'Đang chờ', 'Đang giữ', 'Đã nhận', 'Đã hủy', 'Hết hạn', 'Tổng'],
      [...groups.values()].sort(by([g => g.total, -1], g => g.title))
        .map(g => [g.title, g.waiting, g.ready, g.collected, g.cancelled, g.expired, g.total])]
  }
  throw new HttpError(404, 'Không có báo cáo này.')
}

export function exportReport(ctx) {
  const name = ctx.request.param('name') ?? ''
  const format = ctx.request.param('format') === 'xlsx' ? 'xlsx' : 'csv'
  const [file, header, rows] = table(name, ctx)
  audit(ctx, 'report.export', null, null, { report: name, format, rows: rows.length })
  const content = format === 'xlsx' ? xlsx(header, rows) : csv(header, rows)
  const type = format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=utf-8'
  return [200, { download: [`${file}-${today(ctx).replaceAll('-', '')}.${format}`, type, content] }]
}

export function auditLog({ db, request }) {
  const action = loose(request.query('action'))
  const keyword = request.query('q')
  const [from, to] = range(request)
  const rows = db.where('audit_log', row =>
    loose(row.action).startsWith(action)
    && (keyword === '' || contains([row.actor_name, row.details], keyword))
    && (from === null || row.happened_at >= `${from} 00:00:00`)
    && (to === null || row.happened_at <= `${to} 23:59:59`))
  const shape = r => ({
    id: r.id, happened_at: r.happened_at, actor_type: r.actor_type, actor_name: r.actor_name, action: r.action,
    target_type: r.target_type, target_id: r.target_id, outcome: r.outcome, details: r.details,
  })
  return [200, page(request, rows.sort(by([r => r.happened_at, -1], [r => r.id, -1])), shape, 20)]
}

/* Lending rules: readable by anyone, changed by the librarian. */

export function settings({ db }) {
  const order = ['teacher', 'student']
  return [200, {
    policies: db.all('policies').sort(by(p => order.indexOf(p.member_type))),
    settings: Object.fromEntries(db.all('settings').map(row => [row.name, Number(row.value)])),
  }]
}

const POLICY_RANGES = { max_open: [1, 50], loan_days: [1, 365], renewal_days: [0, 90], max_renewals: [0, 10] }
const SETTING_RANGES = { hold_hours: [1, 240], max_reservations: [0, 20], due_soon_days: [1, 14] }

export function saveSettings(ctx) {
  const { db, request } = ctx
  const policies = request.raw('policies')
  const values = request.raw('settings')
  const number = (v, [min, max]) => (Number.isInteger(v) || (typeof v === 'string' && /^\d+$/.test(v))) && v >= min && v <= max
  const errors = {}
  for (const type of ['teacher', 'student']) {
    for (const [field, limits] of Object.entries(POLICY_RANGES)) {
      if (!number(policies?.[type]?.[field], limits)) errors[`${type}.${field}`] = `Nhập từ ${limits[0]} đến ${limits[1]}.`
    }
  }
  for (const [name, limits] of Object.entries(SETTING_RANGES)) {
    if (!number(values?.[name], limits)) errors[name] = `Nhập từ ${limits[0]} đến ${limits[1]}.`
  }
  check(errors)
  for (const type of ['teacher', 'student']) {
    db.update('policies', type, Object.fromEntries(Object.keys(POLICY_RANGES).map(field => [field, Number(policies[type][field])])))
  }
  for (const name of Object.keys(SETTING_RANGES)) db.update('settings', name, { value: Number(values[name]) })
  audit(ctx, 'policy.update', null, null, { policies, settings: values })
  return [200, null, 'Đã lưu quy định.']
}
