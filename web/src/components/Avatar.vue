<script setup>
defineProps({ src: { type: String, default: '' } })
</script>

<template>
  <img v-if="src" class="avatar" :src="src" alt="" />
  <svg v-else class="avatar" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" fill="#e3e6e4" />
    <circle cx="16" cy="12" r="6" fill="#9aa39e" />
    <path d="M4 32c1-8 6-11 12-11s11 3 12 11z" fill="#9aa39e" />
  </svg>
</template>
