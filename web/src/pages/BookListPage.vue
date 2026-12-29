<script setup>
import { Copy, Pencil, Plus, Trash2 } from '@lucide/vue'
import { computed, ref } from 'vue'
import BookRecord from '../components/BookRecord.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import CopyCells from '../components/CopyCells.vue'
import Pager from '../components/Pager.vue'
import SidePanel from '../components/SidePanel.vue'
import StateBlock from '../components/StateBlock.vue'
import Thumb from '../components/Thumb.vue'
import { useBook } from '../lib/books'
import { useList } from '../lib/useList'
import { assetUrl, request } from '../services/api'

const { filters, data, loading, error, reload, search, setPage, setLimit } = useList('/api/books', { category_id: '', q: '', status: [] })
const categories = ref([])
const target = ref(null)
const busy = ref(false)
const feedback = ref(null)
request('/api/books').then(result => { categories.value = result.categories }).catch(() => {})

const picked = ref(0)
const opened = ref(false)
const chosen = computed(() => data.value?.items.find(book => book.id === picked.value) ?? data.value?.items[0])
const { book: record, error: recordError } = useBook(() => chosen.value?.id)
function pick(book) {
  picked.value = book.id
  opened.value = true
}
function move(event, by) {
  const items = data.value.items
  const next = items[items.indexOf(chosen.value) + by]
  if (!next) return
  picked.value = next.id
  const row = event.currentTarget.closest('tr')
  ;(by > 0 ? row.nextElementSibling : row.previousElementSibling)?.querySelector('.row-title').focus()
}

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
  <section class="split">
    <div class="pane">
    <div class="page-head"><h1>Sách</h1><RouterLink class="btn btn-primary" to="/sach/them"><Plus :size="16" :stroke-width="1.75" aria-hidden="true" />Thêm sách</RouterLink></div>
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
          <thead><tr><th>Ảnh bìa</th><th>Tên sách</th><th>Thể loại</th><th>Vị trí</th><th>Số bản</th><th>Còn lại</th><th>Thao tác</th></tr></thead>
          <tbody>
            <tr v-for="book in data.items" :key="book.id" :class="{ chosen: book.id === chosen?.id }">
              <td data-label="Ảnh bìa"><Thumb :src="assetUrl('cover', book.cover)" :alt="`Bìa ${book.name}`" /></td>
              <td data-label="Tên sách"><button type="button" class="row-title" @click="pick(book)" @keydown.down.prevent="move($event, 1)" @keydown.up.prevent="move($event, -1)">{{ book.name }}</button><small class="sub">{{ book.author }}</small></td>
              <td data-label="Thể loại">{{ book.category_name }}</td>
              <td data-label="Vị trí"><span v-if="book.shelves" class="spine">{{ book.shelves }}</span><template v-else>—</template></td>
              <td data-label="Số bản"><CopyCells :total="book.quantity" :available="book.available" :borrowing="book.borrowing" /></td>
              <td data-label="Còn lại" class="nowrap"><span class="tag" :class="book.available ? 'tag-ok' : 'tag-muted'">{{ book.available ? `Còn ${book.available}/${book.quantity}` : 'Hết' }}</span></td>
              <td class="row-actions">
                <RouterLink class="btn-icon" :to="{ name: 'copies', query: { book_id: book.id } }" aria-label="Bản sao" title="Bản sao"><Copy :size="16" :stroke-width="1.5" aria-hidden="true" /></RouterLink>
                <RouterLink class="btn-icon" :to="`/sach/${book.id}/sua`" aria-label="Sửa" title="Sửa"><Pencil :size="16" :stroke-width="1.5" aria-hidden="true" /></RouterLink>
                <button type="button" class="btn-icon danger" aria-label="Xóa" title="Xóa" @click="target = book; feedback = null"><Trash2 :size="16" :stroke-width="1.5" aria-hidden="true" /></button>
              </td>
            </tr>
          </tbody>
        </table>
        <p class="cells-key"><span><i class="mark free"></i>Trên kệ</span><span><i class="mark out"></i>Đang mượn</span><span><i class="mark aside"></i>Giữ, bảo trì hoặc mất</span></p>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    </div>
    <SidePanel title="Chi tiết sách" :open="opened && !!record" @close="opened = false">
      <p v-if="recordError" class="record alert-error" role="alert">{{ recordError }}</p>
      <BookRecord v-else-if="record && chosen" :book="record">
        <template #actions>
          <div class="record-actions">
            <RouterLink class="btn btn-primary" :to="{ name: 'copies', query: { book_id: record.id } }">Quản lý bản sao</RouterLink>
            <RouterLink class="btn" :to="{ name: 'labels', query: { book_id: record.id } }">In nhãn</RouterLink>
          </div>
        </template>
      </BookRecord>
    </SidePanel>
    <ConfirmDialog v-if="target" title="Xóa sách" confirm-label="Xóa" danger :busy="busy" @confirm="remove" @cancel="target = null">
      <p>Bạn có chắc chắn muốn xóa sách “{{ target.name }}”?</p>
    </ConfirmDialog>
  </section>
</template>
