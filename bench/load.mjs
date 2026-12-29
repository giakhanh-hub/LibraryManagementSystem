// Closed-loop load test against a running deployment filled with bench/scale.sql. See docs/performance.md.
//   BENCH_URL=http://localhost:8090 DEMO_PASSWORD=... node bench/load.mjs
// BENCH_LEVELS=1,5,10,25,50  BENCH_SECONDS=30  BENCH_OUT=result.json
// It lends and returns books, so never point it at real data.
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import os from 'node:os'

const BASE = (process.env.BENCH_URL ?? 'http://localhost:8090').replace(/\/$/, '')
const PASSWORD = process.env.DEMO_PASSWORD
const LEVELS = (process.env.BENCH_LEVELS ?? '1,5,10,25,50').split(',').map(Number)
const SECONDS = Number(process.env.BENCH_SECONDS ?? 30)
if (!PASSWORD) throw new Error('set DEMO_PASSWORD to the value the deployment was seeded with')

async function signIn(login) {
  let cookie = ''
  let csrf = ''
  const call = async (path, body) => {
    const headers = { cookie }
    if (body) Object.assign(headers, { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' })
    const response = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) })
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie
    const text = await response.text()
    return { status: response.status, data: response.headers.get('content-type')?.includes('json') ? JSON.parse(text).data : text }
  }
  csrf = (await call('/api/session')).data.csrf
  if (login) {
    const answer = await call('/api/session', { login, password: PASSWORD })
    if (answer.status !== 200) throw new Error(`cannot sign in as ${login}: ${answer.status}`)
    csrf = answer.data.csrf
  }
  return call
}

const pick = list => list[Math.floor(Math.random() * list.length)]
const WORDS = ['lap trinh', 'sql', 'thong ke', 'du an', 'tieng anh', 'tiet kiem', 'tieu thuyet', 'moi truong', 'web', 'gia dinh']

/** name, weight, what it sends. Weights add up to 100. */
const MIX = [
  ['catalogue page', 20, v => v.reader(`/api/catalogue?page=${1 + Math.floor(Math.random() * 50)}`)],
  ['catalogue search', 15, v => v.reader(`/api/catalogue?q=${encodeURIComponent(pick(WORDS))}`)],
  ['book detail', 15, v => v.reader(`/api/catalogue/${pick(v.books)}`)],
  ['similar books', 10, v => v.reader(`/api/catalogue/${pick(v.books)}/similar`)],
  ['my loans', 8, v => v.reader('/api/my-loans')],
  ['recommendations', 5, v => v.reader('/api/recommendations')],
  ['dashboard', 5, v => v.staff('/api/dashboard')],
  ['overdue ledger', 5, v => v.staff('/api/loans?status=overdue')],
  ['book list search', 5, v => v.staff(`/api/books?q=${encodeURIComponent(pick(WORDS))}`)],
  ['scan a copy', 7, v => v.staff(`/api/scan?code=${v.copy.barcode}`)],
  ['lend and return', 5, null],
]

async function record(samples, name, request) {
  const started = performance.now()
  let status = 0
  let data
  try {
    ({ status, data } = await request())
  } catch { /* counted as an error below */ }
  samples.push({ name, ms: performance.now() - started, ok: status >= 200 && status < 300, status })
  return data
}

async function turn(visitor, samples) {
  let roll = Math.random() * 100
  const [name, , send] = MIX.find(([, weight]) => (roll -= weight) < 0) ?? MIX[0]
  if (send) return record(samples, name, () => send(visitor))
  const due = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  const slip = await record(samples, 'lend', () => visitor.staff('/api/loans',
    { member_id: visitor.member, copy_ids: [visitor.copy.id], due_on: due, note: '', request_id: randomUUID() }))
  if (slip?.items) {
    await record(samples, 'return', () => visitor.staff(`/api/loans/${slip.items[0].loan_id}/return`,
      { condition: 'good', note: '', copy_id: visitor.copy.id }))
  }
}

