export const READER_TYPES = { teacher: 'Giáo viên', student: 'Sinh viên' }
export const USER_STATUSES = { pending: 'Chưa kích hoạt', active: 'Hoạt động', locked: 'Bị khóa' }

export function formatDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '')
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '—'
}

export function loanStatus(loan) {
  if (loan.status === 'overdue') return { text: `Quá hạn ${loan.late_days} ngày`, tone: 'danger' }
  if (loan.status === 'returned_late') return { text: `Trả muộn ${loan.late_days} ngày`, tone: 'warn' }
  if (loan.status === 'returned') return { text: 'Đã trả', tone: 'muted' }
  return { text: 'Đang mượn', tone: 'ok' }
}

export const readerName = item => `${item.member_code || 'Chưa cấp mã'} – ${item.name ?? item.reader_name}`
