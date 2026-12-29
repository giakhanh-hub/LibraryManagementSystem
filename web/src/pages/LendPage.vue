<script setup>
// Lending at the desk: pick a member and a book, review what the server computed, save.
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { formatDate } from '../lib/format'
import { query, request } from '../services/api'

const NOTE_LIMIT = 500

/** A search box feeding a list of choices; late answers to earlier keystrokes are dropped. */
function lookup(path) {
  const state = reactive({ q: '', items: [], total: 0, loading: true, error: '', picked: '', today: '' })
  let timer
  let serial = 0
  async function load() {
    const mine = ++serial
    state.loading = true
    state.error = ''
    try {
      const data = await request(path + query({ q: state.q.trim() }))
      if (mine !== serial) return
      Object.assign(state, { items: data.items, total: data.total, today: data.lent_on ?? state.today })
    } catch (failure) {
      if (mine === serial) Object.assign(state, { items: [], total: 0, error: failure.message })
    } finally {
      if (mine === serial) state.loading = false
    }
  }
  watch(() => state.q, () => {
    clearTimeout(timer)
    timer = setTimeout(load, 250)
  })
  onBeforeUnmount(() => clearTimeout(timer))
  load()
  return state
}

const members = lookup('/api/lending/members')
const books = lookup('/api/lending/books')
const form = reactive({ due_on: '', note: '' })
const member = ref(null)
const book = ref(null)
const step = ref('input')
const review = ref(null)
const errors = ref({})
const message = ref('')
const busy = ref(false)

const addDays = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
const latestDue = computed(() => (member.value?.loan_days && members.today ? addDays(members.today, member.value.loan_days) : ''))
const describe = m => `${m.type_label} · đang giữ ${m.open_count}/${m.max_books ?? '—'} cuốn · `
  + (m.overdue_count ? `${m.overdue_count} cuốn quá hạn` : 'không quá hạn')

// The chosen record is kept even if a new search no longer lists it.
watch(() => members.picked, value => {
  member.value = members.items.find(item => String(item.id) === value) ?? null
  form.due_on = latestDue.value
})
watch(() => books.picked, value => { book.value = books.items.find(item => String(item.id) === value) ?? null })
const withChosen = (list, chosen) => (chosen && !list.some(item => item.id === chosen.id) ? [chosen, ...list] : list)
const memberChoices = computed(() => withChosen(members.items, member.value))
const bookChoices = computed(() => withChosen(books.items, book.value))

const payload = () => ({ member_id: members.picked, book_id: books.picked, due_on: form.due_on, note: form.note })

async function send(dryRun) {
  if (busy.value) return
  busy.value = true
  errors.value = {}
  message.value = ''
  try {
    review.value = await request(`/api/loans${dryRun ? '?check=1' : ''}`, { method: 'POST', body: payload() })
    step.value = dryRun ? 'confirm' : 'done'
  } catch (failure) {
    errors.value = failure.errors ?? {}
    message.value = failure.message
    step.value = 'input'
  } finally {
    busy.value = false
  }
}

function restart() {
  Object.assign(form, { due_on: '', note: '' })
  member.value = null
  book.value = null
  members.picked = ''
  books.picked = ''
  members.q = ''
  books.q = ''
  step.value = 'input'
}

const rows = computed(() => review.value && [
  ['Bạn đọc', `${review.value.member_code ?? 'Chưa cấp mã'} – ${review.value.reader_name} (${review.value.type_label})`],
  ['Đang giữ', `${review.value.open_count} / ${review.value.max_books} cuốn`],
  ['Sách', `${review.value.book_name} – ${review.value.author}`],
  ['ISBN', review.value.isbn || '—'],
  ['Vị trí kệ', review.value.shelf || '—'],
  ['Còn trong kho', `${review.value.available} / ${review.value.quantity} cuốn`],
  ['Ngày mượn', formatDate(review.value.lent_on)],
  ['Hạn trả', formatDate(review.value.due_on)],
  ['Ghi chú', review.value.note || '—'],
])
const STEPS = [['input', 'Nhập thông tin'], ['confirm', 'Xác nhận'], ['done', 'Hoàn tất']]
</script>

