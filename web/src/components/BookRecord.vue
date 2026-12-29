<script setup>
import { computed } from 'vue'
import { COPY_STATES, formatDate } from '../lib/format'
import BookBand from './BookBand.vue'

// book: a record from /api/catalogue/:id
const props = defineProps({ book: { type: Object, required: true } })
const MARKS = { available: 'free', on_loan: 'out', on_hold: 'held' }
const availability = computed(() => {
  const { available, quantity, expected_date: expected } = props.book
  if (available) return `Còn ${available} / ${quantity}`
  return expected ? `Hết, dự kiến có lại ${formatDate(expected)}` : 'Hết'
})
const aside = computed(() => props.book.quantity - props.book.copies.length)
</script>

<template>
  <BookBand :book-id="book.id" :cover="book.cover ?? ''" :name="book.name">
    <p>Kệ<strong>{{ book.shelves || book.shelf || '—' }}</strong></p>
    <small>{{ book.category_name }}</small>
  </BookBand>
  <div class="record">
    <h3 class="record-title">{{ book.name }}</h3>
    <p class="muted">{{ book.author }}</p>
    <span class="tag" :class="book.available ? 'tag-ok' : 'tag-muted'">{{ availability }}<template v-if="book.waiting"> · {{ book.waiting }} người đang chờ</template></span>
    <p v-if="book.description" class="description pre">{{ book.description }}</p>
    <slot name="actions" />
    <template v-if="book.copies.length">
      <h3>Bản sao</h3>
      <ul class="copies">
        <li v-for="copy in book.copies" :key="copy.copy_code">
          <i class="mark" :class="MARKS[copy.state] ?? 'aside'"></i><span class="mono">{{ copy.copy_code }}</span><span v-if="copy.shelf" class="spine">{{ copy.shelf }}</span><span>{{ COPY_STATES[copy.state][0] }}</span>
        </li>
      </ul>
    </template>
    <p v-if="aside > 0" class="hint">{{ aside }} bản khác đang bảo trì hoặc đã mất.</p>
    <dl class="facts">
      <div><dt>ISBN</dt><dd class="mono">{{ book.isbn || '—' }}</dd></div>
      <div><dt>Nhà xuất bản</dt><dd>{{ [book.publisher, book.year].filter(Boolean).join(', ') || '—' }}</dd></div>
    </dl>
    <slot />
  </div>
</template>
