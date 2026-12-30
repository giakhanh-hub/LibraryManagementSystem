// Writes the data of the browser demo from the same seed the full stack installs.
// Needs PHP and a scratch MariaDB (see docs/browser-demo.md):
//   node db/demo/export-browser-seed.mjs [output.json]
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { environment, install, root, sql } from '../../tests/support.mjs'

// "d" is a date and "t" a date with a time: both are stored as a distance from the day of the export
const TABLES = {
  staff: ['SELECT id, username FROM staff', {}],
  policies: ['SELECT member_type, max_open, loan_days, renewal_days, max_renewals FROM lending_policies', {}],
  settings: ['SELECT name, value FROM settings', {}],
  members: [`SELECT id, member_type, member_code, full_name, email, state, photo, about,
      password_requested_at, last_login_at, created_at FROM members`, { password_requested_at: 't', last_login_at: 't', created_at: 't' }],
  categories: ['SELECT id, code, title, position FROM categories', {}],
  books: ['SELECT id, category_id, isbn, title, authors, publisher, published_year, shelf, cover, summary, keywords FROM books', {}],
  copies: ['SELECT id, book_id, copy_code, barcode, shelf, acquired_on, item_condition, service, note FROM book_copies', { acquired_on: 'd' }],
  loans: [`SELECT id, book_id, copy_id, member_id, lent_on, due_on, returned_on, outcome, renewals, note, lent_by, received_by FROM loans`,
    { lent_on: 'd', due_on: 'd', returned_on: 'd' }],
  reservations: ['SELECT id, book_id, member_id, state, copy_id, created_at, ready_at, expires_at, closed_at FROM reservations',
    { created_at: 't', ready_at: 't', expires_at: 't', closed_at: 't' }],
  copy_events: [`SELECT id, copy_id, staff_id, happened_at, service_before, service_after, condition_before, condition_after, reason
      FROM copy_events`, { happened_at: 't' }],
  audit_log: [`SELECT id, happened_at, actor_type, actor_id, actor_name, action, target_type, target_id, outcome, details FROM audit_log`,
    { happened_at: 't' }],
}

const seconds = value => Date.parse(`${value.slice(0, 19).replace(' ', 'T')}Z`) / 1000

/** The data of an installed database in the form seed.js reads. */
export function exportSeed(env) {
  // the database runs on +07:00, the same clock as the PHP side
  const [{ today, now }] = sql(env, 'SELECT CURDATE() AS today, NOW() AS now')
  const encode = {
    d: value => (seconds(`${value} 00:00:00`) - seconds(`${today} 00:00:00`)) / 86400,
    t: value => seconds(value) - seconds(now),
  }
  const tables = {}
  for (const [name, [statement, dates]] of Object.entries(TABLES)) {
    const order = name === 'settings' ? 'name' : name === 'policies' ? 'member_type' : 'id'
    const rows = sql(env, `${statement} ORDER BY ${order}`)
    const columns = Object.keys(rows[0] ?? {})
    tables[name] = {
      columns,
      dates,
      rows: rows.map(row => columns.map(c => (row[c] !== null && dates[c] ? encode[dates[c]](row[c]) : row[c]))),
    }
  }
  return { version: 1, tables }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = environment({ DB_NAME: process.env.TEST_DB_NAME || 'lib_browser_seed_test' })
  install(env)
  const seed = exportSeed(env)
  const output = process.argv[2] || join(root, 'web/src/demo/seed.json')
  writeFileSync(output, JSON.stringify(seed) + '\n')
  console.log(`${output}: ${Object.entries(seed.tables).map(([name, t]) => `${name} ${t.rows.length}`).join(', ')}`)
}
