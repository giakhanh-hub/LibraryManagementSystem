<script setup>
import { onMounted, ref } from 'vue'
import BookCards from '../components/BookCards.vue'
import Dashboard from '../components/Dashboard.vue'
import { formatDate } from '../lib/format'
import { session } from '../lib/session'
import { request } from '../services/api'

const admin = session.user.role === 'admin'
const mine = ref(null)
const suggestions = ref(null)
const error = ref('')

onMounted(async () => {
  if (admin) return
  try {
    ;[mine.value, suggestions.value] = await Promise.all([request('/api/my-loans'), request('/api/recommendations')])
  } catch (failure) {
    error.value = failure.message
  }
})
</script>

<template>
  <section v-if="admin">
    <div class="page-head">
      <h1>Tổng quan</h1>
      <div class="links"><RouterLink class="btn btn-primary" to="/muon-sach">Mượn sách</RouterLink><RouterLink class="btn" to="/tra-sach">Trả sách</RouterLink></div>
    </div>
    <Dashboard />
  </section>
  <section v-else>
    <h1>Trang chủ</h1>
    <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
    <form class="scan-row" role="search" @submit.prevent="$router.push({ name: 'catalog', query: { q: $event.target.q.value } })">
      <input name="q" class="input" maxlength="100" aria-label="Tìm sách" placeholder="Tên sách, tác giả, chủ đề" />
      <button type="submit" class="btn btn-primary">Tìm sách</button>
    </form>
    <p v-if="mine" class="links">
      <RouterLink to="/sach-cua-toi">Đang mượn {{ mine.summary.open_count }} cuốn<template v-if="mine.summary.nearest_due">, hạn gần nhất {{ formatDate(mine.summary.nearest_due) }}</template></RouterLink>
      <span v-if="mine.summary.overdue_count" class="tag tag-danger">{{ mine.summary.overdue_count }} cuốn quá hạn</span>
      <RouterLink to="/thong-bao">{{ session.unread }} thông báo chưa đọc</RouterLink>
    </p>
    <template v-if="suggestions?.items.length">
      <h2>{{ suggestions.personal ? 'Gợi ý theo sách bạn đã đọc' : 'Đang được mượn nhiều' }}</h2>
      <BookCards :books="suggestions.items" />
    </template>
  </section>
</template>
