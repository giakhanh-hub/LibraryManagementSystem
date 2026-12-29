<script setup>
import { onMounted, ref } from 'vue'
import StateBlock from '../components/StateBlock.vue'
import { READER_TYPES } from '../lib/format'
import { request } from '../services/api'

const POLICY = { max_open: 'Số cuốn tối đa', loan_days: 'Số ngày mượn', renewal_days: 'Số ngày mỗi lần gia hạn', max_renewals: 'Số lần gia hạn' }
const SETTINGS = { hold_hours: 'Số giờ giữ sách đặt trước', max_reservations: 'Số yêu cầu đặt trước mỗi người', due_soon_days: 'Nhắc trước hạn trả (ngày)' }

const form = ref(null)
const error = ref('')
const errors = ref({})
const feedback = ref(null)
const busy = ref(false)

async function load() {
  error.value = ''
  try {
    const data = await request('/api/settings')
    form.value = { policies: Object.fromEntries(data.policies.map(p => [p.member_type, p])), settings: data.settings }
  } catch (failure) {
    error.value = failure.message
  }
}
onMounted(load)

async function save() {
  busy.value = true
  errors.value = {}
  feedback.value = null
  try {
    await request('/api/settings', { method: 'POST', body: form.value })
    feedback.value = { tone: 'success', text: 'Đã lưu quy định. Phiếu đã lập giữ nguyên hạn trả.' }
  } catch (failure) {
    errors.value = failure.errors ?? {}
    feedback.value = { tone: 'error', text: failure.message }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="page-form">
    <div class="page-head"><h1>Quy định mượn</h1></div>
    <StateBlock :loading="!form && !error" :error="error" @retry="load">
      <form v-if="form" class="form" novalidate @submit.prevent="save">
        <p v-if="feedback" class="alert" :class="`alert-${feedback.tone}`" role="status">{{ feedback.text }}</p>
        <fieldset v-for="(label, type) in READER_TYPES" :key="type" class="panel">
          <legend>{{ label }}</legend>
          <div v-for="(text, field) in POLICY" :key="field" class="field">
            <label class="label" :for="`${type}-${field}`">{{ text }}</label>
            <div><input :id="`${type}-${field}`" v-model="form.policies[type][field]" class="input" inputmode="numeric" :aria-invalid="!!errors[`${type}.${field}`]" />
              <p v-if="errors[`${type}.${field}`]" class="field-error">{{ errors[`${type}.${field}`] }}</p></div>
          </div>
        </fieldset>
        <fieldset class="panel">
          <legend>Đặt trước và nhắc hạn</legend>
          <div v-for="(text, field) in SETTINGS" :key="field" class="field">
            <label class="label" :for="field">{{ text }}</label>
            <div><input :id="field" v-model="form.settings[field]" class="input" inputmode="numeric" :aria-invalid="!!errors[field]" />
              <p v-if="errors[field]" class="field-error">{{ errors[field] }}</p></div>
          </div>
        </fieldset>
        <div class="actions"><button type="submit" class="btn btn-primary" :disabled="busy">Lưu quy định</button></div>
      </form>
    </StateBlock>
  </section>
</template>
