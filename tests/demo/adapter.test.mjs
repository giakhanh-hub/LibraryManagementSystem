// What only the browser demo has to get right: keeping data in IndexedDB, resetting it, several
// tabs, returning visitors and running without the server's helpers. No PHP or database needed:
//   node --test tests/demo/adapter.test.mjs
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PNG } from '../support.mjs'
import { IDBFactory, demo, demoBackend, demoClient, shippedSeed } from './helpers.mjs'

const { createBackend } = await demo('backend.js')
const seed = shippedSeed()

const day = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
const NOW = new Date(2026, 5, 15, 10, 0, 0)
const TODAY = '2026-06-15'

/** A browser: its storage outlives the page, its clock can be moved. */
function browser(options = {}) {
  const indexedDB = new IDBFactory()
  const clock = { now: NOW }
  const open = (more = {}) => {
    const backend = createBackend({ indexedDB, seed, clock: () => clock.now, ...options, ...more })
    return { backend, ...demoClient(backend) }
  }
  return { indexedDB, clock, open }
}

async function librarian(tab = browser().open()) {
  assert.equal((await tab.login('admin001')).status, 200)
  return tab
}

/** A reader without loans and two titles with a copy on the shelf. */
async function desk(admin) {
  const members = (await admin.get('/api/lending/members?q=sv')).data.items
  const member = members.find(m => m.open_count === 0 && m.overdue_count === 0)
  const copies = (await admin.get('/api/copies?state=available&limit=200')).data.items
  const titles = [...new Map(copies.map(c => [c.book_id, c])).values()]
  return { member, titles }
}
const lend = (who, member, copies, extra = {}) =>
  who.post('/api/loans', { member_id: member.id, copy_ids: copies.map(c => c.id), due_on: day(TODAY, 7), ...extra })
const unwrap = async answer => {
  const { status, data, message } = await answer
  assert.ok(status < 300, `${status} ${message}`)
  return data
}

describe('first visit', () => {
  test('the data is written once and every figure is computed from it', async () => {
    const admin = await librarian()
    const dashboard = await unwrap(admin.get('/api/dashboard'))
    const books = await unwrap(admin.get('/api/books?limit=20'))
    const copies = await unwrap(admin.get('/api/copies'))
    assert.equal(dashboard.titles, books.total)
    assert.equal(books.total, seed.tables.books.rows.length)
    assert.ok(copies.total >= dashboard.copies)
    assert.ok(dashboard.overdue > 0, 'the demo shows overdue loans whenever it is opened')
    assert.equal(dashboard.borrowed, (await unwrap(admin.get('/api/loans?status[]=borrowing&status[]=overdue'))).total)
  })

  test('nothing secret is shipped', () => {
    const text = JSON.stringify(seed)
    assert.ok(!/\$2y\$|password_hash|token/.test(text))
    for (const [, , , , email] of seed.tables.members.rows) assert.match(email, /@example\.com$/)
  })
})

describe('keeping data', () => {
  test('changes and the signed-in account survive closing the page', async () => {
    const machine = browser()
    const admin = await librarian(machine.open())
    const { member, titles } = await desk(admin)
    await unwrap(lend(admin, member, [titles[0]]))
    await admin.backend.store.close()

    const later = machine.open()
    assert.equal((await unwrap(later.get('/api/session'))).user.username, 'admin001')
    assert.equal((await unwrap(later.get(`/api/copies/${titles[0].id}`))).state, 'on_loan')
  })

  test('each browser has its own data', async () => {
    const one = await librarian(browser().open())
    const two = await librarian(browser().open())
    await unwrap(one.post('/api/categories', { code: 'RIENG', name: 'Chỉ có ở máy này', position: '99' }))
    assert.equal((await unwrap(two.get('/api/categories'))).total + 1, (await unwrap(one.get('/api/categories'))).total)
  })

  test('two tabs cannot lend the same copy', async () => {
    const machine = browser()
    const one = await librarian(machine.open())
    const two = machine.open()
    const { member, titles } = await desk(one)
    const other = (await unwrap(one.get('/api/lending/members?q=gv'))).items.find(m => m.open_count === 0 && m.overdue_count === 0)
    const answers = await Promise.all([lend(one, member, [titles[0]]), lend(two, other, [titles[0]])])
    assert.deepEqual(answers.map(a => a.status).sort(), [201, 422])
    const loans = (await unwrap(two.get(`/api/copies/${titles[0].id}`))).loans
    assert.equal(loans.filter(l => !l.returned_on).length, 1)
  })

  test('a request sent twice makes one loan', async () => {
    const admin = await librarian()
    const { member, titles } = await desk(admin)
    const request = { request_id: 'mot-lan-duy-nhat-0001' }
    const [first, second] = await Promise.all([lend(admin, member, [titles[0]], request), lend(admin, member, [titles[0]], request)])
    assert.equal(first.status, 201, first.message)
    assert.ok(second.status < 300, second.message)
    assert.equal((await unwrap(admin.get(`/api/lending/members/${member.id}`))).member.open_count, 1)
  })

  test('a failed change leaves nothing behind', async () => {
    const admin = await librarian()
    const { member, titles } = await desk(admin)
    const before = await unwrap(admin.get('/api/dashboard'))
    const answer = await lend(admin, member, [titles[0], titles[1], { id: 999999 }])
    assert.equal(answer.status, 422)
    assert.deepEqual(await unwrap(admin.get('/api/dashboard')), before)
  })

  test('reset brings back the data of a new visitor', async () => {
    const admin = await librarian()
    const fresh = await unwrap(admin.get('/api/dashboard'))
    const { member, titles } = await desk(admin)
    await unwrap(lend(admin, member, [titles[0]]))
    await admin.backend.reset()
    assert.deepEqual(await unwrap(admin.get('/api/dashboard')), fresh)
    assert.equal((await unwrap(admin.get(`/api/copies/${titles[0].id}`))).state, 'available')
  })
})

