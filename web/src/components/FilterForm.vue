<script setup>
// On a phone only the first field shows; the others open on request, so the list stays on the first screen.
import { SlidersHorizontal } from '@lucide/vue'
import { ref } from 'vue'

defineProps({ filtered: Boolean })
defineEmits(['submit'])
const open = ref(false)
</script>

<template>
  <form class="filters" :class="{ open }" @submit.prevent="$emit('submit')">
    <slot />
    <button type="button" class="btn filter-toggle" :aria-expanded="open" @click="open = !open"><SlidersHorizontal :size="16" :stroke-width="1.75" aria-hidden="true" />{{ filtered && !open ? 'Đang lọc' : 'Bộ lọc' }}</button>
  </form>
</template>
