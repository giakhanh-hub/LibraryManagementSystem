<script setup>
import {
  Bell, BookMarked, BookOpen, Bookmark, BookUp, ChartNoAxesColumn, Copy, FileClock, History, House, Inbox, Menu, NotebookText,
  Scale, ScanLine, Search, Tags, UserRound, Users,
} from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { request } from './services/api'
import { useRoute, useRouter } from 'vue-router'
import AccountMenu from './components/AccountMenu.vue'
import BrandMark from './components/BrandMark.vue'
import QuickBox from './components/QuickBox.vue'
import { session } from './lib/session'

const MENUS = {
  admin: [
    { items: [['/', 'Tổng quan', Inbox]] },
    { title: 'Tại quầy', items: [['/muon-sach', 'Mượn sách', ScanLine], ['/tra-sach', 'Trả sách', BookUp], ['/dat-truoc', 'Đặt trước', Bookmark]] },
    { title: 'Kho sách', items: [['/sach', 'Sách', BookOpen], ['/ban-sao', 'Bản sao', Copy], ['/the-loai', 'Thể loại', Tags]] },
    { title: 'Theo dõi', items: [['/so-muon-tra', 'Sổ mượn – trả', NotebookText], ['/lich-su-muon', 'Lịch sử mượn', History], ['/bao-cao', 'Báo cáo', ChartNoAxesColumn], ['/nhat-ky', 'Nhật ký', FileClock]] },
    { title: 'Quản lý', items: [['/ban-doc', 'Người dùng', Users], ['/quy-dinh', 'Quy định mượn', Scale]] },
  ],
  user: [{ items: [['/', 'Trang chủ', House], ['/tra-cuu', 'Tra cứu sách', Search], ['/sach-cua-toi', 'Sách của tôi', BookMarked], ['/thong-bao', 'Thông báo', Bell], ['/gioi-thieu', 'Quy định thư viện', Scale], ['/ho-so', 'Hồ sơ', UserRound]] }],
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
    <header v-if="session.user" class="rail">
      <button type="button" class="btn menu-toggle" :aria-expanded="open" aria-controls="sidebar" @click="open = !open"><Menu :size="16" :stroke-width="1.5" aria-hidden="true" />Menu</button>
      <RouterLink class="brand" to="/"><BrandMark />Thư viện</RouterLink>
      <QuickBox v-if="session.user.role === 'admin'" />
      <nav id="sidebar" class="sidebar" :class="{ open }" aria-label="Chức năng thư viện">
        <div v-for="(group, index) in menu" :key="index" class="nav-group">
          <p v-if="group.title" class="nav-title">{{ group.title }}</p>
          <RouterLink v-for="[path, text, icon] in group.items" :key="path" class="nav-link" :class="{ active: current(path) }"
            :aria-current="current(path) ? 'page' : undefined" :to="path"><component :is="icon" :size="16" :stroke-width="1.5" aria-hidden="true" />{{ text }}<span v-if="path === '/thong-bao' && session.unread" class="nav-count">{{ session.unread }}<span class="sr-only"> chưa đọc</span></span></RouterLink>
        </div>
      </nav>
      <AccountMenu />
    </header>
    <header v-else class="topbar">
      <RouterLink class="brand" to="/"><BrandMark />Thư viện</RouterLink>
      <nav class="topbar-links" aria-label="Chính">
        <RouterLink to="/tra-cuu">Tra cứu sách</RouterLink>
        <RouterLink to="/gioi-thieu">Quy định</RouterLink>
        <RouterLink to="/dang-nhap">Đăng nhập</RouterLink>
      </nav>
    </header>
    <main class="content">
      <p v-if="session.demo" class="demo-note">Bản demo với dữ liệu giả lập, đặt lại sau mỗi {{ session.demo.reset_hours }} giờ. Một số thao tác bị khóa.</p>
      <p v-if="session.notice" class="alert alert-error" role="alert">{{ session.notice }}</p>
      <RouterView :key="route.path" />
    </main>
  </div>
</template>
