// What a handler reads from a request, like api/src/Request.php and Page.php.
import { HttpError } from './errors.js'
import { length, positive } from './text.js'

export function input(query, body = {}, files = {}) {
  const scalar = value => (['string', 'number', 'boolean'].includes(typeof value) ? String(value === false ? '' : value === true ? 1 : value) : '')
  return {
    files,
    raw: key => body[key] ?? null,
    text: key => scalar(body[key]).trim(),
    // passwords are taken as typed
    secret: key => (typeof body[key] === 'string' ? body[key] : ''),
    query(key, limit = 100) {
      const value = query.get(key) ?? ''
      if (length(value) > limit) {
        throw new HttpError(422, 'Điều kiện tìm kiếm không hợp lệ.', { [key]: `Nhập tối đa ${limit} ký tự.` })
      }
      return value.trim()
    },
    param: key => query.get(key),
    choices: key => [...query.getAll(key), ...query.getAll(`${key}[]`)],
    number: key => positive(query.get(key)),
    /** ?check=1: validate only, do not save. */
    checkOnly() {
      const value = query.get('check')
      if (value === null) return false
      if (value !== '1') throw new HttpError(422, 'Yêu cầu không hợp lệ.', { check: 'Chỉ nhận giá trị 1.' })
      return true
    },
  }
}

/** One page of rows that are already filtered and sorted. */
export function page(request, rows, shape = row => row, limit = null) {
  const size = limit ?? (request.param('limit') === '20' ? 20 : 10)
  const total = rows.length
  const pages = Math.max(1, Math.ceil(total / size))
  const current = Math.max(1, Math.min(request.number('page') ?? 1, pages))
  return {
    items: rows.slice((current - 1) * size, current * size).map(shape), total, page: current, limit: size, total_pages: pages,
  }
}
