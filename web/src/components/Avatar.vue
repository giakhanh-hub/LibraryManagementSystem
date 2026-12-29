<script setup>
import { computed } from 'vue'

const props = defineProps({ src: { type: String, default: '' }, name: { type: String, default: '' } })
const initials = computed(() => props.name.trim().split(/\s+/).slice(-2).map(word => word[0]).join('').toUpperCase())
</script>

<template>
  <img v-if="src" class="avatar" :src="src" alt="" />
  <span v-else class="avatar" aria-hidden="true">{{ initials }}</span>
</template>
