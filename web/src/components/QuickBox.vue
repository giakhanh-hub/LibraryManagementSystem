<script setup>
import { Search } from '@lucide/vue'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { session } from '../lib/session'
import { query, request } from '../services/api'

const router = useRouter()
const text = ref('')
const input = ref(null)

// a card opens the loan desk, a copy on loan opens returns, anything else is a search
async function submit() {
  const code = text.value.trim()
  if (!code) return
  let target = { name: 'books', query: { q: code } }
  if (!/\s/.test(code) && code.length <= 40) {
    try {
      const found = await request(`/api/scan${query({ code })}`)
      if (found.kind === 'member') target = { name: 'lend', query: { reader: code } }
      else if (found.kind === 'copy') {
        target = found.copy.state === 'on_loan' ? { name: 'return', query: { code } } : { name: 'copy', params: { id: found.copy.id } }
      }
    } catch (failure) {
      if (failure.status !== 404) {
        session.notice = failure.message
        return
      }
    }
  }
  text.value = ''
  input.value.blur()
  router.push(target)
}

function shortcut(event) {
  const command = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k'
  if (!command && (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey)) return
  if (event.target.closest(command ? 'dialog' : 'input, textarea, select, [contenteditable], dialog')) return
  event.preventDefault()
  input.value.focus()
}
onMounted(() => document.addEventListener('keydown', shortcut))
onBeforeUnmount(() => document.removeEventListener('keydown', shortcut))
</script>

<template>
  <form class="quickbox" role="search" @submit.prevent="submit">
    <Search :size="16" :stroke-width="1.5" aria-hidden="true" />
    <input ref="input" v-model="text" class="input" maxlength="100" autocomplete="off"
      aria-label="Quét mã hoặc tìm sách" placeholder="Quét mã hoặc tìm sách" />
    <kbd aria-hidden="true">Ctrl K</kbd>
  </form>
</template>
