// Catalogue, titles and categories. Mirrors BookController.php and CategoryController.php.
import { check, HttpError } from '../errors.js'
import { inspect } from '../uploads.js'
import { page } from '../input.js'
import { addCopies, audit, stock, today } from '../domain/library.js'
import { by, contains, containsLoose, digits, loose, max, positive, required } from '../text.js'

const SORTS = {
  newest: () => by([b => b.id, -1]),
  title: () => by(b => b.title, b => b.id),
  author: () => by(b => b.authors, b => b.title, b => b.id),
  popular: db => {
    const loans = new Map()
    for (const loan of db.all('loans')) loans.set(loan.book_id, (loans.get(loan.book_id) ?? 0) + 1)
    return by([b => loans.get(b.id) ?? 0, -1], b => b.title, b => b.id)
  },
}

/** Turns a books row into what the screens show; build it once per request and reuse it. */
export function presenter(db) {
  const snapshot = stock(db)
  const waiting = new Map()
  for (const row of db.all('reservations')) if (row.state === 'waiting') waiting.set(row.book_id, (waiting.get(row.book_id) ?? 0) + 1)
  const present = book => {
    const copies = snapshot.copiesOf(book.id)
    const shelves = [...new Set(copies.filter(c => c.service === 'in_service' && c.shelf !== null).map(c => c.shelf))].sort()
    return {
      id: book.id, category_id: book.category_id, category_name: db.get('categories', book.category_id).title, isbn: book.isbn,
      name: book.title, author: book.authors, publisher: book.publisher, year: book.published_year, shelf: book.shelf,
      cover: book.cover, description: book.summary, keywords: book.keywords,
      shelves: shelves.length ? shelves.join(', ') : null,
      quantity: copies.filter(c => c.service !== 'withdrawn').length,
      borrowing: snapshot.borrowing.get(book.id) ?? 0,
      waiting: waiting.get(book.id) ?? 0,
      available: snapshot.free(book.id),
    }
  }
  present.stock = snapshot
  return present
}

export function findBook(db, id) {
  const book = db.get('books', id)
  if (!book) throw new HttpError(404, 'Không tìm thấy sách.')
  return presenter(db)(book)
}

/** The books matching the filters of the catalogue and book screens. */
export function filterBooks(db, request, states, keyword) {
  const category = request.number('category_id')
  const words = keyword ?? request.query('q', request.param('mode') === 'semantic' ? 300 : 100)
  const snapshot = stock(db)
  const wantAvailable = states.includes('available')
  const wantOut = states.includes('out')
  return db.where('books', book => {
    if (category !== null && book.category_id !== category) return false
    if (words !== '') {
      const title = db.get('categories', book.category_id).title
      const found = contains([book.title, book.authors, book.isbn, book.publisher, book.keywords, book.summary, book.shelf, title], words)
        || snapshot.copiesOf(book.id).some(c => contains([c.copy_code, c.barcode, c.shelf], words))
      if (!found) return false
    }
    // both or neither = no filter
    return wantAvailable === wantOut || (snapshot.free(book.id) > 0) === wantAvailable
  })
}

const categoryOptions = db => db.all('categories').sort(by(c => c.position, c => c.title)).map(c => ({ id: c.id, name: c.title }))

export function listing(db, request, states) {
  const rows = filterBooks(db, request, states)
  const sort = SORTS[request.query('sort')] ?? SORTS.newest
  return { ...page(request, rows.sort(sort(db)), presenter(db)), categories: categoryOptions(db) }
}

const availableOnly = request => (request.param('available') === '1' ? ['available'] : [])

export const catalogue = ({ db, request }) => [200, listing(db, request, availableOnly(request))]

/* Search by meaning: the model runs between two transactions (see backend.js). */

/** Titles in circulation, as the model sees them. */
export function circulating(db) {
  const inService = new Set(db.where('copies', c => c.service === 'in_service').map(c => c.book_id))
  return db.all('books').filter(b => inService.has(b.id)).sort(by(b => b.id)).map(b => ({
    id: b.id, title: b.title, author: b.authors, category: db.get('categories', b.category_id).title,
    keywords: b.keywords ?? '', summary: b.summary ?? '',
  }))
}

