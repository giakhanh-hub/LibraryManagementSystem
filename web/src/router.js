import { createRouter, createWebHashHistory } from 'vue-router'
import { session } from './lib/session'
import { loadSession } from './services/api'

const screen = (path, name, component, title, access) => ({
  path, name, component: () => import(`./pages/${component}.vue`), meta: { title, access },
})

// access: guest | admin | user | any (signed in); none = public
const routes = [
  screen('/', 'home', 'HomePage', 'Trang chủ', 'any'),
  screen('/dang-nhap', 'login', 'LoginPage', 'Đăng nhập', 'guest'),
  screen('/dang-ky', 'register', 'RegisterPage', 'Đăng ký tài khoản', 'guest'),
  screen('/quen-mat-khau', 'forgot', 'ForgotPage', 'Quên mật khẩu', 'guest'),
  screen('/kich-hoat', 'activate', 'ActivatePage', 'Kích hoạt tài khoản'),
  screen('/dat-lai-mat-khau', 'reset', 'ResetPage', 'Đặt lại mật khẩu'),
  screen('/tra-cuu', 'catalog', 'CatalogPage', 'Tra cứu sách'),
  screen('/the-loai', 'categories', 'CategoryListPage', 'Thể loại', 'admin'),
  screen('/the-loai/them', 'category-new', 'CategoryFormPage', 'Thêm thể loại', 'admin'),
  screen('/the-loai/:id(\\d+)/sua', 'category-edit', 'CategoryFormPage', 'Sửa thể loại', 'admin'),
  screen('/sach', 'books', 'BookListPage', 'Sách', 'admin'),
  screen('/sach/them', 'book-new', 'BookFormPage', 'Thêm sách', 'admin'),
  screen('/sach/:id(\\d+)/sua', 'book-edit', 'BookFormPage', 'Sửa sách', 'admin'),
  screen('/ban-doc', 'users', 'UserListPage', 'Người dùng', 'admin'),
  screen('/ban-doc/them', 'user-new', 'UserFormPage', 'Thêm người dùng', 'admin'),
  screen('/ban-doc/:id(\\d+)/sua', 'user-edit', 'UserFormPage', 'Sửa người dùng', 'admin'),
  screen('/muon-sach', 'lend', 'LendPage', 'Mượn sách', 'admin'),
  screen('/so-muon-tra', 'ledger', 'LedgerPage', 'Sổ mượn – trả', 'admin'),
  screen('/lich-su-muon', 'history', 'HistoryPage', 'Lịch sử mượn', 'admin'),
  screen('/sach-cua-toi', 'my-books', 'MyBooksPage', 'Sách của tôi', 'user'),
  screen('/ho-so', 'profile', 'ProfilePage', 'Hồ sơ', 'user'),
  { path: '/:unknown(.*)*', redirect: '/' },
]

const router = createRouter({ history: createWebHashHistory(), routes, scrollBehavior: () => ({ top: 0 }) })

router.beforeEach(async to => {
  if (!session.ready) {
    try {
      await loadSession()
      session.failed = false
      session.ready = true
    } catch {
      session.failed = true
      return false
    }
  }
  const { access } = to.meta
  const role = session.user?.role
  if (access === 'guest') return role && !to.query.denied ? { name: 'home' } : true
  if (!access) return true
  if (!role) return { name: 'login' }
  if (access !== 'any' && access !== role) return { name: 'login', query: { denied: '1' } }
  return true
})

router.afterEach(to => {
  document.title = `${to.meta.title} · Thư viện`
})

export default router