/** A reader and a librarian session per visitor, and a free copy of their own to lend. Reader cards are shared. */
async function prepare(count) {
  const setup = await signIn('admin001')
  const members = []
  for (let id = 13; id <= 48; id++) {
    const found = (await setup(`/api/scan?code=M${String(id).padStart(7, '0')}`)).data.member
    if (found && found.open_count === 0 && found.state === 'active') members.push(id)
  }
  const copies = []
  for (let page = 2; copies.length < count; page++) {
    const { items } = (await setup(`/api/copies?state=available&limit=20&page=${page}`)).data
    if (!items.length) break
    // one copy per visitor, each from another title
    for (const item of items) {
      if (copies.length < count && !copies.some(copy => copy.book_id === item.book_id)) copies.push(item)
    }
  }
  // a student may hold 5 books, so a card can serve a few visitors at once
  if (members.length * 4 < count || copies.length < count) throw new Error(`only ${members.length} free readers and ${copies.length} copies for ${count} visitors`)
  const first = (await setup('/api/catalogue?limit=20&sort=title')).data
  const books = first.items.map(book => book.id)
  for (let page = 2; page <= 10; page++) books.push(...(await setup(`/api/catalogue?limit=20&sort=title&page=${page * 20}`)).data.items.map(book => book.id))
  const visitors = []
  for (let i = 0; i < count; i++) {
    const member = members[i % members.length]
    visitors.push({ reader: await signIn(`docgia${member}@example.com`), staff: await signIn('admin001'), member, copy: copies[i], books })
  }
  return { visitors, total: first.total }
}

async function run(visitors, seconds) {
  const samples = []
  const end = performance.now() + seconds * 1000
  const started = performance.now()
  await Promise.all(visitors.map(async visitor => {
    while (performance.now() < end) await turn(visitor, samples)
  }))
  return { samples, seconds: (performance.now() - started) / 1000 }
}

const percentile = (sorted, p) => sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)]
function summarise(samples, seconds) {
  const times = samples.map(sample => sample.ms).sort((a, b) => a - b)
  return {
    requests: times.length, rps: times.length / seconds,
    p50: percentile(times, 50), p95: percentile(times, 95), p99: percentile(times, 99), max: times[times.length - 1],
    errors: (100 * samples.filter(sample => !sample.ok).length) / times.length,
  }
}
const ms = value => Math.round(value).toString()
const line = (label, s) => `| ${label} | ${s.requests} | ${s.rps.toFixed(1)} | ${ms(s.p50)} | ${ms(s.p95)} | ${ms(s.p99)} | ${ms(s.max)} | ${s.errors.toFixed(2)}% |`
const header = first => `| ${first} | Requests | Requests/s | p50 ms | p95 ms | p99 ms | max ms | Errors |\n| --- | --- | --- | --- | --- | --- | --- | --- |`

const { visitors, total } = await prepare(Math.max(...LEVELS))
console.log(`${total} titles at ${BASE}; load generator: ${os.cpus()[0].model.trim()}, ${os.cpus().length} threads, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.type()} ${os.release()}, Node ${process.version}`)
await run(visitors.slice(0, Math.min(5, visitors.length)), 15) // warm up, not counted

const result = { url: BASE, titles: total, seconds: SECONDS, levels: {}, endpoints: {} }
console.log(`\n${header('Concurrent users')}`)
for (const level of LEVELS) {
  const { samples, seconds } = await run(visitors.slice(0, level), SECONDS)
  result.levels[level] = summarise(samples, seconds)
  console.log(line(level, result.levels[level]))
  const byName = Object.groupBy(samples, sample => sample.name)
  result.endpoints[level] = Object.fromEntries(Object.entries(byName).map(([name, list]) => [name, summarise(list, seconds)]))
  const failures = samples.filter(sample => !sample.ok)
  if (failures.length) console.error(`  statuses of failures at ${level}: ${[...new Set(failures.map(f => `${f.name} ${f.status}`))].join(', ')}`)
}
const shown = LEVELS.includes(10) ? 10 : LEVELS[0]
console.log(`\nPer request at ${shown} concurrent users\n\n${header('Request')}`)
for (const [name, summary] of Object.entries(result.endpoints[shown]).sort((a, b) => b[1].p95 - a[1].p95)) console.log(line(name, summary))
if (process.env.BENCH_OUT) writeFileSync(process.env.BENCH_OUT, JSON.stringify(result, null, 2))
