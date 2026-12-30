<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { COPY_STATES, RESERVATION_STATES, addDays, formatDate, formatDateTime, today } from '../lib/format'
import { toast } from '../lib/toast'
import { query, request } from '../services/api'
import BookCover from './BookCover.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import JobRecord from './JobRecord.vue'
import LoanChart from './LoanChart.vue'
import SidePanel from './SidePanel.vue'
import StateBlock from './StateBlock.vue'

const SHOWN = 8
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

const isPreset = days => range.to === today() && range.from === addDays(today(), 1 - days)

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
const listed = ref(false)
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
  listed.value = true
}
const groups = computed(() => {
  const { overdue, due_soon: soon, due_soon_days: days, reservations, damaged_or_lost: broken } = data.value
  return [
    { title: 'Quá hạn', tone: 'late', none: 'Không có phiếu nào quá hạn.', total: overdue, items: lists.overdue, to: { name: 'ledger', query: { status: 'overdue' } } },
    { title: `Đến hạn trong ${days} ngày`, tone: 'soon', none: `Không có phiếu nào đến hạn trong ${days} ngày tới.`, total: soon, items: lists.soon.filter(job => job.loan.days_left <= days), to: { name: 'ledger', query: { status: 'borrowing' } } },
    { title: 'Đặt trước', tone: 'hold', none: 'Không có yêu cầu nào đang chờ.', total: reservations, items: [...lists.ready, ...lists.waiting], to: { name: 'reservations' } },
    { title: 'Hỏng, bảo trì, mất', tone: 'broken', none: 'Không có bản nào hỏng, bảo trì hoặc mất.', total: broken, items: lists.broken, to: { name: 'copies', query: { state: 'maintenance' } } },
  ].map(group => ({ ...group, items: group.items.slice(0, SHOWN) }))
})
// opens on the first queue that has something in it
const chosenTab = ref('')
const tab = computed(() => groups.value.find(group => group.tone === chosenTab.value) ?? groups.value.find(group => group.total) ?? groups.value[0])
const job = computed(() => tab.value.items.find(item => item.key === picked.value) ?? tab.value.items[0])
function turn(event, by) {
  const next = groups.value[(groups.value.indexOf(tab.value) + by + groups.value.length) % groups.value.length]
  chosenTab.value = next.tone
  event.currentTarget.parentElement.children[groups.value.indexOf(next)].focus()
}
function pick(item) {
  picked.value = item.key
  opened.value = true
}
function move(event, by) {
  const buttons = [...event.currentTarget.closest('.jobs').querySelectorAll('.job')]
  const target = buttons[buttons.indexOf(event.currentTarget) + by]
  if (!target) return
  target.focus()
  picked.value = target.dataset.key
}

