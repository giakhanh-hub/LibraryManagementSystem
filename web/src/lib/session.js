import { reactive } from 'vue'

export const session = reactive({ user: null, csrf: '', ready: false, failed: false, notice: '' })

export function applySession(data) {
  session.user = data.user
  session.csrf = data.csrf
}
