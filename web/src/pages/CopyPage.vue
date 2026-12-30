<script setup>
import { onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import Barcode from '../components/Barcode.vue'
import StateBlock from '../components/StateBlock.vue'
import { CONDITIONS, COPY_STATES, formatDate, formatDateTime, loanStatus, readerName } from '../lib/format'
import { toast } from '../lib/toast'
import { request } from '../services/api'

const SERVICES = { in_service: 'Đang lưu thông', maintenance: 'Bảo trì', lost: 'Mất', withdrawn: 'Ngừng lưu thông' }

const id = useRoute().params.id
const copy = ref(null)
const loading = ref(true)
const error = ref('')
const label = reactive({ barcode: '', shelf: '', note: '' })
const status = reactive({ service: '', condition: '', reason: '' })
const errors = ref({})
const failure = ref('')
const busy = ref(false)

async function load() {
  error.value = ''
  try {
    copy.value = await request(`/api/copies/${id}`)
    Object.assign(label, { barcode: copy.value.barcode, shelf: copy.value.shelf ?? '', note: copy.value.note ?? '' })
    Object.assign(status, { service: copy.value.service, condition: copy.value.condition, reason: '' })
  } catch (refusal) {
    error.value = refusal.message
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function send(path, body) {
  busy.value = true
  errors.value = {}
  failure.value = ''
  try {
    await request(path, { method: 'POST', body })
    toast('Đã lưu.')
    await load()
  } catch (refusal) {
    errors.value = refusal.errors ?? {}
    failure.value = refusal.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section>
    <StateBlock :loading="loading" :error="error" @retry="load">
      <template v-if="copy">
        <div class="page-head"><h1>{{ copy.book_name }} <span class="shelf">{{ copy.copy_code }}</span></h1></div>
        <p class="copy-line">
          <span class="tag" :class="`tag-${COPY_STATES[copy.state][1]}`">{{ COPY_STATES[copy.state][0] }}</span>
          <span class="muted">{{ CONDITIONS[copy.condition] }}, nhập {{ formatDate(copy.acquired_on) }}</span>
          <RouterLink :to="{ name: 'copies', query: { book_id: copy.book_id } }">Các bản cùng đầu sách</RouterLink>
        </p>
        <p v-if="failure" class="alert alert-error" role="alert">{{ failure }}</p>
        <div class="columns">
          <form class="panel" novalidate @submit.prevent="send(`/api/copies/${id}`, label)">
            <h2>Nhãn và vị trí</h2>
            <Barcode :value="copy.barcode" />
            <div class="group"><label for="barcode">Mã vạch</label><input id="barcode" v-model="label.barcode" class="input" maxlength="32" :aria-invalid="!!errors.barcode" />
              <p v-if="errors.barcode" class="field-error">{{ errors.barcode }}</p></div>
            <div class="group"><label for="shelf">Vị trí kệ</label><input id="shelf" v-model="label.shelf" class="input" maxlength="20" /></div>
            <div class="group"><label for="note">Ghi chú</label><textarea id="note" v-model="label.note" class="input" rows="2" maxlength="500"></textarea></div>
            <div class="actions">
              <RouterLink class="btn" :to="{ name: 'labels', query: { copy_id: copy.id, book_id: copy.book_id } }">In nhãn</RouterLink>
              <button type="submit" class="btn btn-primary" :disabled="busy">Lưu</button>
            </div>
          </form>
          <form class="panel" novalidate @submit.prevent="send(`/api/copies/${id}/status`, status)">
            <h2>Tình trạng</h2>
            <p v-if="copy.state === 'on_loan'" class="muted">Đang cho mượn. Hư hỏng hoặc mất được ghi ở màn hình trả sách.</p>
            <template v-else>
              <div class="group"><label for="service">Lưu thông</label>
                <select id="service" v-model="status.service" class="input"><option v-for="(text, value) in SERVICES" :key="value" :value="value">{{ text }}</option></select></div>
              <div class="group"><label for="condition">Tình trạng vật lý</label>
                <select id="condition" v-model="status.condition" class="input" :aria-invalid="!!errors.condition"><option v-for="(text, value) in CONDITIONS" :key="value" :value="value">{{ text }}</option></select>
                <p v-if="errors.condition" class="field-error">{{ errors.condition }}</p></div>
              <div class="group"><label for="reason">Lý do</label><input id="reason" v-model="status.reason" class="input" maxlength="500" :aria-invalid="!!errors.reason" />
                <p v-if="errors.reason" class="field-error">{{ errors.reason }}</p></div>
              <div class="actions"><button type="submit" class="btn btn-primary" :disabled="busy">Cập nhật tình trạng</button></div>
            </template>
          </form>
        </div>
        <h2>Lịch sử tình trạng</h2>
        <p v-if="!copy.events.length" class="state">Chưa có thay đổi nào.</p>
        <div v-else class="table-wrap"><table class="table">
          <thead><tr><th>Thời điểm</th><th>Trước</th><th>Sau</th><th>Lý do</th><th>Người ghi</th></tr></thead>
          <tbody>
            <tr v-for="(event, index) in copy.events" :key="index">
              <td data-label="Thời điểm" class="nowrap">{{ formatDateTime(event.happened_at) }}</td>
              <td data-label="Trước">{{ SERVICES[event.service_before] }}, {{ CONDITIONS[event.condition_before].toLowerCase() }}</td>
              <td data-label="Sau">{{ SERVICES[event.service_after] }}, {{ CONDITIONS[event.condition_after].toLowerCase() }}</td>
              <td data-label="Lý do">{{ event.reason || '—' }}</td>
              <td data-label="Người ghi">{{ event.staff }}</td>
            </tr>
          </tbody>
        </table></div>
        <h2>Lịch sử mượn của bản này</h2>
        <p v-if="!copy.loans.length" class="state">Bản này chưa được mượn.</p>
        <div v-else class="table-wrap"><table class="table">
          <thead><tr><th>Bạn đọc</th><th>Ngày mượn</th><th>Hạn trả</th><th>Ngày trả</th><th>Tình trạng</th></tr></thead>
          <tbody>
            <tr v-for="loan in copy.loans" :key="loan.id">
              <td data-label="Bạn đọc" data-lead>{{ readerName(loan) }}</td>
              <td data-label="Ngày mượn">{{ formatDate(loan.lent_on) }}</td>
              <td data-label="Hạn trả">{{ formatDate(loan.due_on) }}</td>
              <td data-label="Ngày trả">{{ formatDate(loan.returned_on) }}</td>
              <td data-label="Tình trạng"><span class="tag" :class="`tag-${loanStatus(loan).tone}`">{{ loanStatus(loan).text }}</span></td>
            </tr>
          </tbody>
        </table></div>
      </template>
    </StateBlock>
  </section>
</template>
