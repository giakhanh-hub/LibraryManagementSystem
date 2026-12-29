<script setup>
import { ref } from 'vue'
import AppModal from './AppModal.vue'

defineProps({ src: { type: String, default: '' }, alt: { type: String, required: true } })
const open = ref(false)
</script>

<template>
  <button v-if="src" type="button" class="thumb" :aria-label="`Xem ảnh ${alt}`" @click="open = true">
    <img :src="src" :alt="alt" />
  </button>
  <span v-else class="thumb empty" role="img" aria-label="Chưa có ảnh">—</span>
  <AppModal v-if="open" :title="alt" wide @close="open = false">
    <img class="image-full" :src="src" :alt="alt" />
  </AppModal>
</template>
