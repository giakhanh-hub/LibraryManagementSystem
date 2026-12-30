<script setup>
import { reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppModal from '../components/AppModal.vue'
import FilterForm from '../components/FilterForm.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { CONDITIONS, COPY_STATES, today } from '../lib/format'
import { useList } from '../lib/useList'
import { toast } from '../lib/toast'
import { request } from '../services/api'

const route = useRoute()
const { filters, data, loading, error, reload, search, setPage, setLimit, refreshing, filtered, clear } = useList('/api/copies', { q: '', state: '', book_id: '' })
const book = ref(null)
const adding = ref(false)
const form = reactive({ count: '1', shelf: '', acquired_on: today(), condition: 'good' })
const errors = ref({})
const busy = ref(false)

watch(() => route.query.book_id, async id => {
  book.value = id ? await request(`/api/books/${id}`).catch(() => null) : null
  form.shelf = book.value?.shelf ?? ''
}, { immediate: true })

async function add() {
  busy.value = true
  errors.value = {}
  try {
    await request(`/api/books/${book.value.id}/copies`, { method: 'POST', body: form })
    toast(`Đã thêm ${form.count} bản.`)
    adding.value = false
    await reload()
  } catch (failure) {
    errors.value = { form: failure.message, ...failure.errors }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section>
    <div class="page-head">
      <h1>{{ book ? `Bản sao của ${book.name}` : 'Bản sao' }}</h1>
      <div v-if="book" class="links">
        <RouterLink class="btn" :to="{ name: 'labels', query: { book_id: book.id } }">In nhãn</RouterLink>
        <button type="button" class="btn btn-primary" @click="adding = true; errors = {}">Thêm bản</button>
      </div>
    </div>
    <p v-if="book" class="links"><RouterLink to="/ban-sao">Xem tất cả bản sao</RouterLink></p>
    <FilterForm :filtered="filtered" @submit="search">
      <label class="grow">Tìm<input v-model="filters.q" name="q" class="input" maxlength="100" placeholder="Mã vạch, mã bản, tên sách, kệ" /></label>
      <label>Trạng thái
        <select v-model="filters.state" name="state" class="input" @change="search">
          <option value="">Tất cả</option>
          <option v-for="(label, value) in COPY_STATES" :key="value" :value="value">{{ label[0] }}</option>
        </select>
      </label>
      <button type="submit" class="btn">Tìm kiếm</button>
      <button v-if="filtered" type="button" class="link" @click="clear">Bỏ lọc</button>
      <RouterLink v-if="!book && data?.total" class="btn" :to="{ name: 'labels', query: { q: filters.q || undefined, state: filters.state || undefined } }">In nhãn các bản đang lọc</RouterLink>
    </FilterForm>
    <StateBlock :loading="loading" :refreshing="refreshing" :error="error" :empty="data?.total === 0" @retry="reload">
      <template v-if="data">
        <p class="count">Số bản tìm thấy: <strong>{{ data.total }}</strong></p>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Mã bản</th><th>Sách</th><th>Mã vạch</th><th>Kệ</th><th>Tình trạng</th><th>Trạng thái</th><th class="row-actions"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            <tr v-for="copy in data.items" :key="copy.id">
              <td data-label="Mã bản"><span class="code">{{ copy.copy_code }}</span></td>
              <td data-label="Sách" data-lead>{{ copy.book_name }}</td>
              <td data-label="Mã vạch" class="code">{{ copy.barcode }}</td>
              <td data-label="Kệ"><span v-if="copy.shelf" class="shelf">{{ copy.shelf }}</span><template v-else>—</template></td>
              <td data-label="Tình trạng">{{ CONDITIONS[copy.condition] }}</td>
              <td data-label="Trạng thái"><span class="tag" :class="`tag-${COPY_STATES[copy.state][1]}`">{{ COPY_STATES[copy.state][0] }}</span></td>
              <td class="row-actions"><RouterLink class="btn btn-sm" :to="`/ban-sao/${copy.id}`">Chi tiết</RouterLink></td>
            </tr>
          </tbody>
        </table></div>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    <AppModal v-if="adding" title="Thêm bản sao" @close="adding = false">
      <p v-if="errors.form" class="alert alert-error" role="alert">{{ errors.form }}</p>
      <form class="form stacked" novalidate @submit.prevent="add">
        <div class="group"><label for="count">Số bản</label><input id="count" v-model="form.count" class="input" inputmode="numeric" /></div>
        <div class="group"><label for="shelf">Vị trí kệ</label><input id="shelf" v-model="form.shelf" class="input" maxlength="20" /></div>
        <div class="group"><label for="acquired">Ngày nhập</label><input id="acquired" v-model="form.acquired_on" type="date" class="input" /></div>
        <div class="group"><label for="condition">Tình trạng</label>
          <select id="condition" v-model="form.condition" class="input"><option value="good">Tốt</option><option value="worn">Cũ</option></select>
        </div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="busy">Thêm bản</button>
      </form>
    </AppModal>
  </section>
</template>
