import { applySession, session } from '../lib/session'

// empty in dev, Vite proxies /api
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

export const SESSION_PATH = '/api/session'
export const apiUrl = path => BASE + path
export const assetUrl = (folder, name) => (name ? `${BASE}/files/${folder}/${name}` : '')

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

export async function request(path, { method = 'GET', body, signal } = {}) {
  const headers = {}
  if (method !== 'GET') headers['X-CSRF-Token'] = session.csrf
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(body)
  }
  let response
  let payload
  try {
    response = await fetch(BASE + path, { method, headers, body, signal, credentials: 'include' })
    payload = await response.json()
  } catch (failure) {
    if (failure.name === 'AbortError') throw failure
    throw new ApiError('Không kết nối được tới máy chủ.', 0)
  }
  if (response.ok) return payload.data
  // signed out elsewhere or account locked
  if (response.status === 401 && path !== SESSION_PATH && session.user) {
    session.user = null
    session.notice = payload.message
    await loadSession()
    window.location.hash = '#/dang-nhap'
  }
  throw new ApiError(payload.message, response.status, payload.errors)
}

export async function loadSession() {
  applySession(await request(SESSION_PATH))
}
