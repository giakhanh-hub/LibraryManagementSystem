// "Books like this" and suggestions for a reader. Mirrors RecommendationController.php.
import { HttpError } from '../errors.js'
import { rank, vectors } from '../recommender.js'
import { by } from '../text.js'
import { circulating, presenter } from './books.js'

const RECENT = 20

// only titles a reader could actually get
const catalogue = db => new Map(circulating(db).map(book => [book.id, book]))

function cards(db, reasons) {
  const present = presenter(db)
  return [...reasons].filter(([id]) => db.get('books', id)).map(([id, reason]) => ({ ...present(db.get('books', id)), reason }))
}

const reason = (book, like) => (book.author === like.author ? `Cùng tác giả ${book.author}`
  : book.category === like.category ? `Cùng thể loại ${book.category} với “${like.title}”`
    : `Nội dung gần với “${like.title}”`)

/** From the most borrowed titles, then the newest ones. */
function popular(db, books, skip, limit) {
  const reasons = new Map()
  const loans = new Map()
  for (const loan of db.all('loans')) loans.set(loan.book_id, (loans.get(loan.book_id) ?? 0) + 1)
  for (const [bookId, count] of [...loans].sort(by([l => l[1], -1], l => l[0])).slice(0, 100)) {
    if (reasons.size < limit && books.has(bookId) && !skip.has(bookId)) reasons.set(bookId, `Được mượn ${count} lượt`)
  }
  for (const id of [...books.keys()].reverse()) {
    if (reasons.size < limit && !reasons.has(id) && !skip.has(id)) reasons.set(id, 'Sách mới trong thư viện')
  }
  return reasons
}

export function similar({ db }, id) {
  const books = catalogue(db)
  if (!books.has(id)) {
    if (!db.get('books', id)) throw new HttpError(404, 'Không tìm thấy sách.')
    return [200, { items: [] }]
  }
  const reasons = new Map(rank(vectors(books), [id], 4).map(match => [match.id, reason(books.get(match.id), books.get(id))]))
  return [200, { items: cards(db, reasons) }]
}

export function recommendations({ db, user }) {
  const books = catalogue(db)
  // newest first; the profile uses the latest titles, but nothing already read is suggested
  const seen = new Map()
  const note = (bookId, date) => { if (!seen.has(bookId) || seen.get(bookId) < date) seen.set(bookId, date) }
  for (const loan of db.all('loans')) if (loan.member_id === user.id) note(loan.book_id, loan.lent_on)
  for (const row of db.all('reservations')) {
    if (row.member_id === user.id && (row.state === 'waiting' || row.state === 'ready')) note(row.book_id, row.created_at.slice(0, 10))
  }
  const known = [...seen].sort(by([s => s[1], -1], s => s[0])).map(s => s[0])
  let reasons = new Map()
  const inCatalogue = known.filter(id => books.has(id))
  if (inCatalogue.length) {
    for (const match of rank(vectors(books), inCatalogue.slice(0, RECENT), 6, 0.05, known)) {
      reasons.set(match.id, reason(books.get(match.id), books.get(match.like)))
    }
  }
  // new readers, or too little to go on
  const personal = reasons.size
  reasons = new Map([...reasons, ...popular(db, books, new Set([...known, ...reasons.keys()]), 6 - personal)])
  return [200, { items: cards(db, reasons), personal: personal > 0 }]
}
