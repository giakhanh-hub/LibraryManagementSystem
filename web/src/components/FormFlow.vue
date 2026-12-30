<script setup>
// enter -> confirm -> done, used by all create/edit pages
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue'
import FilePicker from './FilePicker.vue'
import SecretInput from './SecretInput.vue'
import Thumb from './Thumb.vue'

const props = defineProps({
  // { name, label, type, options, required, hint, max, current (image URL) }
  fields: { type: Array, required: true },
  initial: { type: Object, default: () => ({}) },
  // (values, validateOnly) => Promise; values includes chosen File objects.
  submit: { type: Function, required: true },
  saveLabel: { type: String, required: true },
  doneMessage: { type: [String, Function], required: true },
})

const step = ref('input')
const busy = ref(false)
const message = ref('')
const errors = ref({})
const result = ref(null)
const previews = reactive({})
const values = reactive(Object.fromEntries(props.fields.map(f => [f.name, f.type === 'file' ? null : String(props.initial[f.name] ?? '')])))

function revoke(name) {
  if (previews[name]) URL.revokeObjectURL(previews[name])
  delete previews[name]
}
function pick(name, event) {
  revoke(name)
  values[name] = event.target.files[0] ?? null
  if (values[name]) previews[name] = URL.createObjectURL(values[name])
}
function reset() {
  for (const field of props.fields) {
    revoke(field.name)
    values[field.name] = field.type === 'file' ? null : ''
  }
  errors.value = {}
  message.value = ''
  step.value = 'input'
}
onBeforeUnmount(() => Object.keys(previews).forEach(revoke))

const shown = field => {
  const value = values[field.name]
  if (field.type === 'password') return value ? '•'.repeat(value.length) : '(không đổi)'
  if (field.options) return field.options.find(o => String(o.value) === value)?.label ?? '—'
  return value || '—'
}
const steps = computed(() => [['input', 'Nhập thông tin'], ['confirm', 'Xác nhận'], ['done', 'Hoàn tất']])

async function send(validateOnly) {
  if (busy.value) return
  busy.value = true
  message.value = ''
  errors.value = {}
  try {
    const data = await props.submit({ ...values }, validateOnly)
    if (validateOnly) step.value = 'confirm'
    else {
      result.value = data
      step.value = 'done'
    }
  } catch (failure) {
    errors.value = failure.errors ?? {}
    message.value = failure.message
    step.value = 'input'
    // to the first field that has to change
    nextTick(() => document.querySelector('.form [aria-invalid="true"]')?.focus())
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <ol class="steps" aria-label="Các bước">
    <li v-for="([key, label], index) in steps" :key="key" :aria-current="step === key ? 'step' : undefined">{{ index + 1 }}. {{ label }}</li>
  </ol>
  <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>

  <form v-if="step === 'input'" class="form" novalidate @submit.prevent="send(true)">
    <div v-for="field in fields" :key="field.name" class="field">
      <component :is="field.type === 'radio' ? 'span' : 'label'" class="label" :for="`f-${field.name}`">
        {{ field.label }} <span v-if="field.required" class="required" aria-hidden="true">*</span>
      </component>
      <div>
        <select v-if="field.type === 'select'" :id="`f-${field.name}`" v-model="values[field.name]" :name="field.name" class="input" :aria-invalid="!!errors[field.name]">
          <option value="">Chọn</option>
          <option v-for="option in field.options" :key="option.value" :value="String(option.value)">{{ option.label }}</option>
        </select>
        <div v-else-if="field.type === 'radio'" class="choices" role="radiogroup" :aria-label="field.label">
          <label v-for="option in field.options" :key="option.value">
            <input v-model="values[field.name]" type="radio" :name="field.name" :value="String(option.value)" /> {{ option.label }}
          </label>
        </div>
        <textarea v-else-if="field.type === 'textarea'" :id="`f-${field.name}`" v-model="values[field.name]" :name="field.name" class="input" rows="4" :aria-invalid="!!errors[field.name]"></textarea>
        <template v-else-if="field.type === 'file'">
          <Thumb v-if="previews[field.name] || field.current" :src="previews[field.name] || field.current" :alt="field.label" />
          <FilePicker :id="`f-${field.name}`" :file="values[field.name]" :name="field.name" :accept="field.accept" :aria-invalid="!!errors[field.name]" @change="pick(field.name, $event)" />
        </template>
        <SecretInput v-else-if="field.type === 'password'" :id="`f-${field.name}`" v-model="values[field.name]" :name="field.name" autocomplete="new-password" :aria-invalid="!!errors[field.name]" />
        <input v-else :id="`f-${field.name}`" v-model="values[field.name]" :type="field.type ?? 'text'" :name="field.name" class="input"
          :inputmode="field.inputmode" autocomplete="off" :aria-invalid="!!errors[field.name]" />
        <p v-if="errors[field.name]" class="field-error">{{ errors[field.name] }}</p>
        <p v-else-if="field.hint" class="hint">{{ field.hint }}</p>
      </div>
    </div>
    <div class="actions">
      <slot name="cancel" />
      <button type="submit" class="btn btn-primary" :disabled="busy">{{ busy ? 'Đang kiểm tra…' : 'Xác nhận' }}</button>
    </div>
  </form>

  <template v-else-if="step === 'confirm'">
    <dl class="summary">
      <template v-for="field in fields" :key="field.name">
        <dt>{{ field.label }}</dt>
        <dd v-if="field.type === 'file'">
          <Thumb v-if="previews[field.name] || field.current" :src="previews[field.name] || field.current" :alt="field.label" />
          <span v-else>—</span>
        </dd>
        <dd v-else class="pre">{{ shown(field) }}</dd>
      </template>
    </dl>
    <div class="actions">
      <button type="button" class="btn" :disabled="busy" @click="step = 'input'">Sửa lại</button>
      <button type="button" class="btn btn-primary" :disabled="busy" @click="send(false)">{{ busy ? 'Đang lưu…' : saveLabel }}</button>
    </div>
  </template>

  <template v-else>
    <p class="alert alert-success" role="status">{{ typeof doneMessage === 'function' ? doneMessage(result) : doneMessage }}</p>
    <div class="actions"><slot name="done" :reset="reset" :result="result" /></div>
  </template>
</template>
