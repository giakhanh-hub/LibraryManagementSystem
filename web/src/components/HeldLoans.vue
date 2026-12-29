<script setup>
// The books a reader has at home, with the days left and a way to renew.
import { ref } from 'vue'
import { formatDate } from '../lib/format'
import { request } from '../services/api'
import BookBand from './BookBand.vue'
import ConfirmDialog from './ConfirmDialog.vue'

defineProps({ loans: { type: Array, required: true } })
const emit = defineEmits(['done', 'start'])
const pending = ref(null)
const busy = ref(false)

const left = loan => (loan.late_days ? `Quá hạn ${loan.late_days} ngày` : loan.days_left === 0 ? 'Đến hạn hôm nay' : `Còn ${loan.days_left} ngày`)
function used(loan) {
  const term = (Date.parse(loan.due_on) - Date.parse(loan.lent_on)) / 86400000
  return loan.late_days || !term ? 100 : Math.max(2, Math.min(100, Math.round((100 * (term - loan.days_left)) / term)))
}
function ask(loan) {
  pending.value = loan
  emit('start')
}
async function renew() {
  const loan = pending.value
  let feedback
  busy.value = true
  try {
    const result = await request(`/api/my-loans/${loan.id}/renew`, { method: 'POST' })
    feedback = { tone: 'success', text: `Đã gia hạn “${loan.book_name}” đến ${formatDate(result.due_on)}.` }
  } catch (failure) {
    feedback = { tone: 'error', text: failure.message }
  }
  busy.value = false
  pending.value = null
  emit('done', feedback)
}
</script>

<template>
  <ul class="held-books">
    <li v-for="loan in loans" :key="loan.id">
      <BookBand :book-id="loan.book_id" :name="loan.book_name">
        <strong>{{ left(loan) }}</strong>
        <p>Trả trước {{ formatDate(loan.due_on) }}</p>
        <h3>{{ loan.book_name }}</h3>
        <div class="used" aria-hidden="true"><i :style="{ width: `${used(loan)}%` }"></i></div>
        <small>Mượn {{ formatDate(loan.lent_on) }} · đã gia hạn {{ loan.renewals }}/{{ loan.max_renewals }} lần</small>
        <button v-if="loan.can_renew" type="button" class="btn btn-light" @click="ask(loan)">Gia hạn</button>
        <small v-else-if="loan.renew_blocked">{{ loan.renew_blocked.replace(/\.$/, '') }}</small>
      </BookBand>
    </li>
  </ul>
  <ConfirmDialog v-if="pending" title="Gia hạn sách" confirm-label="Gia hạn" :busy="busy" @confirm="renew" @cancel="pending = null">
    <p>Gia hạn “{{ pending.book_name }}” đến {{ formatDate(pending.renew_to) }}?</p>
  </ConfirmDialog>
</template>
