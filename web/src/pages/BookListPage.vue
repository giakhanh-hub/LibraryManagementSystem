<script setup>
import { Copy, Pencil, Plus, Trash2 } from '@lucide/vue'
import { computed, ref } from 'vue'
import BookRecord from '../components/BookRecord.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import CopyCells from '../components/CopyCells.vue'
import FilterForm from '../components/FilterForm.vue'
import Pager from '../components/Pager.vue'
import SidePanel from '../components/SidePanel.vue'
import StateBlock from '../components/StateBlock.vue'
import Thumb from '../components/Thumb.vue'
import { useBook } from '../lib/books'
import { useList } from '../lib/useList'
import { toast } from '../lib/toast'
import { assetUrl, request } from '../services/api'

const { filters, data, loading, error, reload, search, setPage, setLimit, refreshing, filtered, clear } = useList('/api/books', { category_id: '', q: '', status: [] })
const categories = ref([])
const target = ref(null)
const busy = ref(false)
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
    toast(`Đã xóa sách ${target.value.name}.`)
    await reload()
  } catch (failure) {
    toast(failure.message, 'error')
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
    <FilterForm :filtered="filtered" @submit="search">
      <label class="grow">Từ khóa<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Tên, ISBN, kệ" /></label>
      <label>Thể loại
        <select v-model="filters.category_id" name="category_id" class="input" @change="search">
          <option value="">Tất cả</option>
          <option v-for="c in categories" :key="c.id" :value="String(c.id)">{{ c.name }}</option>
        </select>
      </label>
      <fieldset class="choices"><legend>Tình trạng</legend>
        <label><input v-model="filters.status" type="checkbox" value="available" @change="search" /> Còn sách</label>
        <label><input v-model="filters.status" type="checkbox" value="out" @change="search" /> Hết sách</label>
      </fieldset>
      <button type="submit" class="btn">Tìm kiếm</button>
      <button v-if="filtered" type="button" class="link" @click="clear">Bỏ lọc</button>
    </FilterForm>
    <StateBlock :loading="loading" :refreshing="refreshing" :error="error" :empty="data?.total === 0" @retry="reload">
      <template v-if="data">
        <p class="count">Số sách tìm thấy: <strong>{{ data.total }}</strong></p>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Tên sách</th><th>Thể loại</th><th>Vị trí</th><th>Còn lại</th><th class="row-actions"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            <tr v-for="book in data.items" :key="book.id" :class="{ chosen: book.id === chosen?.id }">
              <td data-label="Tên sách" data-lead><div class="with-cover"><Thumb :src="assetUrl('cover', book.cover)" :alt="`Bìa ${book.name}`" /><div><button type="button" class="row-title" @click="pick(book)" @keydown.down.prevent="move($event, 1)" @keydown.up.prevent="move($event, -1)">{{ book.name }}</button><small class="sub">{{ book.author }}</small></div></div></td>
              <td data-label="Thể loại">{{ book.category_name }}</td>
              <td data-label="Vị trí"><span v-if="book.shelves" class="shelf">{{ book.shelves }}</span><template v-else>—</template></td>
              <td data-label="Còn lại" class="nowrap"><span class="tag" :class="{ 'tag-ok': book.available }">{{ book.available ? `Còn ${book.available}/${book.quantity}` : 'Hết' }}</span> <CopyCells :total="book.quantity" :available="book.available" :borrowing="book.borrowing" /></td>
              <td class="row-actions">
                <RouterLink class="btn-icon" :to="{ name: 'copies', query: { book_id: book.id } }" aria-label="Bản sao" v-tip="'Bản sao'"><Copy :size="16" :stroke-width="1.75" aria-hidden="true" /></RouterLink>
                <RouterLink class="btn-icon" :to="`/sach/${book.id}/sua`" aria-label="Sửa" v-tip="'Sửa'"><Pencil :size="16" :stroke-width="1.75" aria-hidden="true" /></RouterLink>
                <button type="button" class="btn-icon danger" aria-label="Xóa" v-tip="'Xóa'" @click="target = book"><Trash2 :size="16" :stroke-width="1.75" aria-hidden="true" /></button>
              </td>
            </tr>
          </tbody>
        </table></div>
        <p class="cells-key"><span><i class="mark free"></i>Trên kệ</span><span><i class="mark out"></i>Đang mượn</span><span><i class="mark aside"></i>Giữ, bảo trì hoặc mất</span></p>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    </div>
    <SidePanel title="Chi tiết sách" :open="opened && !!record" @close="opened = false">
      <p v-if="recordError" class="alert alert-error" role="alert">{{ recordError }}</p>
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
      <p>Xóa sách “{{ target.name }}”? Không khôi phục được sau khi xóa.</p>
    </ConfirmDialog>
  </section>
</template>
