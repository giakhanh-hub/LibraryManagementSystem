<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps({ title: { type: String, required: true }, wide: Boolean })
const emit = defineEmits(['close'])

// The native dialog supplies the backdrop, focus trapping and Escape handling.
const dialog = ref(null)
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <dialog ref="dialog" class="dialog" :class="{ wide }" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <div class="dialog-body">
      <div class="dialog-head">
        <h2>{{ title }}</h2>
        <button type="button" class="btn-close" aria-label="Đóng cửa sổ" @click="emit('close')">×</button>
      </div>
      <slot />
      <div class="actions"><button type="button" class="btn" @click="emit('close')">Đóng</button></div>
    </div>
  </dialog>
</template>
