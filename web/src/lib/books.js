import { ref, watch } from 'vue'
import { request } from '../services/api'

// Loans, copies and reservations are listed without a cover, so it is looked up once per title.
const covers = new Map()
const queue = []
let running = 0

function next() {
  if (running >= 3 || !queue.length) return
  running++
  queue.shift()().finally(() => {
    running--
    next()
  })
}

export function coverOf(id) {
  if (!covers.has(id)) {
    covers.set(id, new Promise(done => {
      queue.push(() => request(`/api/catalogue/${id}`).then(book => done(book.cover ?? ''), () => {
        covers.delete(id)
        done('')
      }))
      next()
    }))
  }
  return covers.get(id)
}
export const forgetCover = id => covers.delete(id)

/** Loads the public record of a title whenever the id changes. */
export function useBook(id) {
  const book = ref(null)
  const error = ref('')
  let serial = 0
  async function load() {
    const mine = ++serial
    error.value = ''
    if (!id()) {
      book.value = null
      return
    }
    try {
      const found = await request(`/api/catalogue/${id()}`)
      if (mine === serial) book.value = found
    } catch (failure) {
      if (mine !== serial) return
      book.value = null
      error.value = failure.message
    }
  }
  watch(id, load, { immediate: true })
  return { book, error, reload: load }
}
