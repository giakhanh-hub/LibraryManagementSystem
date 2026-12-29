<script setup>
// The cover on a band of its own colour; opens the record of a book, a loan or a return.
import { ref } from 'vue'
import { useTint } from '../lib/tint'
import BookCover from './BookCover.vue'

defineProps({ bookId: { type: Number, required: true }, cover: { type: String, default: undefined }, name: { type: String, required: true } })
const src = ref('')
const tint = useTint(() => src.value)
</script>

<template>
  <div class="band" :style="{ '--tint': tint }">
    <BookCover :key="bookId" :book-id="bookId" :cover="cover" :name="name" :alt="`Bìa ${name}`" @source="src = $event" />
    <div class="band-text"><slot /></div>
  </div>
</template>
