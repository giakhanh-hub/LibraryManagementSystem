// Same shape as api/src/HttpError.php
export class HttpError extends Error {
  constructor(status, message, errors = {}) {
    super(message)
    this.status = status
    this.errors = errors
  }
}

export function check(errors, message = 'Vui lòng kiểm tra lại các ô được đánh dấu.') {
  const found = Object.fromEntries(Object.entries(errors).filter(([, value]) => value))
  if (Object.keys(found).length) throw new HttpError(422, message, found)
}
