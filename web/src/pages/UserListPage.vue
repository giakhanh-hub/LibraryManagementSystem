<script setup>
import { ref } from 'vue'
import Avatar from '../components/Avatar.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import Thumb from '../components/Thumb.vue'
import { READER_TYPES, USER_STATUSES } from '../lib/format'
import { useList } from '../lib/useList'
import { assetUrl, request } from '../services/api'

const { filters, data, loading, error, reload, search, setPage, setLimit } = useList('/api/members', { type: '', status: '', q: '', reset: false })
const pending = ref(null)
const busy = ref(false)
const feedback = ref(null)

const ACTIONS = {
  lock: { title: 'Khóa tài khoản', label: 'Khóa', danger: true, text: u => `Bạn có chắc chắn muốn khóa tài khoản ${u.email}?` },
  unlock: { title: 'Mở khóa tài khoản', label: 'Mở khóa', text: u => `Mở khóa tài khoản ${u.email}?` },
  reset: { title: 'Cấp lại mật khẩu', label: 'Cấp lại', text: u => `Cấp lại mật khẩu cho ${u.email}? Người dùng sẽ nhận liên kết đặt lại mật khẩu qua email.` },
  delete: { title: 'Xóa tài khoản', label: 'Xóa', danger: true, text: u => `Bạn có chắc chắn muốn xóa tài khoản ${u.email}?` },
}
function ask(action, user) {
  feedback.value = null
  pending.value = { action, user, ...ACTIONS[action] }
}

async function run() {
  const { action, user } = pending.value
  busy.value = true
  try {
    if (action === 'delete') {
      await request(`/api/members/${user.id}`, { method: 'DELETE' })
    } else {
      await request(`/api/members/${user.id}/${action === 'reset' ? 'reset-password' : action}`, { method: 'POST' })
    }
    feedback.value = { tone: 'success', text: {
      lock: `Đã khóa tài khoản ${user.email}.`, unlock: `Đã mở khóa tài khoản ${user.email}.`,
      reset: `Đã gửi liên kết đặt lại mật khẩu tới ${user.email}.`, delete: `Đã xóa tài khoản ${user.email}.`,
    }[action] }
  } catch (failure) {
    feedback.value = { tone: 'error', text: failure.message }
  } finally {
    busy.value = false
    pending.value = null
    await reload()
  }
}
</script>

<template>
  <section>
    <div class="page-head"><h1>Người dùng</h1><RouterLink class="btn btn-primary" to="/ban-doc/them">Thêm người dùng</RouterLink></div>
    <form class="filters" @submit.prevent="search">
      <label>Phân loại
        <select v-model="filters.type" name="type" class="input">
          <option value="">Tất cả</option>
          <option v-for="(label, value) in READER_TYPES" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <label>Trạng thái
        <select v-model="filters.status" name="status" class="input">
          <option value="">Tất cả</option>
          <option v-for="(label, value) in USER_STATUSES" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <label>Từ khóa<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Tên, email, mã, mô tả" /></label>
      <label class="check"><input v-model="filters.reset" type="checkbox" /> Đang yêu cầu cấp lại mật khẩu</label>
      <button type="submit" class="btn">Tìm kiếm</button>
    </form>
    <p v-if="feedback" class="alert" :class="`alert-${feedback.tone}`" role="status">{{ feedback.text }}</p>
    <StateBlock :loading="loading" :error="error" :empty="data?.total === 0" @retry="reload">
      <template v-if="data">
        <p class="count">Số người dùng tìm thấy: <strong>{{ data.total }}</strong></p>
        <table class="table">
          <thead><tr><th>STT</th><th>Ảnh</th><th>Mã</th><th>Tên người dùng</th><th>Email</th><th>Phân loại</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>
            <tr v-for="(user, index) in data.items" :key="user.id">
              <td data-label="STT">{{ (data.page - 1) * data.limit + index + 1 }}</td>
              <td data-label="Ảnh"><Thumb v-if="user.avatar" :src="assetUrl('avatar', user.avatar)" :alt="`Ảnh ${user.name}`" /><Avatar v-else :name="user.name" /></td>
              <td data-label="Mã" class="nowrap">{{ user.member_code || '(chưa cấp)' }}
                <small class="sub mono">{{ user.card }}</small></td>
              <td data-label="Tên người dùng">{{ user.name }}</td>
              <td data-label="Email" class="email">{{ user.email }}</td>
              <td data-label="Phân loại" class="nowrap">{{ READER_TYPES[user.type] }}</td>
              <td data-label="Trạng thái"><span class="tag" :class="{ pending: 'tag-muted', active: 'tag-ok', locked: 'tag-danger' }[user.status]">{{ USER_STATUSES[user.status] }}</span></td>
              <td class="row-actions">
                <RouterLink class="btn btn-sm" :to="`/ban-doc/${user.id}/sua`">Sửa</RouterLink>
                <RouterLink v-if="user.status === 'active'" class="btn btn-sm" :to="{ name: 'labels', query: { member_id: user.id } }">In thẻ</RouterLink>
                <button v-if="user.reset_requested" type="button" class="btn btn-sm" @click="ask('reset', user)">Reset mật khẩu</button>
                <button v-if="user.status === 'active'" type="button" class="btn btn-sm" @click="ask('lock', user)">Khóa</button>
                <button v-if="user.status === 'locked'" type="button" class="btn btn-sm" @click="ask('unlock', user)">Mở khóa</button>
                <button type="button" class="btn btn-sm btn-quiet-danger" @click="ask('delete', user)">Xóa</button>
              </td>
            </tr>
          </tbody>
        </table>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    <ConfirmDialog v-if="pending" :title="pending.title" :confirm-label="pending.label" :danger="pending.danger" :busy="busy" @confirm="run" @cancel="pending = null">
      <p>{{ pending.text(pending.user) }}</p>
    </ConfirmDialog>
  </section>
</template>