<template>
  <section class="page-form">
    <h1>Mượn sách</h1>
    <ol class="steps" aria-label="Các bước">
      <li v-for="([key, label], index) in STEPS" :key="key" :aria-current="step === key ? 'step' : undefined">{{ index + 1 }}. {{ label }}</li>
    </ol>
    <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>

    <form v-if="step === 'input'" class="form" novalidate @submit.prevent="send(true)">
      <div class="field">
        <label class="label" for="member">Bạn đọc <span class="required" aria-hidden="true">*</span></label>
        <div>
          <input v-model="members.q" class="input" maxlength="100" aria-label="Tìm bạn đọc" placeholder="Gõ mã, tên hoặc email" />
          <select id="member" v-model="members.picked" class="input" :aria-invalid="!!errors.member_id">
            <option value="">-- Chọn --</option>
            <option v-for="item in memberChoices" :key="item.id" :value="String(item.id)">{{ item.member_code ?? 'Chưa cấp mã' }} – {{ item.name }}</option>
          </select>
          <p v-if="errors.member_id" class="field-error">{{ errors.member_id }}</p>
          <p v-if="members.error" class="field-error">{{ members.error }}</p>
          <p v-else-if="member" class="hint">{{ describe(member) }}</p>
          <p v-else-if="!members.loading && !members.total" class="hint">Không có bạn đọc nào khớp.</p>
          <p v-else-if="members.total > members.items.length" class="hint">Có {{ members.total }} người khớp, hãy gõ thêm để thu hẹp.</p>
        </div>
      </div>
      <div class="field">
        <label class="label" for="book">Sách <span class="required" aria-hidden="true">*</span></label>
        <div>
          <input v-model="books.q" class="input" maxlength="100" aria-label="Tìm sách" placeholder="Gõ tên, ISBN hoặc tác giả" />
          <select id="book" v-model="books.picked" class="input" :aria-invalid="!!errors.book_id">
            <option value="">-- Chọn --</option>
            <option v-for="item in bookChoices" :key="item.id" :value="String(item.id)">{{ item.name }} – còn {{ item.available }}</option>
          </select>
          <p v-if="errors.book_id" class="field-error">{{ errors.book_id }}</p>
          <p v-if="books.error" class="field-error">{{ books.error }}</p>
          <p v-else-if="book" class="hint">{{ book.author }} · kệ {{ book.shelf || '—' }}</p>
          <p v-else-if="!books.loading && !books.total" class="hint">Không có sách còn trong kho nào khớp.</p>
          <p v-else-if="books.total > books.items.length" class="hint">Có {{ books.total }} sách khớp, hãy gõ thêm để thu hẹp.</p>
        </div>
      </div>
      <div class="field">
        <span class="label">Ngày mượn</span>
        <div>{{ formatDate(members.today) }}</div>
      </div>
      <div class="field">
        <label class="label" for="due">Hạn trả <span class="required" aria-hidden="true">*</span></label>
        <div>
          <input id="due" v-model="form.due_on" type="date" class="input" :max="latestDue || undefined" :aria-invalid="!!errors.due_on" />
          <p v-if="errors.due_on" class="field-error">{{ errors.due_on }}</p>
          <p v-else class="hint">{{ latestDue ? `Muộn nhất ${formatDate(latestDue)}.` : 'Chọn bạn đọc để có hạn trả gợi ý.' }}</p>
        </div>
      </div>
      <div class="field">
        <label class="label" for="note">Ghi chú</label>
        <div>
          <textarea id="note" v-model="form.note" class="input" rows="3" :maxlength="NOTE_LIMIT" :aria-invalid="!!errors.note"></textarea>
          <p v-if="errors.note" class="field-error">{{ errors.note }}</p>
          <p v-else class="hint">{{ form.note.length }} / {{ NOTE_LIMIT }} ký tự</p>
        </div>
      </div>
      <div class="actions">
        <button type="submit" class="btn btn-primary" :disabled="busy">{{ busy ? 'Đang kiểm tra…' : 'Xác nhận' }}</button>
      </div>
    </form>

    <template v-else>
      <p v-if="step === 'done'" class="alert alert-success" role="status">Đã lập phiếu mượn số {{ review.id }}.</p>
      <dl class="summary">
        <template v-for="[label, value] in rows" :key="label">
          <dt>{{ label }}</dt><dd class="pre">{{ value }}</dd>
        </template>
      </dl>
      <div v-if="step === 'confirm'" class="actions">
        <button type="button" class="btn" :disabled="busy" @click="step = 'input'">Sửa lại</button>
        <button type="button" class="btn btn-primary" :disabled="busy" @click="send(false)">{{ busy ? 'Đang lưu…' : 'Lưu phiếu mượn' }}</button>
      </div>
      <div v-else class="actions">
        <button type="button" class="btn" @click="restart">Lập phiếu khác</button>
        <RouterLink class="btn btn-primary" to="/so-muon-tra">Xem sổ mượn – trả</RouterLink>
      </div>
    </template>
  </section>
</template>
