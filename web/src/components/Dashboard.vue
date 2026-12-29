<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { COPY_STATES, RESERVATION_STATES, addDays, formatDate, formatDateTime, today } from '../lib/format'
import { query, request } from '../services/api'
import BookCover from './BookCover.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import JobRecord from './JobRecord.vue'
import LoanChart from './LoanChart.vue'
import SidePanel from './SidePanel.vue'
import StateBlock from './StateBlock.vue'

const SHOWN = 6
const range = reactive({ from: addDays(today(), -29), to: today() })
const data = ref(null)
const loading = ref(true)
const error = ref('')
let serial = 0

async function load() {
  const mine = ++serial
  loading.value = !data.value
  error.value = ''
  try {
    const result = await request(`/api/dashboard${query(range)}`)
    if (mine === serial) data.value = result
  } catch (failure) {
    if (mine === serial) error.value = failure.message
  } finally {
    if (mine === serial) loading.value = false
  }
}
function preset(days) {
  Object.assign(range, { from: addDays(today(), 1 - days), to: today() })
  load()
}

const stock = computed(() => {
  const { copies, available, borrowed, overdue, damaged_or_lost: broken } = data.value
  return [['free', available], ['out', borrowed - overdue], ['late', overdue], ['held', Math.max(0, copies - available - borrowed - broken)], ['aside', broken]]
})
const share = (value, list, key) => `${Math.round((100 * value) / Math.max(1, ...list.map(item => item[key])))}%`

// Work waiting at the desk. A list that fails to load leaves its count and its link.
const lists = reactive({ overdue: [], soon: [], ready: [], waiting: [], broken: [] })
const picked = ref('')
const opened = ref(false)
const fromLoan = loan => ({
  key: `loan-${loan.id}`, bookId: loan.book_id, title: loan.book_name, person: loan.reader_name, code: loan.copy_code, loan,
  tone: loan.late_days ? 'danger' : 'warn',
  short: loan.late_days ? `${loan.late_days} ngày` : loan.days_left ? `còn ${loan.days_left} ngày` : 'hôm nay',
  state: loan.late_days ? `Quá hạn ${loan.late_days} ngày` : loan.days_left ? `Còn ${loan.days_left} ngày` : 'Đến hạn hôm nay',
})
const fromHold = hold => ({
  key: `hold-${hold.id}`, bookId: hold.book_id, title: hold.book_name, person: hold.reader_name, code: hold.copy_code, hold, tone: 'hold',
  short: hold.state === 'ready' ? `đến ${formatDateTime(hold.expires_at).slice(0, 11)}` : `thứ ${hold.position}`,
  state: hold.state === 'ready' ? `${RESERVATION_STATES.ready[0]} đến ${formatDateTime(hold.expires_at)}` : `Thứ ${hold.position} trong hàng chờ`,
})
const fromCopy = copy => ({
  key: `copy-${copy.id}`, bookId: copy.book_id, title: copy.book_name, person: copy.note || '', code: copy.copy_code, copy, tone: 'bad',
  short: COPY_STATES[copy.state][0], state: COPY_STATES[copy.state][0],
})
async function loadJobs() {
  const soonest = 20
  const take = (path, values) => request(path + query(values)).then(result => result.items, () => [])
  const [overdue, open, ready, waiting, maintenance, lost] = await Promise.all([
    take('/api/loans', { status: ['overdue'] }),
    take('/api/loans', { status: ['borrowing'], limit: soonest }),
    take('/api/reservations', { state: 'ready' }),
    take('/api/reservations', { state: 'waiting' }),
    take('/api/copies', { state: 'maintenance' }),
    take('/api/copies', { state: 'lost' }),
  ])
  lists.overdue = overdue.map(fromLoan)
  lists.soon = open.map(fromLoan)
  lists.ready = ready.map(fromHold)
  lists.waiting = waiting.map(fromHold)
  lists.broken = [...maintenance, ...lost].map(fromCopy)
}
const groups = computed(() => {
  const { overdue, due_soon: soon, due_soon_days: days, reservations, damaged_or_lost: broken } = data.value
  return [
    { title: 'Quá hạn', tone: 'late', total: overdue, items: lists.overdue, to: { name: 'ledger', query: { status: 'overdue' } } },
    { title: `Đến hạn trong ${days} ngày`, tone: 'soon', total: soon, items: lists.soon.filter(job => job.loan.days_left <= days), to: { name: 'ledger', query: { status: 'borrowing' } } },
    { title: 'Đặt trước', tone: 'hold', total: reservations, items: [...lists.ready, ...lists.waiting], to: { name: 'reservations' } },
    { title: 'Hỏng, bảo trì hoặc mất', tone: 'broken', total: broken, items: lists.broken, to: { name: 'copies', query: { state: 'maintenance' } } },
  ].filter(group => group.total).map(group => ({ ...group, items: group.items.slice(0, SHOWN) }))
})
const jobs = computed(() => groups.value.flatMap(group => group.items))
const job = computed(() => jobs.value.find(item => item.key === picked.value) ?? jobs.value[0])
function pick(item) {
  picked.value = item.key
  opened.value = true
}
function move(event, by) {
  const buttons = [...event.currentTarget.closest('.work').querySelectorAll('.job')]
  const target = buttons[buttons.indexOf(event.currentTarget) + by]
  if (!target) return
  target.focus()
  picked.value = target.dataset.key
}

