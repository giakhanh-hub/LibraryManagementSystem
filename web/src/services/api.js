import { applySession, session } from '../lib/session'

// empty in dev, Vite proxies /api
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

/** The browser demo answers the requests itself; see src/demo. */
export const DEMO_BUILD = import.meta.env.VITE_APP_MODE === 'demo'

export const SESSION_PATH = '/api/session'
export const apiUrl = path => BASE + path
export function assetUrl(folder, name) {
  if (!name) return ''
  if (!DEMO_BUILD) return `${BASE}/files/${folder}/${name}`
  // pictures chosen by the visitor are kept as data URLs; the seeded covers ship with the site
  return name.startsWith('data:') ? name : folder === 'cover' ? `${import.meta.env.BASE_URL}demo-covers/${name}` : ''
}

export function query(values) {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(values)) {
    if (Array.isArray(value)) value.forEach(item => params.append(`${name}[]`, item))
    else if (value === true) params.append(name, '1')
    else if (value !== '' && value !== false && value !== null && value !== undefined) params.append(name, value)
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export class ApiError extends Error {
  constructor(message, status, errors = {}) {
    super(message)
    this.status = status
    this.errors = errors
  }
}

async function fetchJson(path, { method, body, signal }) {
  const headers = {}
  if (method !== 'GET') headers['X-CSRF-Token'] = session.csrf
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(body)
  }
  try {
    const response = await fetch(BASE + path, { method, headers, body, signal, credentials: 'include' })
    return { status: response.status, payload: await response.json() }
  } catch (failure) {
    if (failure.name === 'AbortError') throw failure
    throw new ApiError('Không kết nối được tới máy chủ.', 0)
  }
}

export async function request(path, { method = 'GET', body, signal } = {}) {
  const { status, payload } = DEMO_BUILD
    ? await (await import('@demo')).send(path, { method, body, signal })
    : await fetchJson(path, { method, body, signal })
  if (status >= 200 && status < 300) return payload.data
  // signed out elsewhere or account locked
  if (status === 401 && path !== SESSION_PATH && session.user) {
    session.user = null
    session.notice = payload.message
    await loadSession()
    window.location.hash = '#/dang-nhap'
  }
  throw new ApiError(payload.message, status, payload.errors)
}

/** Saves a file the demo made, where the full stack offers a plain link. */
export async function download(path) {
  const { download: [name, type, content] } = await request(path)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export async function loadSession() {
  applySession(await request(SESSION_PATH))
}
