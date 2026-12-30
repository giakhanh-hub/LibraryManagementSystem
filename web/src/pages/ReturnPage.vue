<script setup>
import { nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BookCover from '../components/BookCover.vue'
import ScanInput from '../components/ScanInput.vue'
import { CONDITIONS, formatDate, formatDateTime, readerName } from '../lib/format'
import { useTint } from '../lib/tint'
import { query, request } from '../services/api'

const RESULTS = { good: CONDITIONS.good, worn: CONDITIONS.worn, damaged: CONDITIONS.damaged, lost: 'Bạn đọc báo mất' }

const route = useRoute()
const router = useRouter()
const current = ref(null)
const cover = ref('')
const tint = useTint(() => cover.value)
const condition = ref('good')
const note = ref('')
const done = ref([])
const message = ref('')
const errors = ref({})
const busy = ref(false)
const scanner = ref(null)
const confirm = ref(null)
// for a pile of books in good order: each scan records the return at once
const quick = ref(false)

async function scan(code) {
  message.value = ''
  errors.value = {}
  try {
    const found = await request(`/api/returns/lookup${query({ code })}`)
    if (quick.value && found.loan) {
      current.value = null
      const body = { condition: found.copy.condition === 'worn' ? 'worn' : 'good', note: '', copy_id: found.copy.id }
      done.value.unshift(await request(`/api/loans/${found.loan.id}/return`, { method: 'POST', body }))
      return
    }
    current.value = { copy: found.copy, loan: found.loan, candidates: found.candidates }
    condition.value = found.copy.condition === 'worn' ? 'worn' : 'good'
    note.value = ''
    await nextTick()
    // Enter confirms a normal return straight away
    confirm.value?.focus()
  } catch (failure) {
    current.value = null
    message.value = failure.message
  }
}

async function save() {
  if (busy.value) return
  const { copy, loan } = current.value
  busy.value = true
  errors.value = {}
  message.value = ''
  try {
    const result = await request(`/api/loans/${loan.id}/return`, { method: 'POST', body: { condition: condition.value, note: note.value, copy_id: copy.id } })
    done.value.unshift(result)
    current.value = null
    await nextTick()
    scanner.value.focus()
  } catch (failure) {
    errors.value = failure.errors ?? {}
    message.value = failure.message
  } finally {
    busy.value = false
  }
}

// a copy read in the top bar arrives as ?code=
watch(() => route.query.code, code => {
  if (!code) return
  router.replace({ query: {} })
  scan(String(code))
}, { immediate: true })
</script>

<template>
  <section class="split">
    <div class="pane">
      <div class="page-head"><h1>Trả sách</h1></div>
      <div class="desk-work">
        <ScanInput ref="scanner" label="Quét mã sách được trả" placeholder="Mã vạch hoặc mã bản sao" :handler="scan" />
        <label class="check quick">
          <input v-model="quick" type="checkbox" name="quick" @change="current = null; scanner.focus()" />
          <span>Trả liên tục<small class="sub">Quét là ghi nhận ngay, giữ nguyên tình trạng sách. Bỏ chọn khi có sách hỏng hoặc mất.</small></span>
        </label>
        <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>

        <form v-if="current" class="returning" :style="{ '--tint': tint }" @submit.prevent="save">
          <BookCover :key="current.copy.id" :book-id="current.copy.book_id" :name="current.copy.book_name" :alt="`Bìa ${current.copy.book_name}`" @source="cover = $event" />
          <div>
            <h2>{{ current.copy.book_name }}</h2>
            <p class="code">{{ current.copy.copy_code }}</p>
            <template v-if="current.loan">
              <p>{{ readerName(current.loan) }}</p>
              <p class="muted">Mượn {{ formatDate(current.loan.lent_on) }}, hạn {{ formatDate(current.loan.due_on) }}</p>
              <p v-if="current.loan.late_days"><span class="tag tag-danger">Trả muộn {{ current.loan.late_days }} ngày</span></p>
            </template>
          </div>
          <div class="wide-row">
            <fieldset v-if="!current.loan" class="group">
              <legend>Phiếu cũ chưa ghi mã bản. Chọn đúng phiếu của cuốn này:</legend>
              <label v-for="loan in current.candidates" :key="loan.id" class="check">
                <input type="radio" name="candidate" :value="loan.id" @change="current.loan = loan" /> {{ readerName(loan) }}, hạn {{ formatDate(loan.due_on) }}
              </label>
            </fieldset>
            <fieldset class="choices"><legend>Tình trạng khi nhận</legend>
              <div class="picks">
                <label v-for="(label, value) in RESULTS" :key="value"><input v-model="condition" type="radio" name="condition" :value="value" /> {{ label }}</label>
              </div>
            </fieldset>
            <p v-if="condition === 'damaged'" class="hint">Bản này sẽ chuyển sang bảo trì.</p>
            <p v-if="condition === 'lost'" class="hint">Bản này sẽ được ghi là mất. Hệ thống không tự tính tiền phạt.</p>
            <div class="group">
              <label for="note">Ghi chú{{ condition === 'damaged' || condition === 'lost' ? ' (bắt buộc)' : '' }}</label>
              <input id="note" v-model="note" class="input" maxlength="500" :aria-invalid="!!errors.note" />
              <p v-if="errors.note" class="field-error">{{ errors.note }}</p>
            </div>
            <div class="actions">
              <button type="button" class="btn" :disabled="busy" @click="current = null; scanner.focus()">Hủy</button>
              <button ref="confirm" type="submit" class="btn btn-primary" :disabled="busy || !current.loan">Xác nhận trả</button>
            </div>
          </div>
        </form>
        <p v-else class="state">{{ done.length ? 'Quét cuốn tiếp theo để nhận trả.' : 'Quét mã dán trên cuốn sách. Nhấn Enter để xác nhận nếu sách còn tốt.' }}</p>
      </div>
    </div>

    <aside class="side-panel" aria-label="Sách đã nhận">
      <div class="slip-pane">
        <div v-if="current?.copy.shelf" class="big-date"><p>Xếp lại vào kệ</p><span class="shelf">{{ current.copy.shelf }}</span></div>
        <div>
          <h2>{{ done.length ? `Đã nhận trong phiên này (${done.length})` : 'Phiên này chưa nhận cuốn nào' }}</h2>
          <p v-if="!done.length" class="muted">Sách vừa nhận hiện ở đây. Cuốn nào có người đang chờ sẽ được nhắc để riêng.</p>
          <ul class="log" aria-live="polite">
            <li v-for="loan in done" :key="loan.id">
              <BookCover class="small" :book-id="loan.book_id" />
              <div>
                <strong>{{ loan.book_name }}</strong>
                <small class="sub">{{ loan.reader_name }}, bản <span class="code">{{ loan.copy_code ?? 'chưa ghi mã' }}</span></small>
                <span v-if="loan.late_days" class="tag tag-warn">Muộn {{ loan.late_days }} ngày</span>
              </div>
              <p v-if="loan.held_for" class="alert">Để riêng cuốn này cho {{ readerName(loan.held_for) }}, hạn nhận {{ formatDateTime(loan.held_for.expires_at) }}.</p>
            </li>
          </ul>
        </div>
      </div>
    </aside>
  </section>
</template>
