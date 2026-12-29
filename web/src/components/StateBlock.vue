<script setup>
defineProps({ loading: Boolean, error: { type: String, default: '' }, empty: Boolean, emptyText: { type: String, default: 'Không tìm thấy dữ liệu phù hợp.' } })
defineEmits(['retry'])
</script>

<template>
  <p v-if="loading" class="state" role="status">Đang tải…</p>
  <div v-else-if="error" class="alert alert-error" role="alert">
    {{ error }} <button type="button" class="btn btn-sm" @click="$emit('retry')">Thử lại</button>
  </div>
  <p v-else-if="empty" class="state" role="status">{{ emptyText }}</p>
  <slot v-else />
</template>
