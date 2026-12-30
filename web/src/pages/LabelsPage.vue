<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import Barcode from '../components/Barcode.vue'
import StateBlock from '../components/StateBlock.vue'
import { query, request } from '../services/api'

// millimetres; the A4 layouts follow common 21 and 14 label sheets
const SHEETS = {
  a4x21: { name: 'A4, 21 nhãn 63,5 × 38,1 mm', columns: 3, rows: 7, width: 63.5, height: 38.1, top: 15.1, left: 7.2, gap: 2.5, page: 'A4' },
  a4x14: { name: 'A4, 14 nhãn 99,1 × 38,1 mm', columns: 2, rows: 7, width: 99.1, height: 38.1, top: 15.1, left: 4.6, gap: 2.5, page: 'A4' },
  roll: { name: 'Cuộn nhãn 50 × 30 mm', columns: 1, rows: 1, width: 50, height: 30, top: 0, left: 0, gap: 0, page: '50mm 30mm' },
}
const SAVED = 'label-sheet'

const route = useRoute()
const labels = ref([])
const chosen = ref([])
const loading = ref(true)
const error = ref('')
const total = ref(0)
const size = ref(SHEETS[localStorage.getItem(SAVED)] ? localStorage.getItem(SAVED) : 'a4x21')
const start = ref(1)

const sheet = computed(() => SHEETS[size.value])
const perSheet = computed(() => sheet.value.columns * sheet.value.rows)
// empty cells skip the labels already peeled off a part-used sheet
const pages = computed(() => {
  const skip = Math.min(Math.max(Math.trunc(start.value) || 1, 1), perSheet.value) - 1
  const cells = [...Array(skip).fill(null), ...labels.value.filter(label => chosen.value.includes(label.code))]
  return Array.from({ length: Math.ceil(cells.length / perSheet.value) }, (_, i) => cells.slice(i * perSheet.value, (i + 1) * perSheet.value))
})

// ?member_id for a library card, otherwise copies: ?copy_id, or the filters of the copy list
async function load() {
  error.value = ''
  try {
    const { book_id: bookId, copy_id: copyId, member_id: memberId, q, state } = route.query
    if (memberId) {
      const { member } = await request(`/api/lending/members/${memberId}`)
      labels.value = [{ code: member.card, title: member.name, sub: member.member_code ?? member.type_label }]
    } else {
      const copies = copyId
        ? { items: [await request(`/api/copies/${copyId}`)], total: 1 }
        : await request(`/api/copies${query({ book_id: bookId, q, state, limit: 200 })}`)
      total.value = copies.total
      labels.value = copies.items.map(c => ({ code: c.barcode, title: c.book_name, sub: `${c.copy_code} · kệ ${c.shelf || '—'}` }))
    }
    chosen.value = labels.value.map(label => label.code)
  } catch (failure) {
    error.value = failure.message
  } finally {
    loading.value = false
  }
}

const pageRule = document.createElement('style')
watch(size, value => {
  localStorage.setItem(SAVED, value)
  start.value = 1
  pageRule.textContent = `@page { size: ${SHEETS[value].page}; margin: 0; }`
})
onMounted(() => {
  pageRule.textContent = `@page { size: ${sheet.value.page}; margin: 0; }`
  document.head.append(pageRule)
  load()
})
onBeforeUnmount(() => pageRule.remove())
const print = () => window.print()
const toggleAll = () => { chosen.value = chosen.value.length === labels.value.length ? [] : labels.value.map(label => label.code) }
</script>

<template>
  <section class="labels-page">
    <div class="page-head no-print">
      <h1>In nhãn mã vạch</h1>
      <button type="button" class="btn btn-primary" :disabled="!chosen.length" @click="print">In {{ chosen.length || '' }} nhãn</button>
    </div>
    <StateBlock :loading="loading" :error="error" :empty="!labels.length" @retry="load">
      <div class="filters no-print">
        <label>Khổ giấy
          <select v-model="size" name="size" class="input">
            <option v-for="(option, value) in SHEETS" :key="value" :value="value">{{ option.name }}</option>
          </select>
        </label>
        <label v-if="perSheet > 1">Bắt đầu từ ô số
          <input v-model.number="start" name="start" type="number" min="1" :max="perSheet" class="input" />
        </label>
        <button type="button" class="link" @click="toggleAll">{{ chosen.length === labels.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả' }}</button>
      </div>
      <p class="hint no-print">
        {{ pages.length }} {{ size === 'roll' ? 'nhãn trên cuộn' : 'tờ' }}. Khi in, chọn tỷ lệ 100% và tắt tiêu đề, chân trang.
        <template v-if="total > labels.length">Đang hiện {{ labels.length }} trong {{ total }} bản, hãy lọc hẹp hơn để in phần còn lại.</template>
      </p>

      <ul class="labels no-print">
        <li v-for="label in labels" :key="label.code">
          <label class="label-card" :class="{ off: !chosen.includes(label.code) }">
            <input v-model="chosen" type="checkbox" :value="label.code" :aria-label="`In nhãn ${label.code}`" />
            <strong>{{ label.title }}</strong>
            <span>{{ label.sub }}</span>
            <Barcode :value="label.code" />
          </label>
        </li>
      </ul>

      <div class="print-sheets" aria-hidden="true">
        <div v-for="(cells, number) in pages" :key="number" class="print-sheet" :style="{
          paddingTop: `${sheet.top}mm`, paddingLeft: `${sheet.left}mm`, columnGap: `${sheet.gap}mm`,
          gridTemplateColumns: `repeat(${sheet.columns}, ${sheet.width}mm)`, gridAutoRows: `${sheet.height}mm`,
        }">
          <div v-for="(label, i) in cells" :key="i" class="print-label">
            <template v-if="label">
              <strong>{{ label.title }}</strong>
              <span>{{ label.sub }}</span>
              <Barcode :value="label.code" />
            </template>
          </div>
        </div>
      </div>
    </StateBlock>
  </section>
</template>
