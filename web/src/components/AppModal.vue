<script setup>
import { X } from '@lucide/vue'
import { onBeforeUnmount, onMounted, ref } from 'vue'

// sheet: full height on the right, for a record opened from a list
defineProps({ title: { type: String, required: true }, wide: Boolean, sheet: Boolean })
const emit = defineEmits(['close'])

// <dialog> gives focus trap and Esc for free
const dialog = ref(null)
onMounted(() => dialog.value.showModal())
// closing first frees the page and returns the focus; the element stays a moment to fade out
onBeforeUnmount(() => dialog.value?.close())
function leave(element, done) {
  element.setAttribute('aria-hidden', 'true')
  setTimeout(done, 240)
}
</script>

<template>
  <Transition :css="false" @leave="leave">
    <dialog ref="dialog" class="dialog" :class="{ wide, sheet }" :aria-label="title" @cancel.prevent="emit('close')" @click.self="emit('close')">
      <div class="dialog-body">
        <div class="dialog-head">
          <h2>{{ title }}</h2>
          <button type="button" class="btn-icon" aria-label="Đóng" @click="emit('close')"><X :size="18" :stroke-width="1.75" aria-hidden="true" /></button>
        </div>
        <slot />
      </div>
    </dialog>
  </Transition>
</template>
