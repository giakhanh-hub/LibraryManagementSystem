<script setup>
import { onMounted, ref } from 'vue'
import BookCards from '../components/BookCards.vue'
import BookCover from '../components/BookCover.vue'
import Dashboard from '../components/Dashboard.vue'
import HeldLoans from '../components/HeldLoans.vue'
import { RESERVATION_STATES, formatDateTime } from '../lib/format'
import { session } from '../lib/session'
import { request } from '../services/api'

const admin = session.user.role === 'admin'
const day = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())
const mine = ref(null)
const holds = ref([])
const suggestions = ref(null)
const newest = ref([])
const error = ref('')
const feedback = ref(null)

async function load() {
  error.value = ''
  try {
    const [loans, waiting, advice] = await Promise.all([request('/api/my-loans'), request('/api/my-reservations'), request('/api/recommendations')])
    mine.value = loans
    holds.value = waiting.items.filter(item => item.state === 'waiting' || item.state === 'ready')
    suggestions.value = advice
  } catch (failure) {
    error.value = failure.message
  }
}
function renewed(result) {
  feedback.value = result
  load()
}
onMounted(() => {
  if (admin) return
  load()
  // an extra row, so a failure just leaves it out
  request('/api/catalogue').then(data => { newest.value = data.items.slice(0, 8) }).catch(() => {})
})
</script>

<template>
  <section v-if="admin">
    <Dashboard>
      <div class="page-head">
        <h1>Tổng quan</h1><span class="muted">{{ day }}</span>
        <div class="links"><RouterLink class="btn" to="/tra-sach">Trả sách</RouterLink><RouterLink class="btn btn-primary" to="/muon-sach">Mượn sách</RouterLink></div>
      </div>
    </Dashboard>
  </section>
  <section v-else>
    <div class="page-head"><h1>Trang chủ</h1><span class="muted">{{ day }}</span></div>
    <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
    <form class="scan-row home-search" role="search" @submit.prevent="$router.push({ name: 'catalog', query: { q: $event.target.q.value } })">
      <input name="q" class="input" maxlength="100" aria-label="Tìm sách" placeholder="Tên sách, tác giả, chủ đề" />
      <button type="submit" class="btn btn-primary">Tìm sách</button>
    </form>
    <template v-if="mine">
      <h2>Sách đang giữ</h2>
      <p v-if="feedback" class="alert" :class="`alert-${feedback.tone}`" role="status">{{ feedback.text }}</p>
      <p v-if="!mine.open.length" class="state">Bạn không giữ cuốn sách nào.</p>
      <HeldLoans v-else :loans="mine.open" @start="feedback = null" @done="renewed" />
      <template v-if="holds.length">
        <h2>Đang đặt trước</h2>
        <ul class="hold-list">
          <li v-for="item in holds" :key="item.id">
            <BookCover class="small" :book-id="item.book_id" />
            <div>{{ item.book_name }}<small class="sub">{{ item.state === 'ready' ? `Đến quầy nhận trước ${formatDateTime(item.expires_at)}` : `Bạn đứng thứ ${item.position} trong hàng chờ` }}</small></div>
            <span class="tag" :class="`tag-${RESERVATION_STATES[item.state][1]}`">{{ RESERVATION_STATES[item.state][0] }}</span>
          </li>
        </ul>
      </template>
      <p class="links">
        <RouterLink to="/sach-cua-toi">Thẻ bạn đọc và lịch sử mượn</RouterLink>
        <RouterLink to="/thong-bao">{{ session.unread }} thông báo chưa đọc</RouterLink>
      </p>
    </template>
    <template v-if="suggestions?.items.length">
      <h2>{{ suggestions.personal ? 'Gợi ý theo sách bạn đã đọc' : 'Đang được mượn nhiều' }}</h2>
      <BookCards class="six" :books="suggestions.items" />
    </template>
    <template v-if="newest.length">
      <h2>Mới nhập</h2>
      <ul class="shelf-row">
        <li v-for="book in newest" :key="book.id"><RouterLink :to="{ name: 'catalog', query: { book: book.id } }"><BookCover :cover="book.cover ?? ''" :name="book.name" /><span class="card-title">{{ book.name }}</span></RouterLink></li>
      </ul>
    </template>
  </section>
</template>
