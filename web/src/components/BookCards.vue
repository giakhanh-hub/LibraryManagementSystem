<script setup>
import BookCover from './BookCover.vue'

defineProps({ books: { type: Array, required: true } })
defineEmits(['open'])
</script>

<template>
  <ul class="cards">
    <li v-for="book in books" :key="book.id">
      <RouterLink :to="{ name: 'catalog', query: { book: book.id } }" @click="$emit('open', book)">
        <BookCover :cover="book.cover ?? ''" :name="book.name" /><span class="card-title">{{ book.name }}</span>
      </RouterLink>
      <small>{{ book.author }}</small>
      <small v-if="book.reason">{{ book.reason }}</small>
    </li>
  </ul>
</template>