describe('a returning visitor', () => {
  test('after a few days loans have aged', async () => {
    const machine = browser()
    const admin = await librarian(machine.open())
    const { member, titles } = await desk(admin)
    await unwrap(lend(admin, member, [titles[0]]))
    machine.clock.now = new Date(2026, 5, 20, 10)
    const open = (await unwrap(admin.get(`/api/copies/${titles[0].id}`))).loans[0]
    assert.equal(open.due_on, day(TODAY, 7))
  })

  test('after months every date has moved on with them, so the library is still alive', async () => {
    const machine = browser()
    const admin = await librarian(machine.open())
    const before = await unwrap(admin.get('/api/dashboard'))
    const { member, titles } = await desk(admin)
    await unwrap(lend(admin, member, [titles[0]]))
    machine.clock.now = new Date(2026, 11, 15, 10)
    const later = await librarian(machine.open())
    const after = await unwrap(later.get('/api/dashboard'))
    assert.equal(after.overdue, before.overdue)
    const open = (await unwrap(later.get(`/api/copies/${titles[0].id}`))).loans[0]
    assert.equal(open.due_on, '2026-12-22', 'what the visitor did moved too')
  })

  test('an unclaimed hold expires when the page is opened again', async () => {
    const machine = browser()
    const admin = await librarian(machine.open())
    const ready = (await unwrap(admin.get('/api/reservations'))).items.filter(r => r.state === 'ready')
    assert.ok(ready.length > 0)
    machine.clock.now = new Date(2026, 5, 20, 10)
    const still = (await unwrap(admin.get('/api/reservations'))).items.map(r => r.id)
    for (const hold of ready) assert.ok(!still.includes(hold.id), `hold ${hold.id}`)
  })

  test('data made by an older version of the demo is replaced, and the page is told', async () => {
    const machine = browser()
    const old = machine.open()
    await librarian(old)
    await unwrap(old.post('/api/categories', { code: 'CU', name: 'Dữ liệu cũ', position: '99' }))
    await old.backend.store.close()
    const next = machine.open({ seed: { ...seed, version: seed.version + 1 } })
    assert.equal((await unwrap(next.get('/api/session'))).user.username, 'admin001', 'still signed in')
    assert.equal(await next.backend.takeNotice(), 'updated')
    assert.equal(await next.backend.takeNotice(), null)
    assert.equal((await unwrap(next.get('/api/categories'))).total, seed.tables.categories.rows.length)
  })

  test('damaged data is repaired instead of breaking the screens', async () => {
    const machine = browser()
    const admin = await librarian(machine.open())
    await admin.backend.store.run(db => db.delete('categories', 1))
    const later = await librarian(machine.open())
    assert.equal((await unwrap(later.get('/api/catalogue'))).total, seed.tables.books.rows.length)
    assert.equal(await later.backend.takeNotice(), 'repaired')
  })
})

describe('accounts', () => {
  test('two roles, and each only reaches its own screens', async () => {
    const tab = browser().open()
    assert.equal((await tab.get('/api/dashboard')).status, 401)
    await librarian(tab)
    assert.equal((await tab.get('/api/my-loans')).status, 403)
    await unwrap(tab.delete('/api/session'))
    await unwrap(tab.login('minh.anh@example.com'))
    assert.equal((await tab.get('/api/dashboard')).status, 403)
    assert.equal((await tab.get('/api/my-loans')).status, 200)
  })

  test('no real password is ever needed or kept', async () => {
    const tab = browser().open()
    assert.equal((await tab.login('admin001', 'mat-khau-that-cua-toi')).status, 401)
    await librarian(tab)
    const form = new FormData()
    for (const [name, value] of Object.entries({
      name: 'Người Mới', type: 'student', member_code: 'SV999', email: 'moi@example.com', password: 'mat-khau-go-vao-1', description: 'Mới',
    })) form.append(name, value)
    form.append('avatar', new Blob([PNG], { type: 'image/png' }), 'anh.png')
    await unwrap(tab.post('/api/members', form))
    const stored = await tab.backend.store.run(db => Object.fromEntries(['members', 'staff', 'audit_log'].map(t => [t, db.all(t)])))
    assert.ok(!/mat-khau/.test(JSON.stringify(stored)))
    for (const path of ['/api/register', '/api/password-requests', '/api/password-resets']) {
      assert.equal((await tab.post(path, {})).status, 403, path)
    }
  })

  test('unknown paths and methods answer like the server', async () => {
    const tab = await librarian()
    assert.equal((await tab.get('/api/khong-co')).status, 404)
    assert.equal((await tab.delete('/api/dashboard')).status, 405)
  })
})

