<script setup>
import { onMounted, ref } from 'vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { formatDateTime } from '../lib/format'
import { session } from '../lib/session'
import { request } from '../services/api'

const data = ref(null)
const error = ref('')
let page = 1

async function load() {
  error.value = ''
  try {
    data.value = await request(`/api/notifications?page=${page}`)
    session.unread = data.value.unread
  } catch (failure) {
    error.value = failure.message
  }
}
onMounted(load)

async function mark(path) {
  try {
    await request(path, { method: 'POST' })
    await load()
  } catch (failure) {
    error.value = failure.message
  }
}
function go(next) {
  page = next
  load()
}
</script>

<template>
  <section class="page-form">
    <div class="page-head">
      <h1>Thông báo</h1>
    </div>
    <StateBlock :loading="!data && !error" :error="error" :empty="data?.total === 0" empty-text="Chưa có thông báo." @retry="load">
      <template v-if="data">
        <div class="toolbar">
          <p class="muted">{{ data.unread }} thông báo chưa đọc</p>
          <button v-if="data.unread" type="button" class="btn btn-sm" @click="mark('/api/notifications/read-all')">Đánh dấu đã đọc tất cả</button>
        </div>
        <ul class="plain">
          <li v-for="item in data.items" :key="item.id">
            <p :class="{ muted: item.read_at }"><strong v-if="!item.read_at">{{ item.message }}</strong><template v-else>{{ item.message }}</template></p>
            <small class="muted">{{ formatDateTime(item.created_at) }}</small>
            <template v-if="!item.read_at">
              <span class="muted" aria-hidden="true"> · </span>
              <button type="button" class="link" @click="mark(`/api/notifications/${item.id}/read`)">Đánh dấu đã đọc</button>
            </template>
          </li>
        </ul>
        <Pager :data="data" :sizes="false" @page="go" />
      </template>
    </StateBlock>
  </section>
</template>
