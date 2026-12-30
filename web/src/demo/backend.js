// Answers the requests of the app the way the PHP API would, from data kept in this browser.
// It has no dependency on the page, so the tests run it in Node.
import { HttpError } from './errors.js'
import { input } from './input.js'
import { runJobs } from './jobs.js'
import { match } from './routes.js'
import { actorOf, currentUser } from './routes/account.js'
import { circulating, keywordFallback, semanticPage } from './routes/books.js'
import { fill, keepCurrent } from './seed.js'
import { createStore } from './store.js'
import { stamp } from './text.js'
import { readUpload } from './uploads.js'

const JOB_INTERVAL = 60000

/** References that would break the screens if a row had gone missing. */
function damaged(db) {
  const has = (table, key) => db.get(table, key) !== undefined
  return db.all('staff').length === 0 || db.all('policies').length < 2 || db.all('settings').length < 3
    || db.all('books').some(b => !has('categories', b.category_id))
    || db.all('copies').some(c => !has('books', c.book_id))
    || db.all('loans').some(l => !has('books', l.book_id) || !has('members', l.member_id) || (l.copy_id !== null && !has('copies', l.copy_id)))
    || db.all('reservations').some(r => !has('books', r.book_id) || !has('members', r.member_id))
}

/** A request body as PHP would see it: fields, and uploaded files read into memory. */
async function read(body) {
  if (!body) return { fields: {}, files: {} }
  // a copy, which also drops what cannot be stored (such as Vue proxies)
  if (typeof FormData === 'undefined' || !(body instanceof FormData)) return { fields: JSON.parse(JSON.stringify(body)), files: {} }
  const fields = {}
  const files = {}
  for (const [name, value] of body) {
    if (typeof value !== 'string') {
      if (value.size || value.name) files[name] = await readUpload(value)
    } else if (name.endsWith('[]')) {
      (fields[name.slice(0, -2)] ??= []).push(value)
    } else {
      fields[name] = value
    }
  }
  return { fields, files }
}

/**
 * `search(query, books, signal)` returns the ids of the books that match by meaning; without it,
 * or when it fails, the catalogue falls back to keyword search as the server does.
 */
export function createBackend({ indexedDB, seed, name, clock = () => new Date(), search = null }) {
  const store = createStore({ indexedDB, name })
  let checked = false
  let jobsAt = -Infinity

  function reseed(db, now) {
    const session = db.meta.session
    db.clear()
    fill(db, seed, now)
    // stay signed in if that account is part of the fresh data
    const account = session && db.get(session.role === 'admin' ? 'staff' : 'members', session.id)
    db.setMeta('session', account ? session : null)
    runJobs({ db, now })
  }

  /** Seeds an empty browser, repairs or refreshes old data and runs what is due. */
  async function prepare() {
    const now = clock()
    let ranJobs = false
    await store.run(db => {
      if (!db.meta.seed) {
        reseed(db, now)
        ranJobs = true
      } else if (!checked && (db.meta.seed.version !== seed.version || damaged(db))) {
        db.setMeta('notice', db.meta.seed.version !== seed.version ? 'updated' : 'repaired')
        reseed(db, now)
        ranJobs = true
      } else if (keepCurrent(db, seed, now) || now - jobsAt >= JOB_INTERVAL || now < jobsAt) {
        runJobs({ db, now })
        ranJobs = true
      }
    })
    checked = true
    if (ranJobs) jobsAt = now.getTime()
  }

  const context = (db, url, fields, files) => {
    const now = clock()
    const user = currentUser(db)
    return { db, now, stamp: stamp(now), user, actor: actorOf(user), request: input(url.searchParams, fields, files) }
  }

  async function catalogueByMeaning(url, signal) {
    const run = work => store.run(db => work(context(db, url, {}, {})))
    const { query, books } = await run(ctx => ({ query: ctx.request.query('q', 300), books: circulating(ctx.db) }))
    let ids
    try {
      if (!search) throw new Error('no model')
      ids = await search(query, books, { store, signal })
    } catch (error) {
      if (error.name === 'AbortError') throw error
      console.warn('search by meaning is unavailable:', error.message)
      return run(keywordFallback)
    }
    return run(ctx => semanticPage(ctx, ids))
  }

  async function dispatch(path, { method, body, signal }) {
    const url = new URL(path, 'http://demo.invalid')
    const { fields, files } = await read(body)
    signal?.throwIfAborted()
    await prepare()
    if (method === 'GET' && url.pathname === '/api/catalogue' && url.searchParams.get('mode') === 'semantic'
      && (url.searchParams.get('q') ?? '').trim() !== '') {
      return catalogueByMeaning(url, signal)
    }
    return store.run(db => {
      const ctx = context(db, url, fields, files)
      const { handler, ids } = match(method, url.pathname, ctx.user)
      return handler(ctx, ...ids)
    })
  }

  return {
    store,

    /** Like fetch: resolves to the status and the JSON the server would send. */
    async send(path, { method = 'GET', body, signal } = {}) {
      try {
        const [status, data, message = ''] = await dispatch(path, { method, body, signal })
        signal?.throwIfAborted()
        return { status, payload: { message, data, errors: {} } }
      } catch (error) {
        if (error instanceof HttpError) return { status: error.status, payload: { message: error.message, errors: error.errors } }
        if (error?.name === 'AbortError') throw error
        console.error(error)
        const message = !indexedDB || ['SecurityError', 'InvalidStateError', 'UnknownError'].includes(error?.name)
          ? 'Trình duyệt này không cho lưu dữ liệu nên bản demo không chạy được.'
          : error?.name === 'QuotaExceededError' ? 'Bộ nhớ trình duyệt đã đầy. Hãy khôi phục dữ liệu demo hoặc giải phóng dung lượng.'
            : 'Hệ thống gặp lỗi, vui lòng thử lại.'
        return { status: 500, payload: { message, errors: {} } }
      }
    },

    /** Back to the data a new visitor sees. */
    async reset() {
      await store.run(db => reseed(db, clock()))
    },

    /** "updated" or "repaired" once, after the stored data had to be replaced. */
    takeNotice() {
      return store.run(db => {
        const notice = db.meta.notice ?? null
        if (notice) db.setMeta('notice', null)
        return notice
      })
    },
  }
}
