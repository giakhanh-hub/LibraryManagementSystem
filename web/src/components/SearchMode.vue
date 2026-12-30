<script setup>
defineProps({ modelValue: { type: String, required: true } })
defineEmits(['update:modelValue'])
const modes = [['keyword', 'Theo từ khóa'], ['semantic', 'Theo ngữ nghĩa']]
</script>

<template>
  <div class="switch search-mode" role="group" aria-label="Phương pháp tìm kiếm">
    <button v-for="[value, label] in modes" :key="value" type="button" :aria-pressed="modelValue === value" @click="modelValue !== value && $emit('update:modelValue', value)">{{ label }}</button>
  </div>
</template>