describe('files', () => {
  test('a CSV export cannot smuggle a formula into a spreadsheet', async () => {
    const admin = await librarian()
    await unwrap(admin.post('/api/books', { category_id: '1', name: '=HYPERLINK("http://example.com")', author: '+1', quantity: '1', isbn: '' }))
    const [name, type, bytes] = (await admin.backend.send('/api/reports?name=catalogue&format=csv')).payload.data.download
    assert.match(name, /\.csv$/)
    assert.match(type, /^text\/csv/)
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
    assert.ok(text.startsWith('\uFEFF'), 'Excel reads it as UTF-8')
    assert.ok(text.includes(`"'=HYPERLINK(""http://example.com"")"`))
    assert.ok(text.includes("'+1"))
  })

  test('an XLSX export is a zip with the sheet inside', async () => {
    const admin = await librarian()
    const [name, , bytes] = (await admin.backend.send('/api/reports?name=reservations&format=xlsx')).payload.data.download
    assert.match(name, /\.xlsx$/)
    assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 3, 4])
    assert.ok(new TextDecoder().decode(bytes).includes('xl/worksheets/sheet1.xml'))
  })

  test('only real pictures are accepted as covers', async () => {
    const admin = await librarian()
    const data = new FormData()
    for (const [name, value] of Object.entries({ category_id: '1', name: 'Sách có bìa', author: 'A', quantity: '1', isbn: '' })) data.append(name, value)
    data.append('cover', new Blob(['<svg onload=alert(1)>'], { type: 'image/png' }), 'bia.png')
    const answer = await admin.post('/api/books', data)
    assert.equal(answer.status, 422)
    assert.ok(answer.errors.cover)
  })
})

describe('search by meaning', () => {
  const asked = []
  const byMeaning = async (query, books) => {
    asked.push({ query, books })
    return books.filter(b => /chi tiêu/i.test(b.title)).map(b => b.id)
  }
  const path = `/api/catalogue?mode=semantic&q=${encodeURIComponent('quản lý tiền')}`

  test('the model is given the catalogue as it is now, and its matches come first', async () => {
    asked.length = 0
    const admin = await librarian(demoBackendClient({ search: byMeaning }))
    await unwrap(admin.post('/api/books', { category_id: '1', name: 'Chi tiêu cho người mới đi làm', author: 'A', quantity: '1', isbn: '' }))
    const found = await unwrap(admin.get(path))
    assert.equal(found.search_mode, 'semantic')
    assert.ok(found.items.some(b => b.name === 'Chi tiêu cho người mới đi làm'), 'a book added a moment ago is searched too')
    assert.equal(asked.at(-1).query, 'quản lý tiền')
    assert.ok(asked.at(-1).books.every(b => ['title', 'author', 'category', 'keywords', 'summary'].every(k => typeof b[k] === 'string')))
  })

  test('without a working model the catalogue says so and searches by keyword', async () => {
    for (const search of [null, async () => { throw new Error('out of memory') }]) {
      const tab = demoBackendClient({ search })
      const found = await unwrap(tab.get(`/api/catalogue?mode=semantic&q=python`))
      assert.equal(found.search_mode, 'keyword')
      assert.ok(found.search_notice)
      assert.ok(found.total > 0)
    }
  })

  test('a search that was given up stays given up', async () => {
    const stop = new AbortController()
    const tab = demoBackendClient({ search: async () => { stop.abort(); throw stop.signal.reason } })
    await assert.rejects(tab.backend.send(path, { signal: stop.signal }), { name: 'AbortError' })
  })

  function demoBackendClient(options) {
    const backend = demoBackend(seed, { clock: () => NOW, ...options })
    return { backend, ...demoClient(backend) }
  }
})

describe('recommendations', () => {
  test('come from the books on the shelf now', async () => {
    const tab = browser().open()
    const [first] = (await unwrap(tab.get('/api/catalogue/1/similar'))).items
    assert.ok(first)
    await librarian(tab)
    const source = await unwrap(tab.get('/api/books/1'))
    const twin = await unwrap(tab.post('/api/books', {
      category_id: String(source.category_id), name: source.name, author: source.author, quantity: '1', isbn: '',
      description: source.description ?? '', keywords: source.keywords ?? '',
    }))
    assert.equal((await unwrap(tab.get('/api/catalogue/1/similar'))).items[0].id, twin.id)
  })
})
