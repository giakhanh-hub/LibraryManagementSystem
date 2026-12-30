<script setup>
import { ref, watch } from 'vue'
import { coverOf, forgetCover } from '../lib/books'
import { assetUrl } from '../services/api'

// give `cover` when the list has it, otherwise `bookId` and it is looked up
const props = defineProps({
  cover: { type: String, default: undefined },
  bookId: { type: Number, default: 0 },
  name: { type: String, default: '' },
  alt: { type: String, default: '' },
})
const emit = defineEmits(['source'])
const src = ref('')

watch(() => [props.cover, props.bookId], async () => {
  const id = props.bookId
  let cover = props.cover
  if (cover === undefined && id) {
    src.value = ''
    cover = await coverOf(id)
    if (id !== props.bookId) return
  }
  src.value = assetUrl('cover', cover)
}, { immediate: true })
watch(src, value => emit('source', value), { immediate: true })

function missing() {
  src.value = ''
  forgetCover(props.bookId)
}
</script>

<template>
  <span class="cover" :class="{ blank: !src }">
    <img v-if="src" :src="src" :alt="alt" loading="lazy" @error="missing" />
    <span v-else aria-hidden="true"><b>{{ name }}</b></span>
  </span>
</template>
