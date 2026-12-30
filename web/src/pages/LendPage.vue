<script setup>
import { X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Avatar from '../components/Avatar.vue'
import BookCover from '../components/BookCover.vue'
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
const searched = ref(false)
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
  searched.value = false
  if (!value.trim()) {
    matches.value = []
    return
  }
  timer = setTimeout(async () => {
    try {
      const data = await request(`/api/lending/members${query({ q: value.trim() })}`)
      if (mine !== serial) return
      matches.value = data.items
      searched.value = true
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
// back to the scanner, wherever the hand was
function drop(index) {
  basket.value.splice(index, 1)
  scanner.value?.focus()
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

const ready = computed(() => !busy.value && basket.value.length > 0 && !warning.value)
async function save() {
  if (!ready.value || !member.value) return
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

// the whole slip can be done from the scanner and the keyboard
function confirmByKey(event) {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || slip.value) return
  event.preventDefault()
  save()
}
onMounted(() => document.addEventListener('keydown', confirmByKey))
onBeforeUnmount(() => document.removeEventListener('keydown', confirmByKey))
function walk(event, by) {
  const buttons = [...document.querySelectorAll('.finder li button')]
  const next = buttons[buttons.indexOf(event.target) + by]
  if (next) next.focus()
  else if (by < 0) document.getElementById('member-search').focus()
}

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
    <div class="slip">
      <h2>Phiếu mượn</h2>
      <div class="big-date"><p>Trả trước</p><strong>{{ formatDate(slip.due_on) }}</strong><p>{{ weekday(slip.due_on) }}</p></div>
      <p>{{ readerName(slip) }}, {{ slip.type_label.toLowerCase() }}<br />Mượn ngày {{ formatDate(slip.lent_on) }}</p>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Sách</th><th>Mã bản</th><th>Số phiếu</th></tr></thead>
        <tbody>
          <tr v-for="item in slip.items" :key="item.loan_id">
            <td data-label="Sách" data-lead>{{ item.book_name }}<small class="sub">{{ item.author }}</small></td>
            <td data-label="Mã bản" class="code">{{ item.copy_code }}</td>
            <td data-label="Số phiếu" class="code">{{ item.loan_id }}</td>
          </tr>
        </tbody>
      </table></div>
      <p v-if="slip.note" class="pre">Ghi chú: {{ slip.note }}</p>
    </div>
    <div class="actions">
      <button type="button" class="btn btn-primary" autofocus @click="restart">Lượt mượn mới</button>
      <button type="button" class="btn" @click="print">In phiếu</button>
      <RouterLink class="btn" to="/so-muon-tra">Sổ mượn – trả</RouterLink>
    </div>
  </section>

  <section v-else class="split">
    <div class="pane">
      <div class="page-head"><h1>Mượn sách</h1></div>
      <div class="desk-work">
        <ScanInput ref="scanner" :label="member ? 'Quét mã sách' : 'Quét thẻ bạn đọc'" :placeholder="member ? 'Mã vạch hoặc mã bản sao' : 'Mã thẻ hoặc mã bạn đọc'" :handler="scan" />
        <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>

        <div v-if="!member" class="finder">
          <label for="member-search">Không có thẻ? Tìm theo tên hoặc email</label>
          <input id="member-search" v-model="search" class="input" maxlength="100" autocomplete="off" @keydown.down.prevent="walk($event, 1)"
            @keydown.enter="matches.length === 1 && choose(matches[0])" />
          <ul v-if="matches.length">
            <li v-for="item in matches" :key="item.id">
              <button type="button" @click="choose(item)" @keydown.down.prevent="walk($event, 1)" @keydown.up.prevent="walk($event, -1)">
                {{ item.name }}<small>{{ item.member_code ?? item.card }}, {{ item.type_label.toLowerCase() }}, đang giữ {{ item.open_count }}/{{ item.max_books }}</small>
              </button>
            </li>
          </ul>
          <p v-else-if="searched && search.trim()" class="hint" role="status">Không có bạn đọc nào khớp. Hãy thử tên ngắn hơn.</p>
        </div>
        <p v-if="member && !basket.length" class="state">Chưa có sách trong phiếu. Quét mã dán trên từng cuốn.</p>
        <template v-if="basket.length">
          <h2>Sách đang chọn ({{ basket.length }})</h2>
          <div class="table-wrap"><table class="table">
            <thead><tr><th>Sách</th><th>Mã bản</th><th>Kệ</th><th class="row-actions"><span class="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              <tr v-for="(copy, index) in basket" :key="copy.id">
                <td data-label="Sách" data-lead><div class="with-cover"><BookCover class="small" :book-id="copy.book_id" /><div>{{ copy.book_name }}<small class="sub">{{ copy.author }}</small></div></div></td>
                <td data-label="Mã bản" class="code">{{ copy.copy_code }}</td>
                <td data-label="Kệ"><span v-if="copy.shelf" class="shelf">{{ copy.shelf }}</span><template v-else>—</template></td>
                <td class="row-actions"><button type="button" class="btn-icon" :aria-label="`Bỏ ${copy.copy_code}`" v-tip="'Bỏ khỏi phiếu'" @click="drop(index)"><X :size="16" :stroke-width="1.75" aria-hidden="true" /></button></td>
              </tr>
            </tbody>
          </table></div>
        </template>
        <p v-if="errors.copy_ids" class="field-error" role="alert">{{ errors.copy_ids }}</p>
      </div>
    </div>

    <aside class="side-panel" aria-label="Phiếu mượn">
      <div class="slip-pane">
        <template v-if="member">
          <div class="person"><Avatar :name="member.name" /><p>{{ member.name }}<small>{{ member.member_code ?? 'Chưa cấp mã' }} · {{ member.type_label }}</small></p>
            <button type="button" class="btn btn-sm" aria-label="Đổi bạn đọc" @click="restart">Đổi</button></div>
          <div class="quota">
            <template v-if="member.max_books <= 10"><i v-for="n in member.max_books" :key="n" :class="{ taken: n <= member.open_count, picked: n > member.open_count && n <= member.open_count + basket.length }"></i></template>
            <span>Đang giữ {{ member.open_count }}/{{ member.max_books }} cuốn<template v-if="!warning">, còn chọn được {{ Math.max(left, 0) }}</template></span>
          </div>
          <p v-if="warning" class="alert alert-error" role="alert">{{ warning }}</p>
          <p v-if="errors.member_id" class="field-error" role="alert">{{ errors.member_id }}</p>
          <div v-if="member.holds.length">
            <h3>Sách đang giữ chờ nhận</h3>
            <ul class="plain">
              <li v-for="hold in member.holds" :key="hold.barcode">{{ hold.book_name }}
                <small class="sub"><span class="code">{{ hold.barcode }}</span>, giữ đến {{ formatDateTime(hold.expires_at) }}</small></li>
            </ul>
          </div>
          <div v-if="dueOn" class="big-date"><p>Trả trước</p><strong>{{ formatDate(dueOn) }}</strong><p>{{ weekday(dueOn) }}</p></div>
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
          <div>
            <button type="button" class="btn btn-primary btn-block" :disabled="!ready" :aria-busy="busy" @click="save">Cho mượn {{ basket.length || '' }} cuốn</button>
            <p class="keys hint no-touch"><kbd>Ctrl</kbd><kbd>Enter</kbd> để cho mượn</p>
          </div>
        </template>
        <div v-else>
          <h2>Phiếu mượn</h2>
          <p class="muted">Quét thẻ bạn đọc trước, rồi quét mã dán trên từng cuốn. Hạn trả và số cuốn còn được mượn hiện ở đây.</p>
        </div>
      </div>
    </aside>
  </section>
</template>
