<script setup>
import { computed } from 'vue'
import { code39 } from '../lib/code39'

const props = defineProps({ value: { type: String, required: true } })
const code = computed(() => code39(props.value))
</script>

<template>
  <figure class="barcode">
    <svg v-if="code" :viewBox="`-10 0 ${code.width + 20} 40`" preserveAspectRatio="none" role="img" :aria-label="`Mã vạch ${value}`">
      <rect v-for="[x, width] in code.bars" :key="x" :x="x" y="0" :width="width" height="40" />
    </svg>
    <figcaption>{{ value }}</figcaption>
  </figure>
</template>
