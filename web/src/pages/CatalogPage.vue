<script setup>
import { LayoutGrid, Rows3 } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppModal from '../components/AppModal.vue'
import BookCards from '../components/BookCards.vue'
import BookCover from '../components/BookCover.vue'
import BookRecord from '../components/BookRecord.vue'
import Pager from '../components/Pager.vue'
import SearchMode from '../components/SearchMode.vue'
import StateBlock from '../components/StateBlock.vue'
import { formatDate } from '../lib/format'
import { modelStatus } from '../lib/modelStatus'
import { session } from '../lib/session'
import { useList } from '../lib/useList'
import { request } from '../services/api'

const route = useRoute()
const router = useRouter()
const { filters, data, loading, error, reload, search, setPage, setLimit, refreshing, filtered, clear } = useList('/api/catalogue', { category_id: '', q: '', available: false, sort: 'newest', mode: 'keyword' })
const categories = ref([])
// browser demo: the model is downloaded on the first search by meaning
const modelProgress = computed(() => {
  if (!semantic.value || !(loading.value || refreshing.value)) return ''
  if (modelStatus.phase === 'download') return `Đang tải mô hình tìm kiếm: ${modelStatus.percent}% của 135 MB, chỉ tải ở lần đầu.`
  if (modelStatus.phase === 'prepare') return 'Đang chuẩn bị mô hình…'
  return modelStatus.phase === 'index' ? `Đang đọc mô tả sách: ${modelStatus.percent}%.` : ''
})
watch(data, value => { if (value) categories.value = value.categories })
const semantic = computed(() => filters.mode === 'semantic')
const ranked = computed(() => data.value?.search_mode === 'semantic')
function pickMode(mode) {
  filters.mode = mode
  search()
}
function pickTopic(id) {
  filters.category_id = id
  search()
}
const asList = ref(false)
const detail = ref(null)
const similar = ref([])
const detailError = ref('')
const reserved = ref('')
const busy = ref(false)

async function open(id) {
  detailError.value = ''
  reserved.value = ''
  similar.value = []
  try {
    detail.value = await request(`/api/catalogue/${id}`)
    similar.value = (await request(`/api/catalogue/${id}/similar`)).items
  } catch (failure) {
    detailError.value = failure.message
  }
}
// suggestions link to ?book=ID
watch(() => route.query.book, id => { if (id) open(id) }, { immediate: true })
function close() {
  detail.value = null
  if (route.query.book) {
    const { book, ...rest } = route.query
    router.replace({ query: rest })
  }
}

async function reserve() {
  busy.value = true
  detailError.value = ''
  try {
    const result = await request('/api/reservations', { method: 'POST', body: { book_id: detail.value.id } })
    reserved.value = result.position ? `Đã đặt trước. Bạn đang ở vị trí thứ ${result.position}.` : 'Đã đặt trước.'
    detail.value.my_reservation = result.state
    reload()
  } catch (failure) {
    detailError.value = failure.message
  } finally {
    busy.value = false
  }
}
const availability = book => book.available
  ? `Còn ${book.available}/${book.quantity}`
  : book.expected_date ? `Hết, dự kiến có lại ${formatDate(book.expected_date)}` : 'Hết'
</script>

