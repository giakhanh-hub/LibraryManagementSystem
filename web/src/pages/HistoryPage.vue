<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppModal from '../components/AppModal.vue'
import FilterForm from '../components/FilterForm.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { formatDate, loanStatus, READER_TYPES, readerName } from '../lib/format'
import { query, request } from '../services/api'

const route = useRoute()
const router = useRouter()
const filters = reactive({ book: '', reader: '', from: '', to: '' })
const data = ref(null)
const loading = ref(false)
const error = ref('')
const errors = ref({})
const mode = ref(route.query.mode === 'reader' ? 'reader' : 'book')
const detail = ref(null)
const filtered = computed(() => Boolean(filters.book || filters.reader))
const byBook = computed(() => mode.value === 'book')

// default range: last 12 months, same as the API
function defaultRange() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
  const [year, month, day] = today.split('-').map(Number)
  const last = new Date(Date.UTC(year - 1, month, 0)).getUTCDate()
  return { from: `${year - 1}-${String(month).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`, to: today }
}
const applied = () => ({ book: route.query.book ?? '', reader: route.query.reader ?? '', ...defaultRange(), ...pick(route.query, ['from', 'to']) })
const pick = (source, keys) => Object.fromEntries(keys.filter(key => source[key]).map(key => [key, source[key]]))

let latest = 0
let opened = 0
async function load() {
  const call = ++latest
  Object.assign(filters, applied())
  loading.value = true
  error.value = ''
  errors.value = {}
  try {
    const result = await request(`/api/history${query({ ...applied(), mode: mode.value, page: route.query.page })}`)
    if (call === latest) data.value = { ...result, mode: mode.value }
  } catch (failure) {
    if (call !== latest) return
    data.value = null
    error.value = failure.message
    errors.value = failure.errors ?? {}
  } finally {
    if (call === latest) loading.value = false
  }
}
watch(() => route.query, next => {
  if (route.name !== 'history') return
  mode.value = next.mode === 'reader' ? 'reader' : 'book'
  load()
}, { immediate: true })

function search() {
  const next = { ...pick(filters, ['book', 'reader', 'from', 'to']), mode: mode.value }
  if (JSON.stringify(next) === JSON.stringify(route.query)) load()
  else router.push({ query: next })
}
const changeMode = event => router.push({ query: { ...route.query, mode: event.target.value, page: undefined } })
const setPage = page => router.push({ query: { ...route.query, page } })

async function openDetail(item) {
  const id = byBook.value ? { book_id: item.book_id } : { member_id: item.member_id }
  const title = byBook.value ? item.book_name : readerName(item)
  const call = ++opened
  detail.value = { title, byBook: byBook.value, items: null, error: '' }
  try {
    const result = await request(`/api/history${query({ ...applied(), mode: mode.value, ...id })}`)
    if (call === opened && detail.value) detail.value.items = result.items
  } catch (failure) {
    if (call === opened && detail.value) detail.value.error = failure.message
  }
}
</script>

