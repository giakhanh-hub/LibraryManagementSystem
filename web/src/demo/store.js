// The demo's database: one IndexedDB store per table.
//
// Every request runs inside a single readwrite transaction over all stores: it reads the tables,
// runs the business rules on them without awaiting, and writes what changed. The browser runs such
// transactions one after another, also across tabs, so two tabs cannot lend the same copy.

export const TABLES = {
  staff: 'id', policies: 'member_type', settings: 'name', members: 'id', categories: 'id', books: 'id',
  copies: 'id', loans: 'id', reservations: 'id', notifications: 'id', copy_events: 'id', audit_log: 'id', requests: 'key',
}

// one step per version; add the next one here, never edit an old one
const MIGRATIONS = [
  database => {
    for (const [name, keyPath] of Object.entries(TABLES)) database.createObjectStore(name, { keyPath })
    database.createObjectStore('meta', { keyPath: 'key' })
    database.createObjectStore('vectors', { keyPath: 'hash' })
  },
]

class Tables {
  constructor(rows, meta) {
    this.rows = rows
    this.meta = meta
    this.changed = new Map()
    this.changedMeta = new Set()
    this.cleared = false
  }

  all(table) { return [...this.rows[table].values()] }
  find(table, test) {
    for (const row of this.rows[table].values()) if (test(row)) return row
    return undefined
  }
  where(table, test) { return this.all(table).filter(test) }
  get(table, key) { return this.rows[table].get(key) }

  touch(table, key) {
    if (!this.changed.has(table)) this.changed.set(table, new Set())
    this.changed.get(table).add(key)
  }

  put(table, row) {
    const key = row[TABLES[table]]
    this.rows[table].set(key, row)
    this.touch(table, key)
  }

  /** Ids are never reused, like AUTO_INCREMENT. */
  insert(table, row) {
    const sequences = this.meta.sequences ?? {}
    const id = (sequences[table] ?? Math.max(0, ...this.rows[table].keys())) + 1
    this.setMeta('sequences', { ...sequences, [table]: id })
    this.put(table, { id, ...row })
    return id
  }

  // a new object, so rows read earlier keep what they had
  update(table, key, changes) { this.put(table, { ...this.rows[table].get(key), ...changes }) }

  delete(table, key) {
    this.rows[table].delete(key)
    this.touch(table, key)
  }

  setMeta(key, value) {
    this.meta[key] = value
    this.changedMeta.add(key)
  }

  /** Empties every table; the session is kept unless the caller changes it. */
  clear() {
    for (const table of Object.keys(TABLES)) this.rows[table] = new Map()
    this.changed.clear()
    this.cleared = true
    this.setMeta('sequences', {})
  }

  flush(transaction) {
    if (!this.cleared && !this.changed.size && !this.changedMeta.size) return
    if (this.cleared) for (const table of Object.keys(TABLES)) transaction.objectStore(table).clear()
    for (const [table, keys] of this.changed) {
      const store = transaction.objectStore(table)
      for (const key of keys) {
        if (this.rows[table].has(key)) store.put(this.rows[table].get(key))
        else store.delete(key)
      }
    }
    this.meta.revision = (this.meta.revision ?? 0) + 1
    this.changedMeta.add('revision')
    const meta = transaction.objectStore('meta')
    for (const key of this.changedMeta) meta.put({ key, value: this.meta[key] })
  }
}

const promised = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export function createStore({ indexedDB, name = 'library-demo', migrations = MIGRATIONS }) {
  let connection
  let cache

  function open() {
    connection ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(name, migrations.length)
      request.onupgradeneeded = event => {
        for (const migrate of migrations.slice(event.oldVersion)) migrate(request.result, request.transaction)
      }
      request.onsuccess = () => {
        // a newer version of the site is open in another tab
        request.result.onversionchange = () => {
          request.result.close()
          connection = undefined
          cache = undefined
        }
        resolve(request.result)
      }
      request.onerror = () => {
        connection = undefined
        reject(request.error)
      }
    })
    return connection
  }

  /** work(tables) must be synchronous. Throwing rolls everything back. */
  async function run(work) {
    const database = await open()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction([...Object.keys(TABLES), 'meta'], 'readwrite')
      let outcome
      let failure
      transaction.oncomplete = () => resolve(outcome)
      transaction.onabort = () => {
        cache = undefined
        reject(failure ?? transaction.error)
      }

      function execute(meta, rows) {
        try {
          const tables = new Tables(rows, meta)
          // a copy, so the screens cannot change what is kept in memory
          outcome = structuredClone(work(tables))
          tables.flush(transaction)
          cache = { revision: tables.meta.revision, rows: tables.rows }
        } catch (error) {
          failure = error
          cache = undefined
          transaction.abort()
        }
      }

      const head = transaction.objectStore('meta').getAll()
      head.onsuccess = () => {
        const meta = Object.fromEntries(head.result.map(row => [row.key, row.value]))
        // nothing was written since the last read, in this tab or another one
        if (cache && meta.revision !== undefined && cache.revision === meta.revision) return execute(meta, cache.rows)
        const rows = {}
        let waiting = Object.keys(TABLES).length
        for (const [table, keyPath] of Object.entries(TABLES)) {
          const all = transaction.objectStore(table).getAll()
          all.onsuccess = () => {
            rows[table] = new Map(all.result.map(row => [row[keyPath], row]))
            if (--waiting === 0) execute(meta, rows)
          }
        }
      }
    })
  }

  /** Embedding vectors live outside the request transactions. */
  async function vectors(entries) {
    const database = await open()
    const transaction = database.transaction('vectors', entries ? 'readwrite' : 'readonly')
    const store = transaction.objectStore('vectors')
    if (!entries) return new Map((await promised(store.getAll())).map(row => [row.hash, row.vector]))
    for (const [hash, vector] of entries) store.put({ hash, vector })
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
    })
  }

  async function close() {
    if (connection) (await connection).close()
    connection = undefined
    cache = undefined
  }

  return { run, vectors, close }
}