const renewing = ref(null)
const busy = ref(false)
const feedback = ref(null)
async function renew() {
  const loan = renewing.value
  busy.value = true
  try {
    await request(`/api/loans/${loan.id}/renew`, { method: 'POST' })
    feedback.value = { tone: 'success', text: `Đã gia hạn “${loan.book_name}” đến ${formatDate(loan.renew_to)}.` }
  } catch (failure) {
    feedback.value = { tone: 'error', text: failure.message }
  } finally {
    busy.value = false
    renewing.value = null
    opened.value = false
    await Promise.all([load(), loadJobs()])
  }
}
onMounted(() => {
  load()
  loadJobs()
})
</script>

<template>
  <div class="split">
    <div class="pane">
      <slot />
      <p v-if="feedback" class="alert" :class="`alert-${feedback.tone}`" role="status">{{ feedback.text }}</p>
      <!-- once there are figures, a refused range is shown by the form so the dates stay editable -->
      <StateBlock :loading="loading" :error="data ? '' : error" @retry="load">
        <template v-if="data">
          <div class="overview">
            <form class="period" @submit.prevent="load">
              <h2>Trong khoảng thời gian</h2>
              <input v-model="range.from" name="from" type="date" class="input" aria-label="Từ ngày" />
              <input v-model="range.to" name="to" type="date" class="input" aria-label="Đến ngày" />
              <button type="submit" class="btn btn-sm">Xem</button>
              <button type="button" class="btn btn-sm" @click="preset(30)">30 ngày</button>
              <button type="button" class="btn btn-sm" @click="preset(365)">12 tháng</button>
              <p v-if="error" class="field-error" role="alert">{{ error }}</p>
            </form>
            <section aria-label="Lượt mượn và trả">
              <LoanChart :series="data.series" :loans="data.loans" :returns="data.returns">
                <span>{{ data.active_members }} bạn đọc có mượn</span>
                <span v-if="data.late_rate !== null">Trả muộn {{ data.late_rate.toLocaleString('vi-VN') }}% ({{ data.late_returns }}/{{ data.returns }})</span>
              </LoanChart>
            </section>
            <section class="stock" aria-label="Kho sách">
              <h2>{{ data.copies }} bản sách</h2>
              <div class="segments" aria-hidden="true"><i v-for="[kind, count] in stock.filter(part => part[1] > 0)" :key="kind" :class="kind" :style="{ flex: `${count} 1 0` }"></i></div>
              <dl class="figures">
                <div><i class="mark free"></i><dt>Còn trên kệ</dt><dd>{{ data.available }}</dd></div>
                <div><i class="mark out"></i><dt>Đang được mượn</dt><dd>{{ data.borrowed }}</dd></div>
                <div class="within"><i class="mark late"></i><dt>Trong đó quá hạn</dt><dd>{{ data.overdue }}</dd></div>
                <div><i class="mark held"></i><dt>Giữ chờ nhận</dt><dd>{{ stock[3][1] }}</dd></div>
                <div><i class="mark aside"></i><dt>Hỏng, bảo trì hoặc mất</dt><dd>{{ data.damaged_or_lost }}</dd></div>
                <div class="titles"><dt>Đầu sách</dt><dd>{{ data.titles }}</dd></div>
              </dl>
            </section>
          </div>

          <h2 class="work-title">Cần xử lý</h2>
          <p v-if="!groups.length" class="state">Không có phiếu quá hạn, sách sắp đến hạn hay yêu cầu nào đang chờ.</p>
          <div v-else class="work">
            <section v-for="group in groups" :key="group.title">
              <div class="group-head" :class="group.tone">
                <i></i><h3>{{ group.title }}</h3><span>{{ group.total }}</span><RouterLink v-if="group.total > group.items.length" :to="group.to">Xem tất cả</RouterLink>
              </div>
              <ul class="jobs">
                <li v-for="item in group.items" :key="item.key">
                  <button type="button" class="job" :data-key="item.key" :aria-pressed="item.key === job?.key" @click="pick(item)"
                    @keydown.down.prevent="move($event, 1)" @keydown.up.prevent="move($event, -1)">
                    <BookCover class="small" :book-id="item.bookId" /><span class="job-title">{{ item.title }}</span>
                    <span class="job-person">{{ item.person }}</span><span class="spine">{{ item.code }}</span><span class="tag" :class="`tag-${item.tone}`">{{ item.short }}</span>
                  </button>
                </li>
              </ul>
            </section>
          </div>

          <div class="columns rankings">
            <section>
              <h2>Được mượn nhiều</h2>
              <p v-if="!data.top_books.length" class="state">Chưa có lượt mượn.</p>
              <div v-for="item in data.top_books" :key="item.id" class="rank">
                <span>{{ item.name }}</span><span>{{ item.loans }}</span><i :style="{ width: share(item.loans, data.top_books, 'loans') }"></i>
              </div>
            </section>
            <section>
              <h2>Thể loại được mượn nhiều</h2>
              <p v-if="!data.categories.length" class="state">Chưa có lượt mượn.</p>
              <div v-for="item in data.categories" :key="item.name" class="rank">
                <span>{{ item.name }}</span><span>{{ item.loans }}</span><i :style="{ width: share(item.loans, data.categories, 'loans') }"></i>
              </div>
            </section>
            <section>
              <h2>Ít được mượn</h2>
              <div v-for="item in data.idle_books" :key="item.id" class="rank"><span>{{ item.name }}</span><span>{{ item.loans }}</span></div>
            </section>
            <section>
              <h2>Nhu cầu vượt số bản</h2>
              <p v-if="!data.demand.length" class="state">Không có đầu sách nào đang có hàng chờ.</p>
              <div v-for="item in data.demand" :key="item.id" class="rank">
                <RouterLink :to="{ name: 'copies', query: { book_id: item.id } }">{{ item.name }}</RouterLink><span>{{ item.waiting }} chờ / {{ item.copies }} bản</span>
              </div>
            </section>
          </div>
        </template>
      </StateBlock>
    </div>
    <SidePanel title="Chi tiết việc cần xử lý" :open="opened && !!job" @close="opened = false">
      <JobRecord v-if="data && job" :job="job" @renew="renewing = $event; feedback = null" />
    </SidePanel>
    <ConfirmDialog v-if="renewing" title="Gia hạn" confirm-label="Gia hạn" :busy="busy" @confirm="renew" @cancel="renewing = null">
      <p>Gia hạn sách “{{ renewing.book_name }}” đến {{ formatDate(renewing.renew_to) }}?</p>
    </ConfirmDialog>
  </div>
</template>
