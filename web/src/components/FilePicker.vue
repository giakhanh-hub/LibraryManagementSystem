<script setup>
// The browser's own file button is labelled in the browser's language, so the input lies invisibly over ours.
defineOptions({ inheritAttrs: false })
defineProps({ file: { type: Object, default: null } })
</script>

<template>
  <div class="file">
    <input type="file" title="Chọn ảnh" v-bind="$attrs" />
    <span class="btn" aria-hidden="true">Chọn ảnh</span>
    <span class="file-name">{{ file?.name ?? 'Chưa chọn ảnh' }}</span>
  </div>
</template>
