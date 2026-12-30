// The same table as api/src/Application.php: method, path, who may call it (null = anyone).
import { HttpError } from './errors.js'
import * as account from './routes/account.js'
import * as books from './routes/books.js'
import * as copies from './routes/copies.js'
import * as loans from './routes/loans.js'
import * as members from './routes/members.js'
import * as recommendations from './routes/recommendations.js'
import * as reports from './routes/reports.js'

const TABLE = [
  ['GET', '/session', null, account.current],
  ['POST', '/session', null, account.signIn],
  ['DELETE', '/session', null, account.signOut],
  ['POST', '/register', null, account.unavailable],
  ['POST', '/password-requests', null, account.unavailable],
  ['POST', '/password-resets', null, account.unavailable],
  ['GET', '/profile', 'user', account.profile],
  ['POST', '/profile', 'user', account.saveProfile],
  ['POST', '/profile/password', 'user', account.unavailable],

  ['GET', '/dashboard', 'admin', reports.dashboard],
  ['GET', '/reports', 'admin', reports.exportReport],
  ['GET', '/audit', 'admin', reports.auditLog],
  ['GET', '/library', null, reports.settings],
  ['GET', '/settings', 'admin', reports.settings],
  ['POST', '/settings', 'admin', reports.saveSettings],

  ['GET', '/scan', 'admin', copies.scan],
  ['GET', '/copies', 'admin', copies.copies],
  ['GET', '/copies/{id}', 'admin', copies.copy],
  ['POST', '/copies/{id}', 'admin', copies.updateCopy],
  ['POST', '/copies/{id}/status', 'admin', copies.move],
  ['POST', '/books/{id}/copies', 'admin', copies.createCopies],

  ['GET', '/reservations', 'admin', loans.reservations],
  ['DELETE', '/reservations/{id}', 'admin', loans.cancelReservation],
  ['POST', '/reservations', 'user', loans.createReservation],
  ['GET', '/my-reservations', 'user', loans.myReservations],
  ['DELETE', '/my-reservations/{id}', 'user', loans.cancelMine],
  ['GET', '/notifications', 'user', loans.notifications],
  ['GET', '/notifications/unread', 'user', loans.unreadCount],
  ['POST', '/notifications/read-all', 'user', loans.readAll],
  ['POST', '/notifications/{id}/read', 'user', loans.readNotification],

  ['GET', '/recommendations', 'user', recommendations.recommendations],
  ['GET', '/catalogue/{id}/similar', null, recommendations.similar],
  ['GET', '/history', 'admin', reports.history],

  ['GET', '/categories', 'admin', books.categories],
  ['POST', '/categories', 'admin', books.createCategory],
  ['GET', '/categories/{id}', 'admin', books.showCategory],
  ['POST', '/categories/{id}', 'admin', books.updateCategory],
  ['DELETE', '/categories/{id}', 'admin', books.deleteCategory],
  ['GET', '/catalogue', null, books.catalogue],
  ['GET', '/catalogue/{id}', null, books.catalogueEntry],
  ['GET', '/books', 'admin', books.books],
  ['POST', '/books', 'admin', books.createBook],
  ['GET', '/books/{id}', 'admin', books.book],
  ['POST', '/books/{id}', 'admin', books.updateBook],
  ['DELETE', '/books/{id}', 'admin', books.deleteBook],

  ['GET', '/members', 'admin', members.members],
  ['POST', '/members', 'admin', members.createMember],
  ['GET', '/members/{id}', 'admin', members.showMember],
  ['POST', '/members/{id}', 'admin', members.updateMember],
  ['DELETE', '/members/{id}', 'admin', members.deleteMember],
  ['POST', '/members/{id}/lock', 'admin', members.lockMember],
  ['POST', '/members/{id}/unlock', 'admin', members.unlockMember],
  ['POST', '/members/{id}/reset-password', 'admin', members.resetPassword],

  ['GET', '/lending/members', 'admin', loans.findMembers],
  ['GET', '/lending/members/{id}', 'admin', loans.deskMember],
  ['GET', '/returns/lookup', 'admin', loans.lookupReturn],
  ['GET', '/loans', 'admin', loans.ledger],
  ['POST', '/loans', 'admin', loans.createLoan],
  ['POST', '/loans/{id}/return', 'admin', loans.receiveLoan],
  ['POST', '/loans/{id}/renew', 'admin', loans.renewLoan],
  ['GET', '/my-loans', 'user', loans.myLoans],
  ['POST', '/my-loans/{id}/renew', 'user', loans.renewMine],
].map(([method, path, role, handler]) => ({ method, pattern: new RegExp(`^/api${path.replace('{id}', '(\\d{1,9})')}$`), role, handler }))

/** Returns the handler and its ids, after checking who is asking. */
export function match(method, path, user) {
  let known = false
  for (const route of TABLE) {
    const found = route.pattern.exec(path)
    if (!found) continue
    known = true
    if (route.method !== method) continue
    if (route.role !== null) {
      if (!user) throw new HttpError(401, 'Bạn cần đăng nhập để tiếp tục.')
      if (user.role !== route.role) throw new HttpError(403, 'Tài khoản này không dùng được chức năng đó.')
    }
    return { handler: route.handler, ids: found.slice(1).map(Number) }
  }
  throw known ? new HttpError(405, 'Phương thức không được hỗ trợ.') : new HttpError(404, 'Không tìm thấy nội dung.')
}
