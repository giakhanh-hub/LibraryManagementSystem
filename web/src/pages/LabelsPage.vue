<script setup>
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import Barcode from '../components/Barcode.vue'
import StateBlock from '../components/StateBlock.vue'
import { query, request } from '../services/api'

const route = useRoute()
const labels = ref([])
const loading = ref(true)
const error = ref('')

// ?book_id (all its copies), ?copy_id, or ?member_id for a library card
async function load() {
  error.value = ''
  try {
    const { book_id: bookId, copy_id: copyId, member_id: memberId } = route.query
    if (memberId) {
      const { member } = await request(`/api/lending/members/${memberId}`)
      labels.value = [{ code: member.card, title: member.name, sub: member.member_code ?? member.type_label }]
    } else {
      const data = await request(`/api/copies${query({ book_id: bookId, limit: 200 })}`)
      labels.value = data.items.filter(c => !copyId || String(c.id) === copyId)
        .map(c => ({ code: c.barcode, title: c.book_name, sub: `${c.copy_code} · kệ ${c.shelf || '—'}` }))
    }
  } catch (failure) {
    error.value = failure.message
  } finally {
    loading.value = false
  }
}
onMounted(load)
const print = () => window.print()
</script>

<template>
  <section>
    <div class="page-head no-print"><h1>In nhãn mã vạch</h1><button type="button" class="btn btn-primary" :disabled="!labels.length" @click="print">In</button></div>
    <StateBlock :loading="loading" :error="error" :empty="!labels.length" @retry="load">
      <div class="labels">
        <div v-for="label in labels" :key="label.code" class="label-card">
          <p><strong>{{ label.title }}</strong></p>
          <p>{{ label.sub }}</p>
          <Barcode :value="label.code" />
        </div>
      </div>
    </StateBlock>
  </section>
</template>
