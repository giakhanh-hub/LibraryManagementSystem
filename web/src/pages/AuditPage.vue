<script setup>
import FilterForm from '../components/FilterForm.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { formatDateTime } from '../lib/format'
import { useList } from '../lib/useList'

const { filters, data, loading, error, reload, search, setPage, refreshing, filtered, clear } = useList('/api/audit', { q: '', action: '', from: '', to: '' })

const GROUPS = { session: 'Đăng nhập', book: 'Sách', copy: 'Bản sao', category: 'Thể loại', member: 'Tài khoản', loan: 'Mượn trả', reservation: 'Đặt trước', policy: 'Quy định', report: 'Xuất báo cáo', account: 'Mật khẩu', staff: 'Thủ thư' }
const ACTIONS = {
  'session.sign_in': 'Đăng nhập', 'book.create': 'Thêm sách', 'book.update': 'Sửa sách', 'book.delete': 'Xóa sách',
  'copy.create': 'Thêm bản sao', 'copy.update': 'Sửa bản sao', 'copy.status': 'Đổi tình trạng bản sao',
  'category.create': 'Thêm thể loại', 'category.update': 'Sửa thể loại', 'category.delete': 'Xóa thể loại',
  'member.create': 'Thêm tài khoản', 'member.update': 'Sửa tài khoản', 'member.lock': 'Khóa tài khoản', 'member.unlock': 'Mở khóa tài khoản',
  'member.reset_password': 'Gửi liên kết đặt lại mật khẩu', 'account.password_reset': 'Đặt lại mật khẩu', 'member.delete': 'Xóa tài khoản',
  'loan.create': 'Cho mượn', 'loan.return': 'Nhận trả', 'loan.renew': 'Gia hạn',
  'reservation.create': 'Đặt trước', 'reservation.cancel': 'Hủy đặt trước', 'reservation.expire': 'Đặt trước hết hạn',
  'policy.update': 'Đổi quy định', 'report.export': 'Xuất báo cáo',
  'account.password_change': 'Đổi mật khẩu', 'staff.password': 'Đặt mật khẩu thủ thư',
}
const actor = row => row.actor_name ?? (row.actor_type === 'system' ? 'Hệ thống' : 'Khách')
</script>

<template>
  <section>
    <div class="page-head"><h1>Nhật ký hoạt động</h1></div>
    <FilterForm :filtered="filtered" @submit="search">
      <label class="grow">Người thực hiện hoặc chi tiết<input v-model="filters.q" name="q" class="input" maxlength="100" /></label>
      <label>Nhóm
        <select v-model="filters.action" name="action" class="input" @change="search">
          <option value="">Tất cả</option>
          <option v-for="(text, value) in GROUPS" :key="value" :value="value">{{ text }}</option>
        </select>
      </label>
      <label class="half">Từ ngày<input v-model="filters.from" name="from" type="date" class="input" /></label>
      <label class="half">Đến<input v-model="filters.to" name="to" type="date" class="input" /></label>
      <button type="submit" class="btn">Tìm kiếm</button>
      <button v-if="filtered" type="button" class="link" @click="clear">Bỏ lọc</button>
    </FilterForm>
    <StateBlock :loading="loading" :refreshing="refreshing" :error="error" :empty="data?.total === 0" @retry="reload">
      <template v-if="data">
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Thời điểm</th><th>Người thực hiện</th><th>Thao tác</th><th>Đối tượng</th><th>Kết quả</th><th>Chi tiết</th></tr></thead>
          <tbody>
            <tr v-for="row in data.items" :key="row.id">
              <td data-label="Thời điểm" class="nowrap">{{ formatDateTime(row.happened_at) }}</td>
              <td data-label="Người thực hiện">{{ actor(row) }}</td>
              <td data-label="Thao tác" data-lead>{{ ACTIONS[row.action] ?? row.action }}</td>
              <td data-label="Đối tượng" class="code">{{ row.target_type ? `${row.target_type} #${row.target_id}` : '—' }}</td>
              <td data-label="Kết quả"><span class="tag" :class="row.outcome === 'ok' ? '' : 'tag-danger'">{{ row.outcome === 'ok' ? 'Thành công' : 'Bị từ chối' }}</span></td>
              <td data-label="Chi tiết" class="break" :data-empty="!row.details">{{ row.details ?? '' }}</td>
            </tr>
          </tbody>
        </table></div>
        <Pager :data="data" :sizes="false" @page="setPage" />
      </template>
    </StateBlock>
  </section>
</template>
