<script setup>
defineProps({
  loading: Boolean, error: { type: String, default: '' }, empty: Boolean, emptyText: { type: String, default: 'Không tìm thấy dữ liệu phù hợp.' },
  // a list that is loading again keeps its rows
  refreshing: Boolean, rows: { type: Number, default: 8 },
})
defineEmits(['retry'])
</script>

<template>
  <div v-if="loading" class="skeleton" role="status"><span class="sr-only">Đang tải…</span><i v-for="n in rows" :key="n" aria-hidden="true"></i></div>
  <div v-else-if="error" class="alert alert-error" role="alert">
    {{ error }} <button type="button" class="btn btn-sm" @click="$emit('retry')">Thử lại</button>
  </div>
  <p v-else-if="empty" class="state" role="status">{{ emptyText }}<slot name="empty" /></p>
  <div v-else :class="{ refreshing }" :aria-busy="refreshing"><slot /></div>
</template>
