<script setup>
import { ref, watch } from 'vue'
import { coverOf } from '../lib/books'
import { useTint } from '../lib/tint'
import { assetUrl } from '../services/api'

const props = defineProps({ bookId: { type: Number, required: true }, name: { type: String, required: true } })
const src = ref('')
watch(() => props.bookId, async id => { src.value = assetUrl('cover', await coverOf(id)) }, { immediate: true })
const tint = useTint(() => src.value)
</script>

<template>
  <li :style="{ '--tint': tint }"><b>{{ name }}</b><slot /></li>
</template>
