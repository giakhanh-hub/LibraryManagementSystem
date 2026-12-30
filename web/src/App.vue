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
import ConfirmDialog from './components/ConfirmDialog.vue'
import QuickBox from './components/QuickBox.vue'
import ToastHost from './components/ToastHost.vue'
import { epoch, reportReplaced, resetDemo } from './lib/demoMode'
import { session } from './lib/session'
import { toast } from './lib/toast'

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

const GUEST_LINKS = [['/tra-cuu', 'Tra cứu sách'], ['/gioi-thieu', 'Quy định'], ['/dang-nhap', 'Đăng nhập']]
const SHELLS = { admin: 'desk', user: 'reader' }

const route = useRoute()
const router = useRouter()
const open = ref(false)
const toggle = ref(null)
const shell = computed(() => SHELLS[session.user?.role] ?? 'guest')
const menu = computed(() => MENUS[session.user?.role] ?? [])
const current = path => (path === '/' ? route.path === '/' : route.path === path || route.path.startsWith(`${path}/`))

function shut() {
  if (!open.value) return
  open.value = false
  toggle.value?.focus()
}
// the page behind the drawer must not scroll with it
watch(open, value => { document.documentElement.style.overflow = value ? 'hidden' : '' })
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

// the browser demo: no server, data kept here
const local = import.meta.env.VITE_APP_MODE === 'demo'
const confirming = ref(false)
const resetting = ref(false)
watch(() => session.ready, ready => { if (ready) reportReplaced().catch(() => {}) }, { immediate: true })
async function reset() {
  resetting.value = true
  try {
    await resetDemo()
  } catch {
    toast('Chưa khôi phục được dữ liệu. Hãy tải lại trang rồi thử lại.', 'error')
  }
  resetting.value = false
  confirming.value = false
}
</script>

<template>
  <div v-if="session.failed" class="page-narrow">
    <h1>{{ local ? 'Không mở được bản demo' : 'Không kết nối được' }}</h1>
    <p role="alert">{{ local ? 'Trình duyệt không đọc hoặc ghi được dữ liệu demo. Hãy tắt chế độ ẩn danh nếu đang bật, rồi thử lại.' : 'Máy chủ thư viện không trả lời. Hãy kiểm tra mạng rồi thử lại.' }}</p>
    <button type="button" class="btn btn-primary" @click="reload">Thử lại</button>
  </div>
  <p v-else-if="!session.ready" class="sr-only" role="status">Đang tải…</p>
  <div v-else class="shell" :class="shell">
    <header class="bar" @keydown.esc="shut">
      <button v-if="session.user" ref="toggle" type="button" class="btn menu-toggle" :aria-expanded="open" aria-controls="sidebar" @click="open = !open"><Menu :size="18" :stroke-width="1.75" aria-hidden="true" />Menu</button>
      <RouterLink class="brand" to="/"><BrandMark />Thư viện</RouterLink>
      <QuickBox v-if="shell === 'desk'" />
      <nav id="sidebar" class="sidebar" :class="{ open }" aria-label="Chức năng thư viện">
        <div v-for="(group, index) in menu" :key="index" class="nav-group">
          <p v-if="group.title" class="nav-title">{{ group.title }}</p>
          <RouterLink v-for="[path, text, icon] in group.items" :key="path" class="nav-link" :class="{ active: current(path), 'in-menu': path === '/ho-so' }"
            :aria-current="current(path) ? 'page' : undefined" :to="path"><component :is="icon" :size="16" :stroke-width="1.75" aria-hidden="true" />{{ text }}<span v-if="path === '/thong-bao' && session.unread" class="nav-count">{{ session.unread > 99 ? '99+' : session.unread }}<span class="sr-only"> chưa đọc</span></span></RouterLink>
        </div>
        <template v-if="!session.user">
          <RouterLink v-for="[path, text] in GUEST_LINKS" :key="path" class="nav-link" :class="{ active: current(path) }" :aria-current="current(path) ? 'page' : undefined" :to="path">{{ text }}</RouterLink>
        </template>
      </nav>
      <button v-if="session.user" type="button" class="scrim" :class="{ open }" aria-label="Đóng menu" tabindex="-1" @click="open = false"></button>
      <AccountMenu v-if="session.user" />
    </header>
    <main class="content">
      <p v-if="session.demo?.browser" class="demo-note demo-local">
        <span>Chế độ demo — Dữ liệu được lưu trên trình duyệt này.</span>
        <button type="button" class="link" @click="confirming = true">Khôi phục dữ liệu</button>
      </p>
      <p v-else-if="session.demo" class="demo-note">Bản demo với dữ liệu giả lập, đặt lại sau mỗi {{ session.demo.reset_hours }} giờ. Một số thao tác bị khóa.</p>
      <p v-if="session.notice" class="alert alert-error" role="alert">{{ session.notice }}</p>
      <RouterView :key="`${epoch}:${route.path}`" />
    </main>
  </div>
  <ConfirmDialog v-if="confirming" title="Khôi phục dữ liệu demo?" confirm-label="Khôi phục" danger :busy="resetting" @confirm="reset" @cancel="confirming = false">
    <p>Mọi thay đổi bạn đã làm trên trình duyệt này sẽ bị xóa, thay bằng dữ liệu mẫu ban đầu.</p>
  </ConfirmDialog>
  <ToastHost />
</template>
