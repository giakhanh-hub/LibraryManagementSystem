<script setup>
import { ref, watch } from 'vue'
import AppModal from '../components/AppModal.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import Thumb from '../components/Thumb.vue'
import { formatDate } from '../lib/format'
import { useList } from '../lib/useList'
import { assetUrl, request } from '../services/api'

const { filters, data, loading, error, reload, search, setPage, setLimit } = useList('/api/catalogue', { category_id: '', q: '', available: false })
const categories = ref([])
watch(data, value => { if (value) categories.value = value.categories })
const detail = ref(null)
const detailError = ref('')

async function open(book) {
  detailError.value = ''
  try {
    detail.value = await request(`/api/catalogue/${book.id}`)
  } catch (failure) {
    detailError.value = failure.message
  }
}
const availability = book => book.available
  ? `Còn ${book.available} / ${book.quantity}`
  : book.expected_date ? `Hết — dự kiến có lại ${formatDate(book.expected_date)}` : 'Hết'
</script>

<template>
  <section>
    <h1>Tra cứu sách</h1>
    <form class="filters" @submit.prevent="search">
      <label>Thể loại
        <select v-model="filters.category_id" name="category_id" class="input">
          <option value="">Tất cả</option>
          <option v-for="c in categories" :key="c.id" :value="String(c.id)">{{ c.name }}</option>
        </select>
      </label>
      <label>Từ khóa<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Tên, tác giả, ISBN, nhà xuất bản" /></label>
      <label class="check"><input v-model="filters.available" type="checkbox" /> Chỉ sách còn có thể mượn</label>
      <button type="submit" class="btn">Tìm kiếm</button>
    </form>
    <p v-if="detailError" class="alert alert-error" role="alert">{{ detailError }}</p>
    <StateBlock :loading="loading" :error="error" :empty="data?.total === 0" empty-text="Không tìm thấy sách phù hợp." @retry="reload">
      <template v-if="data">
        <p class="count">Số sách tìm thấy: <strong>{{ data.total }}</strong></p>
        <table class="table">
          <thead><tr><th>Ảnh bìa</th><th>Tên sách</th><th>Tác giả</th><th>Thể loại</th><th>NXB / năm</th><th>Vị trí kệ</th><th>Tình trạng</th></tr></thead>
          <tbody>
            <tr v-for="book in data.items" :key="book.id">
              <td data-label="Ảnh bìa"><Thumb :src="assetUrl('cover', book.cover)" :alt="`Bìa ${book.name}`" /></td>
              <td data-label="Tên sách"><button type="button" class="link" @click="open(book)">{{ book.name }}</button></td>
              <td data-label="Tác giả">{{ book.author }}</td>
              <td data-label="Thể loại">{{ book.category_name }}</td>
              <td data-label="NXB / năm">{{ [book.publisher, book.year].filter(Boolean).join(', ') || '—' }}</td>
              <td data-label="Vị trí kệ" class="nowrap">{{ book.shelf || '—' }}</td>
              <td data-label="Tình trạng"><span class="tag" :class="book.available ? 'tag-ok' : 'tag-muted'">{{ availability(book) }}</span></td>
            </tr>
          </tbody>
        </table>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    <AppModal v-if="detail" title="Chi tiết sách" @close="detail = null">
      <img v-if="detail.cover" class="image-full detail-cover" :src="assetUrl('cover', detail.cover)" :alt="`Bìa ${detail.name}`" />
      <dl class="summary">
        <dt>Tên sách</dt><dd>{{ detail.name }}</dd>
        <dt>Tác giả</dt><dd>{{ detail.author }}</dd>
        <dt>ISBN</dt><dd>{{ detail.isbn || '—' }}</dd>
        <dt>Thể loại</dt><dd>{{ detail.category_name }}</dd>
        <dt>Nhà xuất bản</dt><dd>{{ detail.publisher || '—' }}</dd>
        <dt>Năm xuất bản</dt><dd>{{ detail.year || '—' }}</dd>
        <dt>Vị trí kệ</dt><dd>{{ detail.shelf || '—' }}</dd>
        <dt>Mô tả</dt><dd class="pre">{{ detail.description || '—' }}</dd>
        <dt>Tình trạng</dt><dd>{{ availability(detail) }}</dd>
      </dl>
    </AppModal>
  </section>
</template>
