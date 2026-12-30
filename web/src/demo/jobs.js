// Mirrors api/src/Jobs.php. There is no background process here: these run when the app is opened and
// before requests, at most once a minute. No mail is ever sent.
import { notice, setting, settle, today } from './domain/library.js'
import { addDays, showDay, showTime, stamp } from './text.js'

export function runJobs(ctx) {
  const jobs = { ...ctx, actor: ['system', null, null] }
  const { db } = jobs
  const at = stamp(jobs.now)

  const late = new Set(db.where('reservations', r => r.state === 'ready' && r.expires_at <= at).map(r => r.book_id))
  for (const bookId of [...late].sort((a, b) => a - b)) settle(jobs, bookId)

  const soon = stamp(new Date(jobs.now.getTime() + 12 * 3600000))
  for (const row of db.where('reservations', r => r.state === 'ready' && r.expires_at > at && r.expires_at <= soon)) {
    notice(jobs, row.member_id, 'pickup_soon', `Sắp hết hạn nhận “${db.get('books', row.book_id).title}”: ${showTime(row.expires_at)}.`,
      `pickup:${row.id}:${row.expires_at}`)
  }

  const day = today(jobs)
  const limit = addDays(day, setting(jobs, 'due_soon_days'))
  for (const loan of db.where('loans', l => l.returned_on === null && l.due_on <= limit)) {
    const overdue = loan.due_on < day
    const kind = overdue ? 'overdue' : 'due_soon'
    const title = db.get('books', loan.book_id).title
    const message = overdue
      ? `“${title}” đã quá hạn từ ${showDay(loan.due_on)}. Hãy trả sách sớm.`
      : `“${title}” đến hạn trả ngày ${showDay(loan.due_on)}.`
    // one notice per loan and due date
    notice(jobs, loan.member_id, kind, message, `${kind}:${loan.id}:${loan.due_on}`)
  }

  const week = stamp(new Date(jobs.now.getTime() - 7 * 86400000))
  for (const row of db.where('requests', r => r.created_at < week)) db.delete('requests', row.key)
}