/** Hybrid ranking as on the server: keyword matches first, then what the model found. */
export function semanticPage({ db, request }, semanticIds) {
  const states = availableOnly(request)
  const inService = new Set(circulating(db).map(b => b.id))
  const keywordIds = filterBooks(db, request, states).filter(b => inService.has(b.id)).sort(by([b => b.id, -1])).slice(0, 20).map(b => b.id)
  const order = new Map([...new Set([...keywordIds, ...semanticIds])].map((id, index) => [id, index]))
  const rows = filterBooks(db, request, states, '').filter(b => order.has(b.id) && inService.has(b.id)).sort(by(b => order.get(b.id)))
  return [200, { ...page(request, rows, presenter(db)), categories: categoryOptions(db), search_mode: 'semantic' }]
}

export function keywordFallback({ db, request }) {
  return [200, {
    ...listing(db, request, availableOnly(request)), search_mode: 'keyword',
    search_notice: 'Tìm theo ngữ nghĩa chưa sẵn sàng. Đang dùng tìm kiếm thông thường.',
  }]
}

export function catalogueEntry(ctx, id) {
  const { db } = ctx
  const book = findBook(db, id)
  const day = today(ctx)
  const next = book.available > 0 ? null
    : db.where('loans', l => l.book_id === id && l.returned_on === null && l.due_on >= day).map(l => l.due_on).sort()[0] ?? null
  const snapshot = stock(db)
  // what the public may see about copies: where they are and whether they are free
  const copies = snapshot.copiesOf(id).filter(c => c.service === 'in_service').sort(by(c => c.copy_code))
    .map(c => ({ copy_code: c.copy_code, shelf: c.shelf, state: snapshot.state(c) }))
  const mine = ctx.user?.role === 'user'
    ? db.find('reservations', r => r.member_id === ctx.user.id && r.book_id === id && (r.state === 'waiting' || r.state === 'ready'))?.state ?? null
    : null
  return [200, { ...book, expected_date: next, copies, my_reservation: mine }]
}

export const books = ({ db, request }) => [200, listing(db, request, request.choices('status'))]
export const book = ({ db }, id) => [200, findBook(db, id)]
export const createBook = ctx => saveBook(ctx, null)
export const updateBook = (ctx, id) => saveBook(ctx, id)

/** The number of copies is only asked for a new book; later copies are managed one by one. */
function saveBook(ctx, id) {
  const { db, request } = ctx
  if (id !== null) findBook(db, id)
  const category = positive(request.text('category_id'))
  const isbn = request.text('isbn').replace(/[- ]/g, '')
  const title = request.text('name')
  const authors = request.text('author')
  const publisher = request.text('publisher')
  const year = request.text('year')
  const shelf = request.text('shelf')
  const copies = request.text('quantity')
  const summary = request.text('description')
  const keywords = request.text('keywords')
  const [coverError, cover] = inspect(request.files.cover, ['jpg', 'png'])

  let isbnError = null
  if (isbn !== '') {
    if (!/^(\d{10}|\d{13})$/.test(isbn)) isbnError = 'ISBN có 10 hoặc 13 chữ số.'
    else if (db.find('books', b => b.isbn === isbn && b.id !== id)) isbnError = 'ISBN này đã có trong kho.'
  }
  check({
    category_id: category !== null && db.get('categories', category) ? null : 'Hãy chọn một thể loại.',
    isbn: isbnError,
    name: required(title, 250, 'tên sách'),
    author: required(authors, 250, 'tên tác giả'),
    publisher: max(publisher, 100),
    year: year === '' || (digits(year) && +year >= 1900 && +year <= ctx.now.getFullYear()) ? null : 'Năm từ 1900 đến năm nay.',
    shelf: max(shelf, 20),
    quantity: id !== null || (digits(copies) && +copies >= 1 && +copies <= 999) ? null : 'Nhập số nguyên từ 1 đến 999.',
    cover: coverError,
    description: max(summary, 2000),
    keywords: max(keywords, 250),
  })
  const row = {
    category_id: category, isbn: isbn || null, title, authors, publisher: publisher || null,
    published_year: year === '' ? null : Number(year), shelf: shelf || null, summary: summary || null, keywords: keywords || null,
  }
  if (request.checkOnly()) return [200, row]
  if (cover) row.cover = cover

  let saved = id
  if (id === null) {
    saved = db.insert('books', { cover: null, ...row })
    addCopies(ctx, saved, Number(copies), row.shelf, today(ctx), 'good')
    audit(ctx, 'book.create', 'book', saved, { title, copies: Number(copies) })
  } else {
    db.update('books', id, row)
    audit(ctx, 'book.update', 'book', id, { title })
  }
  return [id === null ? 201 : 200, findBook(db, saved), id === null ? 'Đã thêm sách.' : 'Đã lưu sách.']
}

