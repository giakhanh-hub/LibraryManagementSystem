<script setup>
import { assetUrl } from '../services/api'

defineProps({ books: { type: Array, required: true } })
defineEmits(['open'])
</script>

<template>
  <ul class="cards">
    <li v-for="book in books" :key="book.id">
      <img v-if="book.cover" :src="assetUrl('cover', book.cover)" alt="" loading="lazy" />
      <span v-else class="no-cover">{{ book.name }}</span>
      <RouterLink :to="{ name: 'catalog', query: { book: book.id } }" @click="$emit('open', book)">{{ book.name }}</RouterLink>
      <small class="muted">{{ book.author }}</small>
      <small v-if="book.reason" class="muted">{{ book.reason }}</small>
    </li>
  </ul>
</template>
