<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Avatar from '../components/Avatar.vue'
import BookCover from '../components/BookCover.vue'
import BookSpine from '../components/BookSpine.vue'
import ScanInput from '../components/ScanInput.vue'
import { COPY_STATES, addDays, formatDate, formatDateTime, readerName, today } from '../lib/format'
import { query, request } from '../services/api'

const NOTE_LIMIT = 500
// crypto.randomUUID is missing over plain HTTP on a local network, getRandomValues is not
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
const route = useRoute()
const router = useRouter()

const member = ref(null)
const basket = ref([])
const dueOn = ref('')
const note = ref('')
const slip = ref(null)
const message = ref('')
const errors = ref({})
const busy = ref(false)
const search = ref('')
const matches = ref([])
const scanner = ref(null)
let sent = { content: '', id: '' }
let serial = 0
let timer

const latestDue = computed(() => (member.value?.loan_days ? addDays(today(), member.value.loan_days) : ''))
const left = computed(() => (member.value ? member.value.max_books - member.value.open_count - basket.value.length : 0))
const warning = computed(() => {
  const m = member.value
  if (!m) return ''
  if (m.state !== 'active') return 'Tài khoản đang không hoạt động.'
  if (m.overdue_count) return `Còn ${m.overdue_count} cuốn quá hạn, cần trả trước.`
  if (m.open_count >= m.max_books) return `Đã giữ đủ ${m.max_books} cuốn.`
  return ''
})

watch(search, value => {
  clearTimeout(timer)
  const mine = ++serial
  if (!value.trim()) {
    matches.value = []
    return
  }
  timer = setTimeout(async () => {
    try {
      const data = await request(`/api/lending/members${query({ q: value.trim() })}`)
      if (mine === serial) matches.value = data.items
    } catch (failure) {
      if (mine === serial) message.value = failure.message
    }
  }, 250)
})

function choose(value) {
  member.value = value
  dueOn.value = latestDue.value
  search.value = ''
  matches.value = []
  errors.value = {}
  message.value = ''
  scanner.value?.focus()
}
function add(copy) {
  if (basket.value.some(item => item.id === copy.id)) {
    message.value = `Bản ${copy.copy_code} đã có trong danh sách.`
  } else if (!['available', 'on_hold'].includes(copy.state)) {
    message.value = `Bản ${copy.copy_code} không cho mượn được: ${COPY_STATES[copy.state][0].toLowerCase()}.`
  } else {
    basket.value.push(copy)
    errors.value = {}
    message.value = ''
  }
}
async function scan(code) {
  message.value = ''
  try {
    const found = await request(`/api/scan${query({ code, expect: member.value ? '' : 'member' })}`)
    if (found.kind === 'member') {
      if (basket.value.length && member.value?.id !== found.member.id) basket.value = []
      choose(found.member)
    } else if (found.kind === 'copy') add(found.copy)
    else message.value = 'Đây là mã ISBN của đầu sách. Hãy quét mã dán trên từng cuốn.'
  } catch (failure) {
    message.value = failure.message
  }
}

async function save() {
  if (busy.value) return
  busy.value = true
  errors.value = {}
  message.value = ''
  try {
    const body = { member_id: member.value.id, copy_ids: basket.value.map(c => c.id), due_on: dueOn.value, note: note.value }
    // an identical resend keeps its id, so a lost answer never lends twice;
    // a changed slip needs a new one, or the server answers with the old slip
    const content = JSON.stringify(body)
    if (content !== sent.content) sent = { content, id: newId() }
    slip.value = await request('/api/loans', { method: 'POST', body: { ...body, request_id: sent.id } })
  } catch (failure) {
    errors.value = failure.errors ?? {}
    message.value = failure.message
  } finally {
    busy.value = false
  }
}
function restart() {
  member.value = null
  basket.value = []
  dueOn.value = ''
  note.value = ''
  slip.value = null
  errors.value = {}
  message.value = ''
  sent = { content: '', id: '' }
}
const print = () => window.print()
const weekday = date => new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', weekday: 'long' }).format(new Date(date))

// a card read in the top bar arrives as ?reader=
watch(() => route.query.reader, code => {
  if (!code) return
  router.replace({ query: {} })
  if (slip.value) restart()
  scan(String(code))
}, { immediate: true })
</script>

