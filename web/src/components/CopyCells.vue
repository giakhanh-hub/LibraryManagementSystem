<script setup>
import { computed } from 'vue'

// one mark for each copy of a title: on the shelf, on loan, or set aside
const props = defineProps({ total: { type: Number, required: true }, available: { type: Number, required: true }, borrowing: { type: Number, required: true } })
const parts = computed(() => {
  const free = Math.min(props.total, Math.max(0, props.available))
  const out = Math.min(props.borrowing, Math.max(0, props.total - free))
  return [['free', free], ['out', out], ['aside', Math.max(0, props.total - free - out)]]
})
const text = computed(() => `${props.total} bản: ${parts.value[0][1]} trên kệ, ${parts.value[1][1]} đang mượn`
  + (parts.value[2][1] ? `, ${parts.value[2][1]} giữ, bảo trì hoặc mất` : ''))
</script>

<template>
  <span class="cells" :class="{ many: total > 8 }" role="img" :aria-label="text" :title="text">
    <template v-for="[kind, count] in parts" :key="kind">
      <template v-if="total <= 8"><i v-for="n in count" :key="n" :class="kind"></i></template>
      <i v-else-if="count" :class="kind" :style="{ flex: `${count} 1 0` }"></i>
    </template>
  </span>
</template>
