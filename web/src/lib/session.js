import { reactive } from 'vue'

export const session = reactive({ user: null, csrf: '', ready: false, failed: false, notice: '', unread: 0, demo: null })

export function applySession(data) {
  session.user = data.user
  session.csrf = data.csrf
  session.demo = data.demo ?? null
}
