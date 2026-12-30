<script setup>
import { computed, reactive, ref } from 'vue'
import { COPY_STATES } from '../lib/format'
import { session } from '../lib/session'
import { apiUrl, download, query } from '../services/api'

const REPORTS = {
  catalogue: ['Danh mục sách', ['q', 'status']],
  stock: ['Tồn kho theo đầu sách', ['q', 'status']],
  copies: ['Danh sách bản sao', ['q', 'state']],
  damaged: ['Sách hư hỏng, bảo trì, mất', ['q']],
  'open-loans': ['Sách đang mượn', ['book', 'reader', 'from', 'to']],
  overdue: ['Sách quá hạn', ['book', 'reader', 'from', 'to']],
  transactions: ['Lịch sử giao dịch', ['book', 'reader', 'from', 'to']],
  reservations: ['Thống kê đặt trước', []],
}
const filters = reactive({ name: 'catalogue', q: '', status: '', state: '', book: '', reader: '', from: '', to: '' })
const shown = computed(() => REPORTS[filters.name][1])

const path = format => {
  const values = { name: filters.name, format }
  for (const key of shown.value) values[key] = key === 'status' && filters[key] ? [filters[key]] : filters[key]
  return `/api/reports${query(values)}`
}
const link = format => apiUrl(path(format))

// the browser demo has no server to link to: it makes the file and saves it
const failure = ref('')
async function save(format) {
  failure.value = ''
  try {
    await download(path(format))
  } catch (error) {
    failure.value = Object.values(error.errors ?? {})[0] ?? error.message
  }
}
</script>

<template>
  <section class="page-form">
    <div class="page-head"><h1>Báo cáo</h1></div>
    <form class="form" @submit.prevent>
      <div class="field"><label class="label" for="name">Báo cáo</label>
        <select id="name" v-model="filters.name" class="input"><option v-for="(report, value) in REPORTS" :key="value" :value="value">{{ report[0] }}</option></select></div>
      <div v-if="shown.includes('q')" class="field"><label class="label" for="q">Từ khóa</label><input id="q" v-model="filters.q" class="input" maxlength="100" /></div>
      <div v-if="shown.includes('status')" class="field"><label class="label" for="status">Còn sách</label>
        <select id="status" v-model="filters.status" class="input"><option value="">Tất cả</option><option value="available">Còn sách</option><option value="out">Hết sách</option></select></div>
      <div v-if="shown.includes('state')" class="field"><label class="label" for="state">Trạng thái bản</label>
        <select id="state" v-model="filters.state" class="input"><option value="">Tất cả</option><option v-for="(label, value) in COPY_STATES" :key="value" :value="value">{{ label[0] }}</option></select></div>
      <template v-if="shown.includes('book')">
        <div class="field"><label class="label" for="book">Sách</label><input id="book" v-model="filters.book" class="input" maxlength="100" /></div>
        <div class="field"><label class="label" for="reader">Bạn đọc</label><input id="reader" v-model="filters.reader" class="input" maxlength="100" /></div>
        <div class="field"><label class="label" for="from">Ngày mượn từ</label><input id="from" v-model="filters.from" type="date" class="input" /></div>
        <div class="field"><label class="label" for="to">Đến</label><input id="to" v-model="filters.to" type="date" class="input" /></div>
      </template>
      <p v-if="failure" class="alert alert-error" role="alert">{{ failure }}</p>
      <div v-if="session.demo?.browser" class="actions">
        <button type="button" class="btn" @click="save('csv')">Tải CSV</button>
        <button type="button" class="btn btn-primary" @click="save('xlsx')">Tải Excel</button>
      </div>
      <div v-else class="actions">
        <a class="btn" :href="link('csv')" download>Tải CSV</a>
        <a class="btn btn-primary" :href="link('xlsx')" download>Tải Excel</a>
      </div>
    </form>
    <p class="hint">Mỗi file có tối đa 20.000 dòng. Mỗi lần xuất được ghi vào nhật ký.</p>
  </section>
</template>