const renewing = ref(null)
const busy = ref(false)
async function renew() {
  const loan = renewing.value
  busy.value = true
  try {
    await request(`/api/loans/${loan.id}/renew`, { method: 'POST' })
    toast(`Đã gia hạn “${loan.book_name}” đến ${formatDate(loan.renew_to)}.`)
  } catch (failure) {
    toast(failure.message, 'error')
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
      <!-- once there are figures, a refused range is shown by the form so the dates stay editable -->
      <StateBlock :loading="loading" :error="data ? '' : error" @retry="load">
        <template v-if="data">
          <h2 class="sr-only">Cần xử lý</h2>
          <div class="work-tabs" role="tablist" aria-label="Cần xử lý">
            <button v-for="group in groups" :id="`tab-${group.tone}`" :key="group.tone" type="button" role="tab" :class="group.total && group.tone"
              :aria-selected="group === tab" :tabindex="group === tab ? 0 : -1" aria-controls="work" @click="chosenTab = group.tone"
              @keydown.right.prevent="turn($event, 1)" @keydown.left.prevent="turn($event, -1)">{{ group.title }}<b>{{ group.total }}</b></button>
          </div>
          <div id="work" role="tabpanel" :aria-labelledby="`tab-${tab.tone}`">
            <p v-if="!tab.total" class="state">{{ tab.none }}</p>
            <StateBlock v-else :loading="!listed" :rows="Math.min(tab.total, SHOWN)">
              <ul class="jobs">
                <li v-for="item in tab.items" :key="item.key">
                  <button type="button" class="job" :data-key="item.key" :aria-pressed="item.key === job?.key" @click="pick(item)"
                    @keydown.down.prevent="move($event, 1)" @keydown.up.prevent="move($event, -1)">
                    <BookCover class="small" :book-id="item.bookId" /><span class="job-title">{{ item.title }}</span>
                    <span class="job-person">{{ item.person }}</span><span class="code">{{ item.code }}</span><span class="tag" :class="`tag-${item.tone}`">{{ item.short }}</span>
                  </button>
                </li>
              </ul>
              <p v-if="tab.total > tab.items.length" class="work-more"><RouterLink :to="tab.to">Xem cả {{ tab.total }} mục</RouterLink></p>
            </StateBlock>
          </div>

          <form class="period" @submit.prevent="load">
            <h2>Trong khoảng thời gian</h2>
            <input v-model="range.from" name="from" type="date" class="input" aria-label="Từ ngày" />
            <input v-model="range.to" name="to" type="date" class="input" aria-label="Đến ngày" />
            <button type="submit" class="btn btn-sm">Xem</button>
            <span class="switch">
              <button type="button" :aria-pressed="isPreset(30)" @click="preset(30)">30 ngày</button>
              <button type="button" :aria-pressed="isPreset(365)" @click="preset(365)">12 tháng</button>
            </span>
          </form>
          <p v-if="error" class="field-error" role="alert">{{ error }}</p>
          <div class="overview">
            <section aria-label="Lượt mượn và trả">
              <LoanChart :series="data.series" :loans="data.loans" :returns="data.returns">
                <span>{{ data.active_members }} bạn đọc có mượn</span>
                <span v-if="data.late_rate !== null">Trả muộn {{ data.late_rate.toLocaleString('vi-VN') }}% ({{ data.late_returns }}/{{ data.returns }})</span>
              </LoanChart>
            </section>
            <section class="stock">
              <h3>{{ data.copies }} bản sách hiện có</h3>
              <div class="segments" aria-hidden="true"><i v-for="[kind, count] in stock.filter(part => part[1] > 0)" :key="kind" :class="kind" :style="{ flex: `${count} 1 0` }"></i></div>
              <dl class="figures">
                <div><dt><i class="mark free"></i>Còn trên kệ</dt><dd>{{ data.available }}</dd></div>
                <div><dt><i class="mark out"></i>Đang được mượn</dt><dd>{{ data.borrowed }}</dd></div>
                <div class="within"><dt><i class="mark late"></i>Trong đó quá hạn</dt><dd>{{ data.overdue }}</dd></div>
                <div><dt><i class="mark held"></i>Giữ chờ nhận</dt><dd>{{ stock[3][1] }}</dd></div>
                <div><dt><i class="mark aside"></i>Hỏng, bảo trì hoặc mất</dt><dd>{{ data.damaged_or_lost }}</dd></div>
                <div class="titles"><dt>Đầu sách</dt><dd>{{ data.titles }}</dd></div>
              </dl>
            </section>
          </div>

          <div class="columns">
            <section>
              <h2>Nhu cầu vượt số bản</h2>
              <p v-if="!data.demand.length" class="state">Không có đầu sách nào đang có hàng chờ.</p>
              <div v-for="item in data.demand" :key="item.id" class="rank">
                <RouterLink :to="{ name: 'copies', query: { book_id: item.id } }">{{ item.name }}</RouterLink><span>{{ item.waiting }} chờ, có {{ item.copies }} bản</span>
              </div>
            </section>
            <section>
              <h2>Sách được mượn nhiều</h2>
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
              <h2>Sách ít được mượn</h2>
              <div v-for="item in data.idle_books" :key="item.id" class="rank"><span>{{ item.name }}</span><span>{{ item.loans }}</span></div>
            </section>
          </div>
        </template>
      </StateBlock>
    </div>
    <SidePanel title="Chi tiết mục đang chọn" :open="opened && !!job" @close="opened = false">
      <JobRecord v-if="data && job" :job="job" @renew="renewing = $event" />
    </SidePanel>
    <ConfirmDialog v-if="renewing" title="Gia hạn" confirm-label="Gia hạn" :busy="busy" @confirm="renew" @cancel="renewing = null">
      <p>Gia hạn sách “{{ renewing.book_name }}” đến {{ formatDate(renewing.renew_to) }}?</p>
    </ConfirmDialog>
  </div>
</template>