<template>
  <section v-if="slip" class="slip-page">
      <div class="page-head"><h1>Mượn sách</h1></div>
      <p class="alert alert-success no-print" role="status">Đã cho {{ slip.reader_name }} mượn {{ slip.items.length }} cuốn.</p>
      <div class="panel slip">
        <div class="big-date"><p>Phiếu mượn, trả trước</p><strong>{{ formatDate(slip.due_on).slice(0, 5) }}</strong><p>{{ weekday(slip.due_on) }}, {{ slip.due_on.slice(0, 4) }}</p></div>
        <p>{{ readerName(slip) }} ({{ slip.type_label }})<br />Ngày mượn {{ formatDate(slip.lent_on) }} · Hạn trả <strong>{{ formatDate(slip.due_on) }}</strong></p>
        <table class="table">
          <thead><tr><th>Số phiếu</th><th>Sách</th><th>Mã bản</th></tr></thead>
          <tbody>
            <tr v-for="item in slip.items" :key="item.loan_id">
              <td data-label="Số phiếu">{{ item.loan_id }}</td>
              <td data-label="Sách">{{ item.book_name }}<small class="sub">{{ item.author }}</small></td>
              <td data-label="Mã bản"><span class="spine">{{ item.copy_code }}</span></td>
            </tr>
          </tbody>
        </table>
        <p v-if="slip.note" class="pre">Ghi chú: {{ slip.note }}</p>
      </div>
      <div class="actions">
        <button type="button" class="btn" @click="print">In phiếu</button>
        <RouterLink class="btn" to="/so-muon-tra">Sổ mượn – trả</RouterLink>
        <button type="button" class="btn btn-primary" autofocus @click="restart">Lượt mượn mới</button>
      </div>
  </section>
  <section v-else class="split desk">
    <div class="pane">
      <div class="page-head"><h1>Mượn sách</h1></div>
      <div class="window">
        <ScanInput ref="scanner" :label="member ? 'Quét mã sách' : 'Quét thẻ bạn đọc'" :placeholder="member ? 'Mã vạch hoặc mã bản sao' : 'Mã thẻ hoặc mã bạn đọc'" :handler="scan" />
        <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>

        <div v-if="!member" class="scan">
          <label class="scan-label" for="member-search">Hoặc tìm theo tên, email</label>
          <input id="member-search" v-model="search" class="input" maxlength="100" autocomplete="off" />
          <ul v-if="matches.length" class="plain">
            <li v-for="item in matches" :key="item.id">
              <button type="button" class="link" @click="choose(item)">{{ item.member_code ?? item.card }} – {{ item.name }}</button>
              <span class="muted"> · {{ item.type_label }}, đang giữ {{ item.open_count }}/{{ item.max_books }}</span>
            </li>
          </ul>
        </div>

        <p v-if="member && !basket.length" class="state">Chưa có sách trong phiếu. Quét mã dán trên từng cuốn.</p>
        <template v-if="basket.length">
          <h2>Sách đang chọn ({{ basket.length }})</h2>
          <table class="table">
            <thead><tr><th>Sách</th><th>Mã bản</th><th>Kệ</th><th>Thao tác</th></tr></thead>
            <tbody>
              <tr v-for="(copy, index) in basket" :key="copy.id">
                <td data-label="Sách"><div class="with-cover"><BookCover class="small" :book-id="copy.book_id" /><div><strong>{{ copy.book_name }}</strong><small class="sub">{{ copy.author }}</small></div></div></td>
                <td data-label="Mã bản"><span class="spine">{{ copy.copy_code }}</span></td>
                <td data-label="Kệ"><span class="spine">{{ copy.shelf || '—' }}</span></td>
                <td class="row-actions"><button type="button" class="btn btn-sm" :aria-label="`Bỏ ${copy.copy_code}`" @click="basket.splice(index, 1)">Bỏ</button></td>
              </tr>
            </tbody>
          </table>
        </template>
        <p v-if="errors.copy_ids" class="field-error" role="alert">{{ errors.copy_ids }}</p>
      </div>
    </div>

    <aside class="side-panel">
      <div v-if="member && dueOn" class="big-date">
        <p>Trả trước</p><strong>{{ formatDate(dueOn).slice(0, 5) }}</strong><p>{{ weekday(dueOn) }}, {{ dueOn.slice(0, 4) }}</p>
        <ul v-if="basket.length" class="spines"><BookSpine v-for="copy in basket" :key="copy.id" :book-id="copy.book_id" :name="copy.book_name"><span>{{ copy.shelf }}</span></BookSpine></ul>
      </div>
      <div class="slip-pane">
        <template v-if="member">
          <div class="person"><Avatar :name="member.name" /><p>{{ member.name }}<small>{{ member.member_code ?? 'Chưa cấp mã' }} · {{ member.type_label }}</small></p></div>
          <div class="quota">
            <template v-if="member.max_books <= 10"><i v-for="n in member.max_books" :key="n" :class="{ taken: n <= member.open_count, picked: n > member.open_count && n <= member.open_count + basket.length }"></i></template>
            <span>Đang giữ {{ member.open_count }}/{{ member.max_books }} cuốn<template v-if="!warning">, còn chọn được {{ Math.max(left, 0) }}</template></span>
          </div>
          <p v-if="warning" class="alert alert-error">{{ warning }}</p>
          <p v-if="errors.member_id" class="field-error" role="alert">{{ errors.member_id }}</p>
          <template v-if="member.holds.length">
            <p><strong>Sách đang giữ chờ nhận</strong></p>
            <ul class="plain">
              <li v-for="hold in member.holds" :key="hold.barcode">{{ hold.book_name }} <span class="spine">{{ hold.barcode }}</span>
                <small class="sub">đến {{ formatDateTime(hold.expires_at) }}</small></li>
            </ul>
          </template>
          <p><button type="button" class="link" @click="restart">Đổi bạn đọc</button></p>
          <div class="group">
            <label for="due">Hạn trả</label>
            <input id="due" v-model="dueOn" type="date" class="input" :min="addDays(today(), 1)" :max="latestDue" :aria-invalid="!!errors.due_on" />
            <p v-if="errors.due_on" class="field-error">{{ errors.due_on }}</p>
            <p v-else class="hint">Muộn nhất {{ formatDate(latestDue) }}</p>
          </div>
          <div class="group">
            <label for="note">Ghi chú</label>
            <textarea id="note" v-model="note" class="input" rows="2" :maxlength="NOTE_LIMIT"></textarea>
            <p v-if="errors.note" class="field-error">{{ errors.note }}</p>
          </div>
          <button type="button" class="btn btn-primary btn-block" :disabled="busy || !basket.length || !!warning" @click="save">
            {{ busy ? 'Đang lưu…' : `Cho mượn ${basket.length || ''} cuốn` }}
          </button>
        </template>
        <p v-else class="muted">Quét thẻ hoặc tìm bạn đọc để bắt đầu.</p>
      </div>
    </aside>
  </section>
</template>
