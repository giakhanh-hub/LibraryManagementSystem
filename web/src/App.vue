<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AccountMenu from './components/AccountMenu.vue'
import { session } from './lib/session'

const MENUS = {
  admin: [
    { items: [['/', 'Trang chủ']] },
    { title: 'Lưu thông', items: [['/muon-sach', 'Mượn sách'], ['/so-muon-tra', 'Sổ mượn – trả'], ['/lich-su-muon', 'Lịch sử mượn']] },
    { title: 'Kho sách', items: [['/sach', 'Sách'], ['/the-loai', 'Thể loại']] },
    { title: 'Tài khoản', items: [['/ban-doc', 'Người dùng']] },
  ],
  user: [{ items: [['/', 'Trang chủ'], ['/tra-cuu', 'Tra cứu sách'], ['/sach-cua-toi', 'Sách của tôi'], ['/ho-so', 'Hồ sơ']] }],
}

const route = useRoute()
const router = useRouter()
const open = ref(false)
const menu = computed(() => MENUS[session.user?.role] ?? [])
const current = path => (path === '/' ? route.path === '/' : route.path === path || route.path.startsWith(`${path}/`))

watch(() => route.fullPath, () => { open.value = false })
// A message stays for the screen it was raised on and for the sign-in or home screen that follows.
router.afterEach((to, from) => { if (from.name && !['login', 'home'].includes(to.name)) session.notice = '' })
const reload = () => window.location.reload()
</script>

<template>
  <div v-if="session.failed" class="page-narrow">
    <p class="alert alert-error" role="alert">Không kết nối được tới máy chủ.</p>
    <button type="button" class="btn" @click="reload">Thử lại</button>
  </div>
  <p v-else-if="!session.ready" class="page-narrow" role="status">Đang tải…</p>
  <div v-else class="shell" :class="{ 'with-sidebar': session.user }">
    <header class="topbar">
      <button v-if="session.user" type="button" class="btn menu-toggle" :aria-expanded="open" aria-controls="sidebar" @click="open = !open">Menu</button>
      <RouterLink class="brand" to="/">Thư viện</RouterLink>
      <div class="topbar-right">
        <AccountMenu v-if="session.user" />
        <template v-else>
          <RouterLink to="/tra-cuu">Tra cứu sách</RouterLink>
          <RouterLink to="/dang-nhap">Đăng nhập</RouterLink>
        </template>
      </div>
    </header>
    <nav v-if="session.user" id="sidebar" class="sidebar" :class="{ open }" aria-label="Chức năng thư viện">
      <div v-for="(group, index) in menu" :key="index" class="nav-group">
        <p v-if="group.title" class="nav-title">{{ group.title }}</p>
        <RouterLink v-for="[path, text] in group.items" :key="path" class="nav-link" :class="{ active: current(path) }"
          :aria-current="current(path) ? 'page' : undefined" :to="path">{{ text }}</RouterLink>
      </div>
    </nav>
    <main class="content">
      <p v-if="session.notice" class="alert alert-error" role="alert">{{ session.notice }}</p>
      <RouterView :key="route.path" />
    </main>
  </div>
</template>