<template>
  <section>
    <div class="page-head"><h1>Tra cứu sách</h1></div>
    <form class="catalog-search" role="search" @submit.prevent="search">
      <SearchMode :model-value="filters.mode" @update:model-value="pickMode" />
      <input v-model="filters.q" name="q" class="input grow" :maxlength="semantic ? 300 : 100" aria-label="Từ khóa" :placeholder="semantic ? 'Ví dụ: sách giúp tôi học cách quản lý chi tiêu' : 'Tên sách, tác giả hoặc ISBN'" enterkeyhint="search" />
      <select v-model="filters.category_id" name="category_id" class="input narrow" aria-label="Thể loại" @change="search">
        <option value="">Mọi thể loại</option>
        <option v-for="c in categories" :key="c.id" :value="String(c.id)">{{ c.name }}</option>
      </select>
      <button type="submit" class="btn btn-primary">Tìm kiếm</button>
      <p v-if="semantic" class="hint search-hint">Mô tả điều bạn muốn đọc bằng một câu, rồi nhấn Tìm kiếm. Sách sát nghĩa nhất đứng trước.<template v-if="session.demo?.browser"> Mô hình chạy ngay trên máy bạn, lần đầu cần tải khoảng 135 MB.</template></p>
    </form>
    <p v-if="modelProgress" class="alert" role="status">{{ modelProgress }} <button type="button" class="link" @click="pickMode('keyword')">Tìm theo từ khóa</button></p>
    <p v-if="data?.search_notice" class="alert" role="status">{{ data.search_notice }}</p>
    <p v-if="detailError && !detail" class="alert alert-error" role="alert">{{ detailError }}</p>
    <div class="catalog">
      <nav class="topic-list" aria-label="Lọc theo thể loại">
        <h2>Thể loại</h2>
        <button type="button" :aria-pressed="!filters.category_id" @click="pickTopic('')">Tất cả</button>
        <button v-for="c in categories" :key="c.id" type="button" :aria-pressed="filters.category_id === String(c.id)" @click="pickTopic(String(c.id))">{{ c.name }}</button>
      </nav>
      <div>
        <StateBlock :loading="loading" :refreshing="refreshing" :error="error" :empty="data?.total === 0" empty-text="Không tìm thấy sách phù hợp. Hãy thử từ khóa ngắn hơn hoặc" @retry="reload">
          <template #empty><button type="button" class="link" @click="clear">bỏ hết bộ lọc</button></template>
          <template v-if="data">
            <div class="toolbar">
              <p class="count">Số sách tìm thấy: <strong>{{ data.total }}</strong></p>
              <div class="toolbar-end">
                <label><input v-model="filters.available" type="checkbox" @change="search" /> Chỉ sách còn trên kệ</label>
                <select v-if="!ranked" v-model="filters.sort" name="sort" class="input" aria-label="Sắp xếp" @change="search">
                  <option value="newest">Mới nhập trước</option>
                  <option value="title">Theo tên sách</option>
                  <option value="author">Theo tác giả</option>
                  <option value="popular">Mượn nhiều trước</option>
                </select>
                <div class="switch" role="group" aria-label="Cách hiển thị">
                  <button type="button" class="btn-icon" :aria-pressed="!asList" aria-label="Xem bìa" v-tip="'Xem bìa'" @click="asList = false"><LayoutGrid :size="16" :stroke-width="1.75" aria-hidden="true" /></button>
                  <button type="button" class="btn-icon" :aria-pressed="asList" aria-label="Xem danh sách" v-tip="'Xem danh sách'" @click="asList = true"><Rows3 :size="16" :stroke-width="1.75" aria-hidden="true" /></button>
                </div>
              </div>
            </div>
            <ul v-if="!asList" class="cards catalog-cards">
              <li v-for="book in data.items" :key="book.id" :class="{ gone: !book.available }">
                <button type="button" class="open" @click="open(book.id)"><BookCover :cover="book.cover ?? ''" :name="book.name" /><span class="card-title" :title="book.name">{{ book.name }}</span></button>
                <small>{{ book.author }}</small>
                <p v-if="ranked && book.description" class="card-text">{{ book.description }}</p>
                <p class="card-foot"><span :class="book.available ? 'in-stock' : 'no-stock'">{{ availability(book) }}</span><span v-if="book.shelves" class="shelf" :aria-label="`Kệ ${book.shelves}`">{{ book.shelves }}</span></p>
              </li>
            </ul>
            <div v-else class="table-wrap"><table class="table">
              <thead><tr><th>Sách</th><th>Thể loại</th><th>Kệ</th><th>Số bản</th></tr></thead>
              <tbody>
                <tr v-for="book in data.items" :key="book.id">
                  <td data-label="Sách" data-lead><div class="with-cover"><BookCover class="small" :cover="book.cover ?? ''" /><div><button type="button" class="row-title" @click="open(book.id)">{{ book.name }}</button><small class="sub">{{ book.author }}</small></div></div></td>
                  <td data-label="Thể loại">{{ book.category_name }}<small v-if="ranked && book.description" class="sub card-text">{{ book.description }}</small></td>
                  <td data-label="Kệ"><span v-if="book.shelves" class="shelf">{{ book.shelves }}</span><template v-else>—</template></td>
                  <td data-label="Số bản"><span class="tag" :class="{ 'tag-ok': book.available }">{{ availability(book) }}</span></td>
                </tr>
              </tbody>
            </table></div>
            <Pager :data="data" @page="setPage" @limit="setLimit" />
          </template>
        </StateBlock>
      </div>
    </div>

    <AppModal v-if="detail" :key="detail.id" title="Chi tiết sách" sheet @close="close">
      <BookRecord :book="detail">
        <template #actions>
          <div class="record-actions">
            <p v-if="detailError" class="alert alert-error" role="alert">{{ detailError }}</p>
            <p v-if="reserved" class="alert alert-success" role="status">{{ reserved }}</p>
            <template v-else-if="!detail.available">
              <p v-if="detail.my_reservation" class="muted">Bạn đã đặt trước cuốn này.</p>
              <button v-else-if="session.user?.role === 'user'" type="button" class="btn btn-primary" :disabled="busy" @click="reserve">Đặt trước</button>
              <p v-else-if="!session.user"><RouterLink to="/dang-nhap">Đăng nhập</RouterLink> để đặt trước.</p>
            </template>
          </div>
        </template>
        <template v-if="similar.length">
          <h3>Sách gần nội dung</h3>
          <BookCards :books="similar" />
        </template>
      </BookRecord>
    </AppModal>
  </section>
</template>
