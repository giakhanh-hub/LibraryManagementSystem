<script setup>
import { ChevronsUpDown } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { applySession, session } from '../lib/session'
import { assetUrl, request, SESSION_PATH } from '../services/api'
import Avatar from './Avatar.vue'

const router = useRouter()
const open = ref(false)
const root = ref(null)
const label = computed(() => session.user.name ?? session.user.username)

const closeOutside = event => { if (!root.value?.contains(event.target)) open.value = false }
onMounted(() => document.addEventListener('click', closeOutside))
onBeforeUnmount(() => document.removeEventListener('click', closeOutside))

async function signOut() {
  open.value = false
  try {
    applySession(await request(SESSION_PATH, { method: 'DELETE' }))
    session.notice = ''
    router.push({ name: 'login' })
  } catch (failure) {
    session.notice = failure.message
  }
}
</script>

<template>
  <div ref="root" class="account" @keydown.esc="open = false">
    <button type="button" class="account-button" :aria-expanded="open" aria-haspopup="true" :aria-label="`Tài khoản ${label}`" @click="open = !open">
      <Avatar :src="assetUrl('avatar', session.user.avatar)" :name="label" />
      <span class="account-name">{{ label }}</span>
      <ChevronsUpDown :size="16" :stroke-width="1.5" aria-hidden="true" />
    </button>
    <div v-if="open" class="account-menu">
      <p><strong>{{ label }}</strong></p>
      <p class="muted">Đăng nhập lúc {{ session.user.logged_in_at }}</p>
      <RouterLink v-if="session.user.role === 'user'" to="/ho-so" @click="open = false">Hồ sơ của tôi</RouterLink>
      <button type="button" @click="signOut">Đăng xuất</button>
    </div>
  </div>
</template>
