<script setup>
import { nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ScanInput from '../components/ScanInput.vue'
import { CONDITIONS, formatDate, formatDateTime, readerName } from '../lib/format'
import { query, request } from '../services/api'

const RESULTS = { good: CONDITIONS.good, worn: CONDITIONS.worn, damaged: CONDITIONS.damaged, lost: 'Bạn đọc báo mất' }

const route = useRoute()
const router = useRouter()
const current = ref(null)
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
  <section class="page-form">
    <h1>Trả sách</h1>
    <ScanInput ref="scanner" label="Quét mã sách được trả" placeholder="Mã vạch hoặc mã bản sao" :handler="scan" />
    <label class="check quick">
      <input v-model="quick" type="checkbox" name="quick" @change="current = null; scanner.focus()" />
      Trả liên tục: quét là ghi nhận ngay, không đổi tình trạng. Bỏ chọn khi có sách hỏng hoặc mất.
    </label>
    <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>

    <form v-if="current" class="panel" @submit.prevent="save">
      <h2>{{ current.copy.book_name }} <span class="spine">{{ current.copy.copy_code }}</span></h2>
      <template v-if="current.loan">
        <p>{{ readerName(current.loan) }}<br />Mượn {{ formatDate(current.loan.lent_on) }} · hạn {{ formatDate(current.loan.due_on) }}</p>
        <p v-if="current.loan.late_days" class="text-danger">Trả muộn {{ current.loan.late_days }} ngày.</p>
      </template>
      <div v-else class="group">
        <p>Phiếu cũ chưa ghi mã bản. Chọn đúng phiếu của cuốn này:</p>
        <label v-for="loan in current.candidates" :key="loan.id" class="check">
          <input type="radio" name="candidate" :value="loan.id" @change="current.loan = loan" /> {{ readerName(loan) }}, hạn {{ formatDate(loan.due_on) }}
        </label>
      </div>
      <fieldset class="choices"><legend>Tình trạng khi nhận</legend>
        <label v-for="(label, value) in RESULTS" :key="value"><input v-model="condition" type="radio" name="condition" :value="value" /> {{ label }}</label>
      </fieldset>
      <div class="group">
        <label for="note">Ghi chú{{ condition === 'damaged' || condition === 'lost' ? ' (bắt buộc)' : '' }}</label>
        <input id="note" v-model="note" class="input" maxlength="500" :aria-invalid="!!errors.note" />
        <p v-if="errors.note" class="field-error">{{ errors.note }}</p>
      </div>
      <p v-if="condition === 'damaged'" class="hint">Bản này sẽ chuyển sang bảo trì.</p>
      <p v-if="condition === 'lost'" class="hint">Bản này sẽ được ghi là mất. Hệ thống không tự tính tiền phạt.</p>
      <div class="actions">
        <button type="button" class="btn" :disabled="busy" @click="current = null; scanner.focus()">Hủy</button>
        <button ref="confirm" type="submit" class="btn btn-primary" :disabled="busy || !current.loan">{{ busy ? 'Đang lưu…' : 'Xác nhận trả' }}</button>
      </div>
    </form>

    <template v-if="done.length">
      <h2>Đã nhận trong phiên này ({{ done.length }})</h2>
      <ul class="plain" aria-live="polite">
        <li v-for="loan in done" :key="loan.id">
          <span class="spine">{{ loan.copy_code ?? '—' }}</span> {{ loan.book_name }} · {{ loan.reader_name }}
          <span v-if="loan.late_days" class="tag tag-warn">Muộn {{ loan.late_days }} ngày</span>
          <p v-if="loan.held_for" class="alert alert-success">Để riêng cuốn này cho {{ readerName(loan.held_for) }}, hạn nhận {{ formatDateTime(loan.held_for.expires_at) }}.</p>
        </li>
      </ul>
    </template>
  </section>
</template>
