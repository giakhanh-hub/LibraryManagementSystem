<script setup>
import { X } from '@lucide/vue'
import { onBeforeUnmount, onMounted, ref } from 'vue'

// sheet: full height on the right, for a record opened from a list
defineProps({ title: { type: String, required: true }, wide: Boolean, sheet: Boolean })
const emit = defineEmits(['close'])

// <dialog> gives focus trap and Esc for free
const dialog = ref(null)
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <dialog ref="dialog" class="dialog" :class="{ wide, sheet }" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <div class="dialog-body">
      <div class="dialog-head">
        <h2>{{ title }}</h2>
        <button type="button" class="btn-icon" aria-label="Đóng cửa sổ" @click="emit('close')"><X :size="18" :stroke-width="1.5" aria-hidden="true" /></button>
      </div>
      <slot />
      <div class="actions"><button type="button" class="btn" @click="emit('close')">Đóng</button></div>
    </div>
  </dialog>
</template>
