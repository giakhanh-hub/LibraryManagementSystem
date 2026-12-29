<script setup>
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppModal from '../components/AppModal.vue'
import BookCards from '../components/BookCards.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import Thumb from '../components/Thumb.vue'
import { COPY_STATES, formatDate } from '../lib/format'
import { session } from '../lib/session'
import { useList } from '../lib/useList'
import { assetUrl, request } from '../services/api'

const route = useRoute()
const router = useRouter()
const { filters, data, loading, error, reload, search, setPage, setLimit } = useList('/api/catalogue', { category_id: '', q: '', available: false, sort: 'newest' })
const categories = ref([])
watch(data, value => { if (value) categories.value = value.categories })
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
  ? `Còn ${book.available} / ${book.quantity}`
  : book.expected_date ? `Hết, dự kiến có lại ${formatDate(book.expected_date)}` : 'Hết'
</script>

<template>
  <section>
    <h1>Tra cứu sách</h1>
    <form class="filters" @submit.prevent="search">
      <label>Từ khóa<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Tên, tác giả, ISBN, chủ đề, kệ" /></label>
      <label>Thể loại
        <select v-model="filters.category_id" name="category_id" class="input" @change="search">
          <option value="">Tất cả</option>
          <option v-for="c in categories" :key="c.id" :value="String(c.id)">{{ c.name }}</option>
        </select>
      </label>
      <label>Sắp xếp
        <select v-model="filters.sort" name="sort" class="input" @change="search">
          <option value="newest">Mới nhập</option>
          <option value="title">Tên sách</option>
          <option value="author">Tác giả</option>
          <option value="popular">Được mượn nhiều</option>
        </select>
      </label>
      <label class="check"><input v-model="filters.available" type="checkbox" @change="search" /> Chỉ sách còn trên kệ</label>
      <button type="submit" class="btn">Tìm kiếm</button>
    </form>
    <p v-if="detailError && !detail" class="alert alert-error" role="alert">{{ detailError }}</p>
    <StateBlock :loading="loading" :error="error" :empty="data?.total === 0" empty-text="Không tìm thấy sách phù hợp. Hãy thử từ khóa ngắn hơn hoặc bỏ bớt bộ lọc." @retry="reload">
      <template v-if="data">
        <p class="count">Số sách tìm thấy: <strong>{{ data.total }}</strong></p>
        <ul class="results">
          <li v-for="book in data.items" :key="book.id">
            <Thumb :src="assetUrl('cover', book.cover)" :alt="`Bìa ${book.name}`" />
            <div class="result-main">
              <button type="button" class="link book-title" @click="open(book.id)">{{ book.name }}</button>
              <p class="muted">{{ book.author }} · {{ book.category_name }}</p>
            </div>
            <div class="result-side">
              <span class="tag" :class="book.available ? 'tag-ok' : 'tag-muted'">{{ availability(book) }}</span>
              <span v-if="book.shelves" class="spine" :aria-label="`Kệ ${book.shelves}`">{{ book.shelves }}</span>
            </div>
          </li>
        </ul>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>

    <AppModal v-if="detail" :key="detail.id" title="Chi tiết sách" wide @close="close">
      <div class="book-detail">
        <img v-if="detail.cover" class="detail-cover" :src="assetUrl('cover', detail.cover)" :alt="`Bìa ${detail.name}`" />
        <div>
          <h3>{{ detail.name }}</h3>
          <p class="muted">{{ detail.author }}</p>
          <p>{{ availability(detail) }}<template v-if="detail.waiting"> · {{ detail.waiting }} người đang chờ</template></p>
          <p v-if="detail.description" class="pre">{{ detail.description }}</p>
          <dl class="summary">
            <dt>ISBN</dt><dd>{{ detail.isbn || '—' }}</dd>
            <dt>Thể loại</dt><dd>{{ detail.category_name }}</dd>
            <dt>Nhà xuất bản</dt><dd>{{ [detail.publisher, detail.year].filter(Boolean).join(', ') || '—' }}</dd>
          </dl>
        </div>
      </div>
      <ul v-if="detail.copies.length" class="plain">
        <li v-for="copy in detail.copies" :key="copy.copy_code">
          <span class="spine">{{ copy.shelf || copy.copy_code }}</span> {{ copy.copy_code }} · {{ COPY_STATES[copy.state][0] }}
        </li>
      </ul>
      <p v-if="detailError" class="alert alert-error" role="alert">{{ detailError }}</p>
      <p v-if="reserved" class="alert alert-success" role="status">{{ reserved }}</p>
      <template v-else-if="!detail.available">
        <p v-if="detail.my_reservation" class="muted">Bạn đã đặt trước cuốn này.</p>
        <button v-else-if="session.user?.role === 'user'" type="button" class="btn btn-primary" :disabled="busy" @click="reserve">Đặt trước</button>
        <p v-else-if="!session.user"><RouterLink to="/dang-nhap">Đăng nhập</RouterLink> để đặt trước.</p>
      </template>
      <template v-if="similar.length">
        <h2>Sách gần nội dung</h2>
        <BookCards :books="similar" />
      </template>
    </AppModal>
  </section>
</template>
