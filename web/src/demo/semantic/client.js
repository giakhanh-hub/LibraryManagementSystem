// Search by meaning on the page's side: owns the worker, keeps the catalogue vectors and reports
// progress. Any failure is thrown, and the caller falls back to keyword search.
import { modelStatus } from '../../lib/modelStatus.js'
import { closest, hashText, passageText, queryText, THRESHOLD, VERSION } from './model.js'

// no sign of life for this long means the download or the model is stuck
const STALL = 45000

let worker
let known
let serial = 0
let watchdog
let heard = 0
const pending = new Map()

/** Why this browser should not try at all, or null. */
function unsuitable() {
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined' || !globalThis.crypto?.subtle) return 'unsupported browser'
  if (navigator.deviceMemory < 2) return 'not enough memory'
  if (navigator.connection?.saveData) return 'data saver is on'
  return null
}

function stop(reason) {
  worker?.terminate()
  worker = undefined
  clearInterval(watchdog)
  modelStatus.phase = 'idle'
  for (const { reject } of pending.values()) reject(new Error(reason))
  pending.clear()
}

function start() {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  worker.onerror = event => stop(event.message || 'the model could not start')
  worker.onmessage = ({ data }) => {
    heard = Date.now()
    if (data.type === 'download') {
      modelStatus.phase = 'download'
      modelStatus.percent = Math.floor(100 * data.received / data.total)
    } else if (data.type === 'prepare') {
      modelStatus.phase = 'prepare'
    } else if (data.type === 'embedded') {
      if (data.total > 1) {
        modelStatus.phase = 'index'
        modelStatus.percent = Math.floor(100 * data.done / data.total)
      }
    } else {
      const request = pending.get(data.id)
      pending.delete(data.id)
      if (!pending.size) clearInterval(watchdog)
      // a worker that failed once is replaced, so the next search tries again
      if (data.error) {
        request?.reject(new Error(data.error))
        stop(data.error)
      } else {
        modelStatus.phase = 'ready'
        request?.resolve(data.vectors)
      }
    }
  }
}

function embed(texts, signal) {
  signal?.throwIfAborted()
  if (!worker) start()
  if (!pending.size) {
    heard = Date.now()
    clearInterval(watchdog)
    watchdog = setInterval(() => { if (Date.now() - heard > STALL) stop('the model took too long') }, 5000)
  }
  return new Promise((resolve, reject) => {
    const id = ++serial
    pending.set(id, { resolve, reject })
    // the download goes on for the next search; only this one stops waiting
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    worker.postMessage({ id, texts })
  })
}

const decode = text => new Float32Array(Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer)

/** Shipped vectors first, then those computed earlier in this browser, then the model. */
async function passageVectors(books, store, signal) {
  const texts = books.map(passageText)
  const keys = await Promise.all(texts.map(async text => `${VERSION}|${await hashText(text)}`))
  if (!known) {
    const { default: shipped } = await import('./vectors.json')
    known = await store.vectors()
    if (shipped.version === VERSION) {
      for (const [hash, vector] of Object.entries(shipped.vectors)) known.set(`${VERSION}|${hash}`, decode(vector))
    }
  }
  const missing = keys.map((key, i) => [key, texts[i]]).filter(([key]) => !known.has(key))
  if (missing.length) {
    const vectors = await embed(missing.map(([, text]) => text), signal)
    const fresh = missing.map(([key], i) => [key, vectors[i]])
    for (const [key, vector] of fresh) known.set(key, vector)
    await store.vectors(fresh)
  }
  return keys.map(key => known.get(key))
}

export async function search(query, books, { store, signal }) {
  const reason = unsuitable()
  if (reason) throw new Error(reason)
  const [vector] = await embed([queryText(query)], signal)
  const passages = await passageVectors(books, store, signal)
  return closest(vector, books.map((book, i) => [book.id, passages[i]]), THRESHOLD)
}
