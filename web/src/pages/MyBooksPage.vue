<script setup>
import { onMounted, ref } from 'vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { formatDate, loanStatus } from '../lib/format'
import { request } from '../services/api'

const data = ref(null)
const loading = ref(true)
const error = ref('')
const pending = ref(null)
const busy = ref(false)
const feedback = ref(null)
let page = 1

async function load() {
  loading.value = !data.value
  error.value = ''
  try {
    data.value = await request(`/api/my-loans?page=${page}`)
  } catch (failure) {
    error.value = failure.message
  } finally {
    loading.value = false
  }
}
onMounted(load)
function go(next) {
  page = next
  load()
}

async function renew() {
  const loan = pending.value
  busy.value = true
  try {
    const result = await request(`/api/my-loans/${loan.id}/renew`, { method: 'POST' })
    feedback.value = { tone: 'success', text: `Đã gia hạn “${loan.book_name}” đến ${formatDate(result.due_on)}.` }
  } catch (failure) {
    feedback.value = { tone: 'error', text: failure.message }
  } finally {
    busy.value = false
    pending.value = null
    await load()
  }
}
const state = loan => loan.status === 'overdue' ? loanStatus(loan) : { text: loan.days_left === 0 ? 'Đến hạn hôm nay' : `Còn ${loan.days_left} ngày`, tone: 'ok' }
</script>

<template>
  <section>
    <h1>Sách của tôi</h1>
    <p v-if="feedback" class="alert" :class="`alert-${feedback.tone}`" role="status">{{ feedback.text }}</p>
    <StateBlock :loading="loading" :error="error" :empty="data && !data.open.length && !data.history.total" empty-text="Bạn chưa mượn sách nào." @retry="load">
      <template v-if="data">
        <dl class="figures">
          <div><dt>Đang mượn</dt><dd>{{ data.summary.open_count }} / {{ data.summary.max_books ?? '—' }}</dd><dd class="sub">{{ data.summary.type_label }}</dd></div>
          <div><dt>Quá hạn</dt><dd :class="{ 'text-danger': data.summary.overdue_count }">{{ data.summary.overdue_count }}</dd>
            <dd class="sub">{{ data.summary.overdue_count ? 'Hãy trả sách quá hạn để được mượn tiếp.' : 'Không có' }}</dd></div>
          <div><dt>Hạn trả gần nhất</dt><dd>{{ formatDate(data.summary.nearest_due) }}</dd></div>
        </dl>
        <h2>Đang mượn</h2>
        <p v-if="!data.open.length" class="state">Bạn không giữ cuốn sách nào.</p>
        <table v-else class="table">
          <thead><tr><th>Sách</th><th>Ngày mượn</th><th>Hạn trả</th><th>Đã gia hạn</th><th>Tình trạng</th><th>Thao tác</th></tr></thead>
          <tbody>
            <tr v-for="loan in data.open" :key="loan.id">
              <td data-label="Sách">{{ loan.book_name }}</td>
              <td data-label="Ngày mượn">{{ formatDate(loan.lent_on) }}</td>
              <td data-label="Hạn trả">{{ formatDate(loan.due_on) }}</td>
              <td data-label="Đã gia hạn">{{ loan.renewals }} / {{ loan.max_renewals }} lần</td>
              <td data-label="Tình trạng"><span class="tag" :class="`tag-${state(loan).tone}`">{{ state(loan).text }}</span></td>
              <td class="row-actions">
                <button v-if="loan.can_renew" type="button" class="btn btn-sm" @click="pending = loan; feedback = null">Gia hạn</button>
                <span v-else-if="loan.renewals >= loan.max_renewals" class="muted">Hết lượt gia hạn</span>
              </td>
            </tr>
          </tbody>
        </table>
        <h2>Lịch sử đã trả</h2>
        <p v-if="!data.history.total" class="state">Chưa có sách đã trả.</p>
        <template v-else>
          <table class="table">
            <thead><tr><th>Sách</th><th>Ngày mượn</th><th>Hạn trả</th><th>Ngày trả</th><th>Kết quả</th></tr></thead>
            <tbody>
              <tr v-for="loan in data.history.items" :key="loan.id">
                <td data-label="Sách">{{ loan.book_name }}</td>
                <td data-label="Ngày mượn">{{ formatDate(loan.lent_on) }}</td>
                <td data-label="Hạn trả">{{ formatDate(loan.due_on) }}</td>
                <td data-label="Ngày trả">{{ formatDate(loan.returned_on) }}</td>
                <td data-label="Kết quả"><span class="tag" :class="loan.late_days ? 'tag-warn' : 'tag-muted'">{{ loan.late_days ? `Trả muộn ${loan.late_days} ngày` : 'Đúng hạn' }}</span></td>
              </tr>
            </tbody>
          </table>
          <Pager :data="data.history" :sizes="false" @page="go" />
        </template>
      </template>
    </StateBlock>
    <ConfirmDialog v-if="pending" title="Gia hạn sách" confirm-label="Gia hạn" :busy="busy" @confirm="renew" @cancel="pending = null">
      <p>Gia hạn “{{ pending.book_name }}” đến {{ formatDate(pending.renew_to) }}?</p>
    </ConfirmDialog>
  </section>
</template>
