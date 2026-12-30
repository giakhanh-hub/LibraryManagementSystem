<script setup>
import { ChevronLeft, ChevronRight } from '@lucide/vue'

defineProps({ data: { type: Object, required: true }, sizes: { type: Boolean, default: true } })
defineEmits(['page', 'limit'])
</script>

<template>
  <div v-if="data.total_pages > 1 || (sizes && data.total > 10)" class="pager">
    <label v-if="sizes">Số dòng
      <select class="input input-inline" :value="data.limit" @change="$emit('limit', Number($event.target.value))">
        <option :value="10">10</option>
        <option :value="20">20</option>
      </select>
    </label>
    <span v-if="data.total_pages > 1">Trang {{ data.page }} / {{ data.total_pages }}</span>
    <span v-if="data.total_pages > 1" class="pager-buttons">
      <button type="button" class="btn btn-sm" :disabled="data.page <= 1" @click="$emit('page', data.page - 1)"><ChevronLeft :size="16" :stroke-width="1.75" aria-hidden="true" />Trước</button>
      <button type="button" class="btn btn-sm" :disabled="data.page >= data.total_pages" @click="$emit('page', data.page + 1)">Sau<ChevronRight :size="16" :stroke-width="1.75" aria-hidden="true" /></button>
    </span>
  </div>
</template>
