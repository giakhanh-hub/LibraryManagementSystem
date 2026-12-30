<script setup>
defineProps({ modelValue: String })
defineEmits(['update:modelValue'])
</script>
<template>
  <select class="input" aria-label="Phương pháp tìm kiếm" :value="modelValue" @change="$emit('update:modelValue', $event.target.value)">
    <option value="keyword">Tìm kiếm thông thường</option>
    <option value="semantic">Tìm theo ngữ nghĩa</option>
  </select>
</template>
