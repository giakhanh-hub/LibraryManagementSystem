<script setup>
import { ChevronsUpDown, LogOut, Moon, Repeat2, Sun, UserRound } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { signInAs } from '../lib/demoMode'
import { formatDateTime } from '../lib/format'
import { applySession, session } from '../lib/session'
import { dark, toggleTheme } from '../lib/theme'
import { assetUrl, request, SESSION_PATH } from '../services/api'
import Avatar from './Avatar.vue'

const router = useRouter()
const open = ref(false)
const root = ref(null)
const trigger = ref(null)
const label = computed(() => session.user.name ?? session.user.username)

const closeOutside = event => { if (!root.value?.contains(event.target)) open.value = false }
onMounted(() => document.addEventListener('click', closeOutside))
onBeforeUnmount(() => document.removeEventListener('click', closeOutside))

// browser demo: see the other side without typing an account
const other = computed(() => (session.user.role === 'admin' ? ['reader', 'Chuyển sang bạn đọc'] : ['librarian', 'Chuyển sang thủ thư']))
async function switchRole() {
  open.value = false
  try {
    await signInAs(other.value[0], router)
  } catch (failure) {
    session.notice = failure.message
  }
}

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
  <div ref="root" class="account" @keydown.esc="open && (open = false, trigger.focus())">
    <button ref="trigger" type="button" class="account-button" :aria-expanded="open" aria-haspopup="true" :aria-label="`Tài khoản ${label}`" @click="open = !open">
      <Avatar :src="assetUrl('avatar', session.user.avatar)" :name="label" />
      <span class="account-name">{{ label }}</span>
      <ChevronsUpDown :size="16" :stroke-width="1.5" aria-hidden="true" />
    </button>
    <div v-if="open" class="account-menu">
      <p><strong>{{ label }}</strong></p>
      <p class="muted">Đăng nhập lúc {{ formatDateTime(session.user.logged_in_at) }}</p>
      <RouterLink v-if="session.user.role === 'user'" to="/ho-so" @click="open = false"><UserRound :size="16" :stroke-width="1.75" aria-hidden="true" />Hồ sơ của tôi</RouterLink>
      <button type="button" @click="toggleTheme"><component :is="dark ? Sun : Moon" :size="16" :stroke-width="1.75" aria-hidden="true" />{{ dark ? 'Nền sáng' : 'Nền tối' }}</button>
      <button v-if="session.demo?.browser" type="button" @click="switchRole"><Repeat2 :size="16" :stroke-width="1.75" aria-hidden="true" />{{ other[1] }}</button>
      <button type="button" @click="signOut"><LogOut :size="16" :stroke-width="1.75" aria-hidden="true" />Đăng xuất</button>
    </div>
  </div>
</template>
