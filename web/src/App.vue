<script setup>
import { computed, ref, watch } from 'vue'
import { request } from './services/api'
import { useRoute, useRouter } from 'vue-router'
import AccountMenu from './components/AccountMenu.vue'
import QuickBox from './components/QuickBox.vue'
import { session } from './lib/session'

const MENUS = {
  admin: [
    { items: [['/', 'Tổng quan']] },
    { title: 'Tại quầy', items: [['/muon-sach', 'Mượn sách'], ['/tra-sach', 'Trả sách'], ['/dat-truoc', 'Đặt trước']] },
    { title: 'Kho sách', items: [['/sach', 'Sách'], ['/ban-sao', 'Bản sao'], ['/the-loai', 'Thể loại']] },
    { title: 'Theo dõi', items: [['/so-muon-tra', 'Sổ mượn – trả'], ['/lich-su-muon', 'Lịch sử mượn'], ['/bao-cao', 'Báo cáo'], ['/nhat-ky', 'Nhật ký']] },
    { title: 'Quản lý', items: [['/ban-doc', 'Người dùng'], ['/quy-dinh', 'Quy định mượn']] },
  ],
  user: [{ items: [['/', 'Trang chủ'], ['/tra-cuu', 'Tra cứu sách'], ['/sach-cua-toi', 'Sách của tôi'], ['/thong-bao', 'Thông báo'], ['/gioi-thieu', 'Quy định thư viện'], ['/ho-so', 'Hồ sơ']] }],
}

const route = useRoute()
const router = useRouter()
const open = ref(false)
const menu = computed(() => MENUS[session.user?.role] ?? [])
const current = path => (path === '/' ? route.path === '/' : route.path === path || route.path.startsWith(`${path}/`))

watch(() => route.fullPath, () => { open.value = false })
watch(() => [route.path, session.user?.role], async () => {
  if (session.user?.role !== 'user') return
  try {
    session.unread = (await request('/api/notifications/unread')).unread
  } catch { /* the page itself reports connection problems */ }
})
// keep the notice through the login/home redirect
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
      <RouterLink class="brand" to="/">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="4.5" height="16" rx="1" /><rect x="9.5" y="3" width="4.5" height="18" rx="1" /><rect x="16.2" y="6.4" width="4.5" height="15" rx="1" transform="rotate(-12 18.45 13.9)" /></svg>
        Thư viện
      </RouterLink>
      <QuickBox v-if="session.user?.role === 'admin'" />
      <div class="topbar-right">
        <AccountMenu v-if="session.user" />
        <template v-else>
          <RouterLink to="/tra-cuu">Tra cứu sách</RouterLink>
          <RouterLink to="/gioi-thieu">Quy định</RouterLink>
          <RouterLink to="/dang-nhap">Đăng nhập</RouterLink>
        </template>
      </div>
    </header>
    <nav v-if="session.user" id="sidebar" class="sidebar" :class="{ open }" aria-label="Chức năng thư viện">
      <div v-for="(group, index) in menu" :key="index" class="nav-group">
        <p v-if="group.title" class="nav-title">{{ group.title }}</p>
        <RouterLink v-for="[path, text] in group.items" :key="path" class="nav-link" :class="{ active: current(path) }"
          :aria-current="current(path) ? 'page' : undefined" :to="path">{{ text }}<span v-if="path === '/thong-bao' && session.unread" class="nav-count">{{ session.unread }}<span class="sr-only"> chưa đọc</span></span></RouterLink>
      </div>
    </nav>
    <main class="content">
      <p v-if="session.demo" class="demo-note">Bản demo với dữ liệu giả lập, đặt lại sau mỗi {{ session.demo.reset_hours }} giờ. Một số thao tác bị khóa.</p>
      <p v-if="session.notice" class="alert alert-error" role="alert">{{ session.notice }}</p>
      <RouterView :key="route.path" />
    </main>
  </div>
</template>