/** Only a title nobody ever borrowed can be removed; otherwise its copies are withdrawn. */
export function deleteBook(ctx, id) {
  const { db } = ctx
  const current = findBook(db, id)
  if (db.find('loans', l => l.book_id === id)) {
    throw new HttpError(409, 'Sách từng được cho mượn nên phải giữ lại. Bạn có thể ngừng lưu thông các bản sao.')
  }
  if (db.find('reservations', r => r.book_id === id && (r.state === 'waiting' || r.state === 'ready'))) {
    throw new HttpError(409, 'Đang có người đặt trước sách này.')
  }
  for (const row of db.where('reservations', r => r.book_id === id)) db.delete('reservations', row.id)
  for (const copy of db.where('copies', c => c.book_id === id)) {
    for (const event of db.where('copy_events', e => e.copy_id === copy.id)) db.delete('copy_events', event.id)
    db.delete('copies', copy.id)
  }
  db.delete('books', id)
  audit(ctx, 'book.delete', 'book', id, { title: current.name })
  return [200, null, 'Đã xóa sách.']
}

/* Categories */

const category = (db, row) => ({
  id: row.id, code: row.code, name: row.title, position: row.position,
  book_count: db.where('books', b => b.category_id === row.id).length,
})

function findCategory(db, id) {
  const row = db.get('categories', id)
  if (!row) throw new HttpError(404, 'Không tìm thấy thể loại.')
  return category(db, row)
}

export function categories({ db, request }) {
  const keyword = request.query('q')
  const rows = db.where('categories', c => keyword === '' || containsLoose([c.code, c.title], keyword)).sort(by([c => c.id, -1]))
  return [200, page(request, rows, row => category(db, row))]
}
export const showCategory = ({ db }, id) => [200, findCategory(db, id)]
export const createCategory = ctx => saveCategory(ctx, null)
export function updateCategory(ctx, id) {
  findCategory(ctx.db, id)
  return saveCategory(ctx, id)
}

function saveCategory(ctx, id) {
  const { db, request } = ctx
  const code = request.text('code')
  const title = request.text('name')
  const position = request.text('position')
  const taken = (column, value) => db.find('categories', c => loose(c[column]) === loose(value) && c.id !== id)
  check({
    code: !/^[A-Z0-9]{1,10}$/.test(code) ? 'Mã gồm chữ in hoa hoặc số, tối đa 10 ký tự.' : taken('code', code) ? 'Mã này đã được dùng.' : null,
    name: required(title, 100, 'tên thể loại') ?? (taken('title', title) ? 'Tên này đã được dùng.' : null),
    position: digits(position) && +position <= 999 ? null : 'Nhập số nguyên từ 0 đến 999.',
  })
  const row = { code, title, position: Number(position) }
  if (request.checkOnly()) return [200, row]
  if (id === null) {
    const created = db.insert('categories', row)
    audit(ctx, 'category.create', 'category', created, row)
    return [201, findCategory(db, created), 'Đã thêm thể loại.']
  }
  db.update('categories', id, row)
  audit(ctx, 'category.update', 'category', id, row)
  return [200, findCategory(db, id), 'Đã lưu thể loại.']
}

export function deleteCategory(ctx, id) {
  findCategory(ctx.db, id)
  if (ctx.db.find('books', b => b.category_id === id)) throw new HttpError(409, 'Còn sách thuộc thể loại này nên chưa xóa được.')
  ctx.db.delete('categories', id)
  audit(ctx, 'category.delete', 'category', id)
  return [200, null, 'Đã xóa thể loại.']
}
