// Text, date and number helpers that follow what PHP and MariaDB do on the server.

/** Ignores case and accents, as the database collation does. */
export const loose = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
/** Also lets "d" match "đ", as Text::matching does. */
export const fold = value => loose(value).replaceAll('đ', 'd')

export const contains = (values, keyword) => {
  const wanted = fold(keyword)
  return values.some(value => value !== null && value !== undefined && fold(value).includes(wanted))
}
export const containsLoose = (values, keyword) => {
  const wanted = loose(keyword)
  return values.some(value => value !== null && value !== undefined && loose(value).includes(wanted))
}

const collator = new Intl.Collator('und', { sensitivity: 'base' })
// utf8mb4_unicode_ci ignores the other accents but puts "đ" after every "d"
const sortKey = value => loose(value).replaceAll('đ', 'd\uE000')
export const compare = (a, b) => (typeof a === 'number' ? a - b : collator.compare(sortKey(a), sortKey(b)))
/** ORDER BY: keys are functions, "-" in front of the pair means descending. */
export const by = (...keys) => (a, b) => {
  for (const key of keys) {
    const [read, direction] = Array.isArray(key) ? key : [key, 1]
    const x = read(a)
    const y = read(b)
    const result = x === y ? 0 : x === null ? -1 : y === null ? 1 : compare(x, y)
    if (result) return result * direction
  }
  return 0
}

export const length = value => [...value].length
export const max = (value, limit) => (length(value) > limit ? `Tối đa ${limit} ký tự.` : null)
export const required = (value, limit, label) => (value === '' ? `Chưa nhập ${label}.` : max(value, limit))

const EMAIL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/
export function email(value) {
  if (value === '') return 'Chưa nhập email.'
  return length(value) > 100 || !EMAIL.test(value) ? 'Địa chỉ email chưa đúng.' : null
}
export function password(value) {
  if (value === '') return 'Chưa nhập mật khẩu.'
  return /^(?=.*[A-Za-z])(?=.*\d).{8,32}$/su.test(value) ? null : 'Mật khẩu dài 8–32 ký tự, gồm cả chữ và số.'
}

export function validDate(value) {
  const part = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!part) return false
  const date = new Date(Date.UTC(+part[1], +part[2] - 1, +part[3]))
  return date.getUTCMonth() === +part[2] - 1 && date.getUTCDate() === +part[3]
}

/** A positive integer, or null. */
export const positive = value =>
  (Number.isInteger(value) || (typeof value === 'string' && /^\d+$/.test(value))) && Number(value) > 0 ? Number(value) : null
export const digits = value => /^\d+$/.test(value)

const two = number => String(number).padStart(2, '0')
/** Local calendar date of a Date. */
export const ymd = date => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
export const stamp = date => `${ymd(date)} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`

const utc = value => Date.UTC(+value.slice(0, 4), +value.slice(5, 7) - 1, +value.slice(8, 10))
export const addDays = (date, days) => new Date(utc(date) + days * 86400000).toISOString().slice(0, 10)
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / 86400000)

/** 31/12/2026 */
export const showDay = date => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
/** 14:05 31/12/2026 */
export const showTime = value => `${value.slice(11, 16)} ${showDay(value)}`
