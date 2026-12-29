import { reactive } from 'vue'

// Who is signed in, the CSRF token and the message carried to the next screen.
export const session = reactive({ user: null, csrf: '', ready: false, failed: false, notice: '' })

export function applySession(data) {
  session.user = data.user
  session.csrf = data.csrf
}
