<script setup>
import { Pencil, Plus, Trash2 } from '@lucide/vue'
import { ref } from 'vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { useList } from '../lib/useList'
import { toast } from '../lib/toast'
import { request } from '../services/api'

const { filters, data, loading, error, reload, search, setPage, setLimit, refreshing, filtered, clear } = useList('/api/categories', { q: '' })
const target = ref(null)
const busy = ref(false)

async function remove() {
  busy.value = true
  try {
    await request(`/api/categories/${target.value.id}`, { method: 'DELETE' })
    toast(`Đã xóa thể loại ${target.value.name}.`)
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
  <section>
    <div class="page-head"><h1>Thể loại</h1><RouterLink class="btn btn-primary" to="/the-loai/them"><Plus :size="16" :stroke-width="1.75" aria-hidden="true" />Thêm thể loại</RouterLink></div>
    <form class="filters" @submit.prevent="search">
      <label class="grow">Từ khóa<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Mã hoặc tên thể loại" /></label>
      <button type="submit" class="btn">Tìm kiếm</button>
      <button v-if="filtered" type="button" class="link" @click="clear">Bỏ lọc</button>
    </form>
    <StateBlock :loading="loading" :refreshing="refreshing" :error="error" :empty="data?.total === 0" @retry="reload">
      <template v-if="data">
        <p class="count">Số thể loại tìm thấy: <strong>{{ data.total }}</strong></p>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Mã</th><th>Tên thể loại</th><th class="num">Thứ tự</th><th class="num">Số đầu sách</th><th class="row-actions"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            <tr v-for="item in data.items" :key="item.id">
              <td data-label="Mã" class="code">{{ item.code }}</td>
              <td data-label="Tên thể loại" data-lead>{{ item.name }}</td>
              <td data-label="Thứ tự" class="num">{{ item.position }}</td>
              <td data-label="Số đầu sách" class="num">{{ item.book_count }}</td>
              <td class="row-actions">
                <RouterLink class="btn-icon" :to="`/the-loai/${item.id}/sua`" aria-label="Sửa" v-tip="'Sửa'"><Pencil :size="16" :stroke-width="1.75" aria-hidden="true" /></RouterLink>
                <button type="button" class="btn-icon danger" aria-label="Xóa" v-tip="'Xóa'" @click="target = item"><Trash2 :size="16" :stroke-width="1.75" aria-hidden="true" /></button>
              </td>
            </tr>
          </tbody>
        </table></div>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    <ConfirmDialog v-if="target" title="Xóa thể loại" confirm-label="Xóa" danger :busy="busy" @confirm="remove" @cancel="target = null">
      <p>Xóa thể loại “{{ target.name }}” ({{ target.code }})? Không khôi phục được sau khi xóa.</p>
    </ConfirmDialog>
  </section>
</template>
