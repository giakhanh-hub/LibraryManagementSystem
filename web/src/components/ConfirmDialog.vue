<script setup>
// Asks before an action that changes data.
import AppModal from './AppModal.vue'

defineProps({
  title: { type: String, required: true },
  confirmLabel: { type: String, required: true },
  danger: Boolean,
  busy: Boolean,
})
const emit = defineEmits(['confirm', 'cancel'])
</script>

<template>
  <AppModal :title="title" @close="busy || emit('cancel')">
    <slot />
    <div class="actions">
      <button type="button" class="btn" :disabled="busy" @click="emit('cancel')">Hủy</button>
      <button type="button" class="btn" :class="danger ? 'btn-danger' : 'btn-primary'" :disabled="busy" @click="emit('confirm')">
        {{ busy ? 'Đang xử lý…' : confirmLabel }}
      </button>
    </div>
  </AppModal>
</template>
