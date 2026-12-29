export const READER_TYPES = { teacher: 'Giáo viên', student: 'Sinh viên' }
export const USER_STATUSES = { pending: 'Chưa kích hoạt', active: 'Hoạt động', locked: 'Bị khóa' }

export function formatDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '')
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '—'
}

export function loanStatus(loan) {
  if (loan.status === 'overdue') return { text: `Quá hạn ${loan.late_days} ngày`, tone: 'danger' }
  if (loan.status === 'returned_late') return { text: `Trả muộn ${loan.late_days} ngày`, tone: 'warn' }
  if (loan.status === 'lost') return { text: 'Báo mất', tone: 'danger' }
  if (loan.status === 'returned') return { text: 'Đã trả', tone: 'muted' }
  return { text: 'Đang mượn', tone: 'ok' }
}

export const readerName = item => `${item.member_code || 'Chưa cấp mã'} – ${item.name ?? item.reader_name}`

export const COPY_STATES = {
  available: ['Có sẵn', 'ok'], on_loan: ['Đang mượn', 'muted'], on_hold: ['Đang giữ', 'warn'],
  maintenance: ['Bảo trì', 'warn'], lost: ['Mất', 'danger'], withdrawn: ['Ngừng lưu thông', 'muted'],
}
export const CONDITIONS = { unknown: 'Chưa kiểm tra', good: 'Tốt', worn: 'Cũ', damaged: 'Hư hỏng' }
export const RESERVATION_STATES = {
  waiting: ['Đang chờ', 'muted'], ready: ['Chờ nhận', 'warn'], collected: ['Đã nhận', 'ok'],
  cancelled: ['Đã hủy', 'muted'], expired: ['Hết hạn', 'danger'],
}

export const formatDateTime = value => (value ? `${value.slice(11, 16)} ${formatDate(value)}` : '—')
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
export const addDays = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
