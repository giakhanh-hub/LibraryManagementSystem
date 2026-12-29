<script setup>
import { ref } from 'vue'
import BookCover from '../components/BookCover.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { RESERVATION_STATES, formatDateTime, readerName } from '../lib/format'
import { useList } from '../lib/useList'
import { request } from '../services/api'

const { filters, data, loading, error, reload, search, setPage, setLimit } = useList('/api/reservations', { q: '', state: 'active' })
const target = ref(null)
const busy = ref(false)
const feedback = ref(null)

async function cancel() {
  busy.value = true
  try {
    await request(`/api/reservations/${target.value.id}`, { method: 'DELETE' })
    feedback.value = { tone: 'success', text: `Đã hủy yêu cầu của ${target.value.reader_name}.` }
  } catch (failure) {
    feedback.value = { tone: 'error', text: failure.message }
  } finally {
    busy.value = false
    target.value = null
    await reload()
  }
}
</script>

<template>
  <section>
    <div class="page-head"><h1>Đặt trước</h1></div>
    <form class="filters" @submit.prevent="search">
      <label>Tìm<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Tên sách, tên hoặc mã bạn đọc" /></label>
      <label>Trạng thái
        <select v-model="filters.state" name="state" class="input" @change="search">
          <option value="active">Đang chờ và chờ nhận</option>
          <option v-for="(label, value) in RESERVATION_STATES" :key="value" :value="value">{{ label[0] }}</option>
        </select>
      </label>
      <button type="submit" class="btn">Tìm kiếm</button>
    </form>
    <p v-if="feedback" class="alert" :class="`alert-${feedback.tone}`" role="status">{{ feedback.text }}</p>
    <StateBlock :loading="loading" :error="error" :empty="data?.total === 0" empty-text="Không có yêu cầu đặt trước." @retry="reload">
      <template v-if="data">
        <p class="count">Số yêu cầu: <strong>{{ data.total }}</strong></p>
        <table class="table">
          <thead><tr><th>Sách</th><th>Bạn đọc</th><th>Đặt lúc</th><th>Trạng thái</th><th>Bản giữ</th><th>Thao tác</th></tr></thead>
          <tbody>
            <tr v-for="item in data.items" :key="item.id">
              <td data-label="Sách"><div class="with-cover"><BookCover class="small" :book-id="item.book_id" /><div>{{ item.book_name }}</div></div></td>
              <td data-label="Bạn đọc">{{ readerName(item) }}</td>
              <td data-label="Đặt lúc" class="nowrap">{{ formatDateTime(item.created_at) }}</td>
              <td data-label="Trạng thái">
                <span class="tag" :class="`tag-${RESERVATION_STATES[item.state][1]}`">{{ RESERVATION_STATES[item.state][0] }}<template v-if="item.position">, thứ {{ item.position }}</template></span>
                <small v-if="item.state === 'ready'" class="sub">đến {{ formatDateTime(item.expires_at) }}</small>
              </td>
              <td data-label="Bản giữ"><span v-if="item.state === 'ready'" class="spine">{{ item.copy_code }}</span><template v-else>—</template></td>
              <td class="row-actions">
                <button v-if="item.state === 'waiting' || item.state === 'ready'" type="button" class="btn btn-sm" @click="target = item; feedback = null">Hủy yêu cầu</button>
              </td>
            </tr>
          </tbody>
        </table>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    <ConfirmDialog v-if="target" title="Hủy đặt trước" confirm-label="Hủy yêu cầu" danger :busy="busy" @confirm="cancel" @cancel="target = null">
      <p>Hủy yêu cầu đặt “{{ target.book_name }}” của {{ target.reader_name }}?</p>
    </ConfirmDialog>
  </section>
</template>
