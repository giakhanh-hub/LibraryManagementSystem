import { reactive } from 'vue'

export const toasts = reactive([])
let serial = 0

export function dismiss(id) {
  const index = toasts.findIndex(item => item.id === id)
  if (index >= 0) toasts.splice(index, 1)
}

/** Says what a click just did. A failure stays longer, since it needs reading. */
export function toast(text, tone = 'success') {
  const id = ++serial
  toasts.push({ id, text, tone })
  if (toasts.length > 3) toasts.shift()
  setTimeout(dismiss, tone === 'error' ? 9000 : 5000, id)
}
