<script setup>
import { ref } from 'vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { useList } from '../lib/useList'
import { request } from '../services/api'

const { filters, data, loading, error, reload, search, setPage, setLimit } = useList('/api/categories', { q: '' })
const target = ref(null)
const busy = ref(false)
const feedback = ref(null)

async function remove() {
  busy.value = true
  try {
    await request(`/api/categories/${target.value.id}`, { method: 'DELETE' })
    feedback.value = { tone: 'success', text: `Đã xóa thể loại ${target.value.name}.` }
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
    <div class="page-head"><h1>Thể loại</h1><RouterLink class="btn btn-primary" to="/the-loai/them">Thêm thể loại</RouterLink></div>
    <form class="filters" @submit.prevent="search">
      <label>Từ khóa<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Mã hoặc tên thể loại" /></label>
      <button type="submit" class="btn">Tìm kiếm</button>
    </form>
    <p v-if="feedback" class="alert" :class="`alert-${feedback.tone}`" role="status">{{ feedback.text }}</p>
    <StateBlock :loading="loading" :error="error" :empty="data?.total === 0" @retry="reload">
      <template v-if="data">
        <p class="count">Số thể loại tìm thấy: <strong>{{ data.total }}</strong></p>
        <table class="table">
          <thead><tr><th>STT</th><th>Mã</th><th>Tên thể loại</th><th class="num">Thứ tự</th><th class="num">Số đầu sách</th><th>Thao tác</th></tr></thead>
          <tbody>
            <tr v-for="(item, index) in data.items" :key="item.id">
              <td data-label="STT">{{ (data.page - 1) * data.limit + index + 1 }}</td>
              <td data-label="Mã">{{ item.code }}</td>
              <td data-label="Tên thể loại">{{ item.name }}</td>
              <td data-label="Thứ tự" class="num">{{ item.position }}</td>
              <td data-label="Số đầu sách" class="num">{{ item.book_count }}</td>
              <td class="row-actions">
                <RouterLink class="btn btn-sm" :to="`/the-loai/${item.id}/sua`">Sửa</RouterLink>
                <button type="button" class="btn btn-sm btn-quiet-danger" @click="target = item; feedback = null">Xóa</button>
              </td>
            </tr>
          </tbody>
        </table>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    <ConfirmDialog v-if="target" title="Xóa thể loại" confirm-label="Xóa" danger :busy="busy" @confirm="remove" @cancel="target = null">
      <p>Bạn có chắc chắn muốn xóa thể loại “{{ target.name }}” ({{ target.code }})?</p>
    </ConfirmDialog>
  </section>
</template>
