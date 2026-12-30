<script setup>
import { CircleAlert, CircleCheck, X } from '@lucide/vue'
import { dismiss, toasts } from '../lib/toast'
</script>

<template>
  <TransitionGroup tag="div" name="toast" class="toasts" role="status" aria-live="polite">
    <div v-for="item in toasts" :key="item.id" class="toast" :class="item.tone">
      <component :is="item.tone === 'error' ? CircleAlert : CircleCheck" :size="18" :stroke-width="1.75" aria-hidden="true" />
      <span>{{ item.text }}</span>
      <button type="button" class="btn-icon" aria-label="Tắt thông báo" @click="dismiss(item.id)"><X :size="16" :stroke-width="1.75" aria-hidden="true" /></button>
    </div>
  </TransitionGroup>
</template>
