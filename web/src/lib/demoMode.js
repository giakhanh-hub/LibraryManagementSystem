// Controls of the browser demo. In the full-stack build session.demo never has `browser`.
import { ref } from 'vue'
import { loadSession, request, SESSION_PATH } from '../services/api'
import { applySession, session } from './session'
import { toast } from './toast'

/** Changes when the data or the account changed under the current screen, which then reloads it. */
export const epoch = ref(0)

export async function signInAs(role, router) {
  applySession(await request(SESSION_PATH, { method: 'POST', body: { login: session.demo[role], password: session.demo.password } }))
  session.notice = ''
  await router.push({ name: 'home' })
  epoch.value++
}

export async function resetDemo() {
  if (import.meta.env.VITE_APP_MODE !== 'demo') return
  await (await import('@demo')).reset()
  await loadSession()
  epoch.value++
  toast('Đã khôi phục dữ liệu demo.')
}

/** Once after start: says so if the stored demo data had to be replaced. */
export async function reportReplaced() {
  if (import.meta.env.VITE_APP_MODE !== 'demo') return
  const notice = await (await import('@demo')).takeNotice()
  if (notice) {
    toast(notice === 'updated' ? 'Bản demo có dữ liệu mới nên dữ liệu cũ trên trình duyệt đã được thay.'
      : 'Dữ liệu demo trên trình duyệt bị lỗi nên đã được khôi phục.', 'error')
  }
}
