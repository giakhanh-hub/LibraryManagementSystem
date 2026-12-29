<script setup>
// What the desk needs to settle one overdue loan, reservation or damaged copy.
import { computed } from 'vue'
import { useBook } from '../lib/books'
import { COPY_STATES, CONDITIONS, formatDate, formatDateTime } from '../lib/format'
import Avatar from './Avatar.vue'
import BookBand from './BookBand.vue'

const props = defineProps({ job: { type: Object, required: true } })
defineEmits(['renew'])
const { book } = useBook(() => props.job.bookId)
const loan = computed(() => props.job.loan)
const hold = computed(() => props.job.hold)
const copy = computed(() => props.job.copy)
const person = computed(() => loan.value ?? hold.value)
// where today and the due date fall on the way from lending to now
const line = computed(() => {
  if (!loan.value) return null
  const days = (from, to) => (Date.parse(to) - Date.parse(from)) / 86400000
  const term = days(loan.value.lent_on, loan.value.due_on)
  const used = term - loan.value.days_left
  const whole = Math.max(term, used, 1)
  return { due: (term / whole) * 100, used: (Math.min(term, used) / whole) * 100 }
})
</script>

<template>
  <BookBand :book-id="job.bookId" :name="job.title">
    <template v-if="book"><p>Kệ<strong>{{ copy?.shelf || book.shelves || book.shelf || '—' }}</strong></p><small>{{ book.category_name }}</small></template>
  </BookBand>
  <div class="record">
    <h3 class="record-title">{{ job.title }}</h3>
    <p v-if="book" class="muted">{{ book.author }}</p>
    <span class="tag" :class="`tag-${job.tone}`">{{ job.state }}</span>

    <template v-if="loan">
      <div class="span" aria-hidden="true">
        <i :style="{ width: `${line.used}%` }"></i><i v-if="loan.late_days" class="over" :style="{ left: `${line.due}%` }"></i><i class="due" :style="{ left: `min(${line.due}%, 100% - 2px)` }"></i>
      </div>
      <p class="span-ends"><template v-if="loan.late_days"><span>Mượn {{ formatDate(loan.lent_on) }}, hạn {{ formatDate(loan.due_on) }}</span><span>Hôm nay</span></template><template v-else><span>Mượn {{ formatDate(loan.lent_on) }}</span><span>Hạn {{ formatDate(loan.due_on) }}</span></template></p>
      <div class="record-actions">
        <RouterLink v-if="loan.barcode" class="btn btn-primary" :to="{ name: 'return', query: { code: loan.barcode } }">Nhận trả</RouterLink>
        <RouterLink v-else class="btn" :to="{ name: 'ledger', query: { book: loan.book_name, reader: loan.member_code || loan.reader_name } }">Mở trong sổ</RouterLink>
        <button v-if="loan.can_renew" type="button" class="btn" @click="$emit('renew', loan)">Gia hạn</button>
      </div>
    </template>
    <div v-else-if="hold" class="record-actions">
      <RouterLink v-if="hold.state === 'ready' && hold.member_code" class="btn btn-primary" :to="{ name: 'lend', query: { reader: hold.member_code } }">Giao sách</RouterLink>
      <RouterLink class="btn" :to="{ name: 'reservations', query: { q: hold.member_code || hold.reader_name } }">Mở yêu cầu</RouterLink>
    </div>
    <div v-else class="record-actions"><RouterLink class="btn btn-primary" :to="`/ban-sao/${copy.id}`">Mở bản sao</RouterLink></div>

    <div v-if="person" class="person"><Avatar :name="person.reader_name" /><p>{{ person.reader_name }}<small class="mono">{{ person.member_code || 'Chưa cấp mã' }}</small></p></div>

    <dl class="facts">
      <template v-if="loan">
        <div><dt>Mã bản</dt><dd class="mono">{{ loan.copy_code || 'Chưa ghi' }}</dd></div>
        <div><dt>Gia hạn</dt><dd>{{ loan.renewals }} / {{ loan.max_renewals }} lần</dd></div>
        <div v-if="loan.renew_blocked"><dt>Không gia hạn</dt><dd>{{ loan.renew_blocked.replace(/\.$/, '') }}</dd></div>
        <div v-if="loan.note"><dt>Ghi chú</dt><dd>{{ loan.note }}</dd></div>
      </template>
      <template v-else-if="hold">
        <div><dt>Đặt lúc</dt><dd>{{ formatDateTime(hold.created_at) }}</dd></div>
        <div v-if="hold.expires_at"><dt>Giữ đến</dt><dd>{{ formatDateTime(hold.expires_at) }}</dd></div>
        <div v-if="hold.copy_code"><dt>Bản giữ</dt><dd class="mono">{{ hold.copy_code }}</dd></div>
        <div v-if="book"><dt>Số bản</dt><dd>{{ book.quantity }} bản, đang mượn {{ book.borrowing }}</dd></div>
      </template>
      <template v-else>
        <div><dt>Mã bản</dt><dd class="mono">{{ copy.copy_code }}</dd></div>
        <div><dt>Trạng thái</dt><dd>{{ COPY_STATES[copy.state][0] }}</dd></div>
        <div><dt>Tình trạng</dt><dd>{{ CONDITIONS[copy.condition] }}</dd></div>
        <div v-if="copy.note"><dt>Ghi chú</dt><dd>{{ copy.note }}</dd></div>
      </template>
    </dl>
  </div>
</template>
