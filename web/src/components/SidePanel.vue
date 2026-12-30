<script setup>
// Beside the list when there is room, otherwise a sheet that opens on request.
import { useWide } from '../lib/useWide'
import AppModal from './AppModal.vue'

defineProps({ title: { type: String, required: true }, open: Boolean })
defineEmits(['close'])
const wide = useWide()
</script>

<template>
  <aside v-if="wide" class="side-panel" :aria-label="title"><h2 class="sr-only">{{ title }}</h2><slot /></aside>
  <AppModal v-else-if="open" :title="title" sheet @close="$emit('close')"><slot /></AppModal>
</template>
