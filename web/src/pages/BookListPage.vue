<script setup>
import { ref } from 'vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import Thumb from '../components/Thumb.vue'
import { useList } from '../lib/useList'
import { assetUrl, request } from '../services/api'

const { filters, data, loading, error, reload, search, setPage, setLimit } = useList('/api/books', { category_id: '', q: '', status: [] })
const categories = ref([])
const target = ref(null)
const busy = ref(false)
const feedback = ref(null)
request('/api/books').then(result => { categories.value = result.categories }).catch(() => {})

async function remove() {
  busy.value = true
  try {
    await request(`/api/books/${target.value.id}`, { method: 'DELETE' })
    feedback.value = { tone: 'success', text: `Đã xóa sách ${target.value.name}.` }
    await reload()
  } catch (failure) {
    feedback.value = { tone: 'error', text: failure.message }
  } finally {
    busy.value = false
    target.value = null
  }
}
</script>

<template>
  <section>
    <div class="page-head"><h1>Sách</h1><RouterLink class="btn btn-primary" to="/sach/them">Thêm sách</RouterLink></div>
    <form class="filters" @submit.prevent="search">
      <label>Thể loại
        <select v-model="filters.category_id" name="category_id" class="input">
          <option value="">Tất cả</option>
          <option v-for="c in categories" :key="c.id" :value="String(c.id)">{{ c.name }}</option>
        </select>
      </label>
      <label>Từ khóa<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Tên, tác giả, ISBN, từ khóa, kệ, mã bản" /></label>
      <fieldset class="choices"><legend>Tình trạng</legend>
        <label><input v-model="filters.status" type="checkbox" value="available" /> Còn sách</label>
        <label><input v-model="filters.status" type="checkbox" value="out" /> Hết sách</label>
      </fieldset>
      <button type="submit" class="btn">Tìm kiếm</button>
    </form>
    <p v-if="feedback" class="alert" :class="`alert-${feedback.tone}`" role="status">{{ feedback.text }}</p>
    <StateBlock :loading="loading" :error="error" :empty="data?.total === 0" @retry="reload">
      <template v-if="data">
        <p class="count">Số sách tìm thấy: <strong>{{ data.total }}</strong></p>
        <table class="table">
          <thead><tr><th>STT</th><th>Ảnh bìa</th><th>Tên sách</th><th>Tác giả</th><th>Thể loại</th><th>Vị trí</th><th class="num">Số bản</th><th class="num">Đang mượn</th><th>Còn lại</th><th>Thao tác</th></tr></thead>
          <tbody>
            <tr v-for="(book, index) in data.items" :key="book.id">
              <td data-label="STT">{{ (data.page - 1) * data.limit + index + 1 }}</td>
              <td data-label="Ảnh bìa"><Thumb :src="assetUrl('cover', book.cover)" :alt="`Bìa ${book.name}`" /></td>
              <td data-label="Tên sách">{{ book.name }}<small v-if="book.isbn" class="sub">ISBN {{ book.isbn }}</small></td>
              <td data-label="Tác giả">{{ book.author }}</td>
              <td data-label="Thể loại">{{ book.category_name }}</td>
              <td data-label="Vị trí"><span v-if="book.shelves" class="spine">{{ book.shelves }}</span><template v-else>—</template></td>
              <td data-label="Số bản" class="num">{{ book.quantity }}</td>
              <td data-label="Đang mượn" class="num">{{ book.borrowing }}</td>
              <td data-label="Còn lại"><span class="tag" :class="book.available ? 'tag-ok' : 'tag-muted'">{{ book.available ? `Còn ${book.available}` : 'Hết' }}</span></td>
              <td class="row-actions">
                <RouterLink class="btn btn-sm" :to="{ name: 'copies', query: { book_id: book.id } }">Bản sao</RouterLink>
                <RouterLink class="btn btn-sm" :to="`/sach/${book.id}/sua`">Sửa</RouterLink>
                <button type="button" class="btn btn-sm btn-quiet-danger" @click="target = book; feedback = null">Xóa</button>
              </td>
            </tr>
          </tbody>
        </table>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    <ConfirmDialog v-if="target" title="Xóa sách" confirm-label="Xóa" danger :busy="busy" @confirm="remove" @cancel="target = null">
      <p>Bạn có chắc chắn muốn xóa sách “{{ target.name }}”?</p>
    </ConfirmDialog>
  </section>
</template>
