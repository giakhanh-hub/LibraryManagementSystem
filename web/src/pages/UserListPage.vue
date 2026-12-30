<script setup>
import { IdCard, Lock, LockOpen, Pencil, Plus, Trash2 } from '@lucide/vue'
import { ref } from 'vue'
import Avatar from '../components/Avatar.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import FilterForm from '../components/FilterForm.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { READER_TYPES, USER_STATUSES } from '../lib/format'
import { useList } from '../lib/useList'
import { toast } from '../lib/toast'
import { assetUrl, request } from '../services/api'

const { filters, data, loading, error, reload, search, setPage, setLimit, refreshing, filtered, clear } = useList('/api/members', { type: '', status: '', q: '', reset: false })
const pending = ref(null)
const busy = ref(false)

const ACTIONS = {
  lock: { title: 'Khóa tài khoản', label: 'Khóa', danger: true, text: u => `Khóa tài khoản ${u.email}? Người này sẽ bị đăng xuất ngay và không đăng nhập lại được cho đến khi mở khóa.` },
  unlock: { title: 'Mở khóa tài khoản', label: 'Mở khóa', text: u => `Mở khóa tài khoản ${u.email}?` },
  reset: { title: 'Cấp lại mật khẩu', label: 'Cấp lại', text: u => `Cấp lại mật khẩu cho ${u.email}? Người dùng sẽ nhận liên kết đặt lại mật khẩu qua email.` },
  delete: { title: 'Xóa tài khoản', label: 'Xóa', danger: true, text: u => `Xóa tài khoản ${u.email}? Không khôi phục được sau khi xóa.` },
}
function ask(action, user) {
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
    toast({
      lock: `Đã khóa tài khoản ${user.email}.`, unlock: `Đã mở khóa tài khoản ${user.email}.`,
      reset: `Đã gửi liên kết đặt lại mật khẩu tới ${user.email}.`, delete: `Đã xóa tài khoản ${user.email}.`,
    }[action])
  } catch (failure) {
    toast(failure.message, 'error')
  } finally {
    busy.value = false
    pending.value = null
    await reload()
  }
}
</script>

<template>
  <section>
    <div class="page-head"><h1>Người dùng</h1><RouterLink class="btn btn-primary" to="/ban-doc/them"><Plus :size="16" :stroke-width="1.75" aria-hidden="true" />Thêm người dùng</RouterLink></div>
    <FilterForm :filtered="filtered" @submit="search">
      <label class="grow">Từ khóa<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Tên, email, mã, mô tả" /></label>
      <label>Phân loại
        <select v-model="filters.type" name="type" class="input" @change="search">
          <option value="">Tất cả</option>
          <option v-for="(label, value) in READER_TYPES" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <label>Trạng thái
        <select v-model="filters.status" name="status" class="input" @change="search">
          <option value="">Tất cả</option>
          <option v-for="(label, value) in USER_STATUSES" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <label class="check"><input v-model="filters.reset" type="checkbox" @change="search" /> Đang yêu cầu cấp lại mật khẩu</label>
      <button type="submit" class="btn">Tìm kiếm</button>
      <button v-if="filtered" type="button" class="link" @click="clear">Bỏ lọc</button>
    </FilterForm>
    <StateBlock :loading="loading" :refreshing="refreshing" :error="error" :empty="data?.total === 0" @retry="reload">
      <template v-if="data">
        <p class="count">Số người dùng tìm thấy: <strong>{{ data.total }}</strong></p>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Tên người dùng</th><th>Mã</th><th>Phân loại</th><th>Trạng thái</th><th class="row-actions"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            <tr v-for="user in data.items" :key="user.id">
              <td data-label="Tên người dùng" data-lead><div class="with-cover"><Avatar :src="assetUrl('avatar', user.avatar)" :name="user.name" /><div>{{ user.name }}<small class="sub">{{ user.email }}</small></div></div></td>
              <td data-label="Mã" class="nowrap">{{ user.member_code || 'Chưa cấp' }}<small class="sub">Thẻ {{ user.card }}</small></td>
              <td data-label="Phân loại" class="nowrap">{{ READER_TYPES[user.type] }}</td>
              <td data-label="Trạng thái"><span class="tag" :class="{ active: 'tag-ok', locked: 'tag-danger' }[user.status]">{{ USER_STATUSES[user.status] }}</span></td>
              <td class="row-actions">
                <button v-if="user.reset_requested" type="button" class="btn btn-sm" @click="ask('reset', user)">Reset mật khẩu</button>
                <RouterLink v-if="user.status === 'active'" class="btn-icon" :to="{ name: 'labels', query: { member_id: user.id } }" aria-label="In thẻ" v-tip="'In thẻ'"><IdCard :size="16" :stroke-width="1.75" aria-hidden="true" /></RouterLink>
                <RouterLink class="btn-icon" :to="`/ban-doc/${user.id}/sua`" aria-label="Sửa" v-tip="'Sửa'"><Pencil :size="16" :stroke-width="1.75" aria-hidden="true" /></RouterLink>
                <button v-if="user.status === 'active'" type="button" class="btn-icon" aria-label="Khóa" v-tip="'Khóa'" @click="ask('lock', user)"><Lock :size="16" :stroke-width="1.75" aria-hidden="true" /></button>
                <button v-if="user.status === 'locked'" type="button" class="btn-icon asks" aria-label="Mở khóa" v-tip="'Mở khóa'" @click="ask('unlock', user)"><LockOpen :size="16" :stroke-width="1.75" aria-hidden="true" /></button>
                <button type="button" class="btn-icon danger" aria-label="Xóa" v-tip="'Xóa'" @click="ask('delete', user)"><Trash2 :size="16" :stroke-width="1.75" aria-hidden="true" /></button>
              </td>
            </tr>
          </tbody>
        </table></div>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    <ConfirmDialog v-if="pending" :title="pending.title" :confirm-label="pending.label" :danger="pending.danger" :busy="busy" @confirm="run" @cancel="pending = null">
      <p>{{ pending.text(pending.user) }}</p>
    </ConfirmDialog>
  </section>
</template>