<template>
  <section>
    <div class="page-head"><h1>Lịch sử mượn</h1></div>
    <FilterForm novalidate :filtered="filtered" @submit="search">
      <label>Sách<input v-model="filters.book" name="book" class="input" maxlength="100" placeholder="Tên sách hoặc ISBN" /></label>
      <label>Bạn đọc<input v-model="filters.reader" name="reader" class="input" maxlength="100" placeholder="Mã hoặc tên" /></label>
      <label class="half">Ngày mượn từ<input v-model="filters.from" name="from" type="date" class="input" :aria-invalid="!!errors.from" /></label>
      <label class="half">Đến<input v-model="filters.to" name="to" type="date" class="input" :aria-invalid="!!errors.to" /></label>
      <button type="submit" class="btn">Tìm kiếm</button>
    </FilterForm>
    <p v-for="(text, field) in errors" :key="field" class="field-error">{{ text }}</p>
    <div class="toolbar">
      <p class="count">{{ byBook ? 'Số đầu sách có lượt mượn' : 'Số bạn đọc có lượt mượn' }}: <strong>{{ loading || !data ? '—' : data.total }}</strong></p>
      <label>Hiển thị
        <select class="input input-inline" name="mode" :value="mode" @change="changeMode">
          <option value="book">Theo sách</option>
          <option value="reader">Theo bạn đọc</option>
        </select>
      </label>
    </div>
    <StateBlock :loading="loading" :error="Object.keys(errors).length ? '' : error" :empty="data?.total === 0 || Object.keys(errors).length > 0"
      :empty-text="Object.keys(errors).length ? 'Hãy sửa điều kiện tìm kiếm.' : 'Không tìm thấy lịch sử mượn phù hợp.'" @retry="load">
      <div v-if="data && data.mode === mode" class="table-wrap"><table class="table">
        <thead><tr>
          <th>{{ byBook ? 'Tên sách' : 'Bạn đọc' }}</th><th>{{ byBook ? 'Thể loại' : 'Loại' }}</th>
          <th class="num">Số lượt mượn</th><th class="num">Đang mượn</th><th class="num">Trả muộn</th><th>Mượn gần nhất</th><th class="row-actions"><span class="sr-only">Thao tác</span></th>
        </tr></thead>
        <tbody>
          <tr v-for="item in data.items" :key="byBook ? item.book_id : item.member_id">
            <td :data-label="byBook ? 'Sách' : 'Bạn đọc'" data-lead>{{ byBook ? item.book_name : readerName(item) }}</td>
            <td :data-label="byBook ? 'Thể loại' : 'Loại'">{{ byBook ? item.category_name : READER_TYPES[item.reader_type] }}</td>
            <td data-label="Số lượt mượn" class="num">{{ item.loan_count }}</td>
            <td data-label="Đang mượn" class="num">{{ item.borrowing_count }}</td>
            <td data-label="Trả muộn" class="num">{{ item.late_return_count }}</td>
            <td data-label="Mượn gần nhất">{{ formatDate(item.last_lent_on) }}</td>
            <td class="row-actions"><button type="button" class="btn btn-sm" @click="openDetail(item)">Chi tiết</button></td>
          </tr>
        </tbody>
      </table></div>
      <Pager v-if="data && data.mode === mode" :data="data" :sizes="false" @page="setPage" />
    </StateBlock>
    <AppModal v-if="detail" title="Chi tiết lịch sử mượn" wide @close="detail = null">
      <p><strong>{{ detail.title }}</strong><small v-if="detail.items" class="sub">{{ detail.items.length }} lượt mượn</small></p>
      <p v-if="detail.error" class="alert alert-error" role="alert">{{ detail.error }}</p>
      <p v-else-if="!detail.items" class="state" role="status">Đang tải…</p>
      <div v-else class="table-wrap"><table class="table">
        <thead><tr><th>{{ detail.byBook ? 'Bạn đọc' : 'Sách' }}</th><th>Ngày mượn</th><th>Hạn trả</th><th>Ngày trả</th><th class="num">Gia hạn</th><th>Tình trạng</th></tr></thead>
        <tbody>
          <tr v-for="loan in detail.items" :key="loan.id">
            <td :data-label="detail.byBook ? 'Bạn đọc' : 'Sách'" data-lead>{{ detail.byBook ? readerName(loan) : loan.book_name }}</td>
            <td data-label="Ngày mượn">{{ formatDate(loan.lent_on) }}</td>
            <td data-label="Hạn trả">{{ formatDate(loan.due_on) }}</td>
            <td data-label="Ngày trả">{{ formatDate(loan.returned_on) }}</td>
            <td data-label="Gia hạn" class="num">{{ loan.renewals }}</td>
            <td data-label="Tình trạng"><span class="tag" :class="`tag-${loanStatus(loan).tone}`">{{ loanStatus(loan).text }}</span></td>
          </tr>
        </tbody>
      </table></div>
    </AppModal>
  </section>
</template>
