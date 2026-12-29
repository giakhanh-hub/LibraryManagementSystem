<script setup>
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import BookCards from '../components/BookCards.vue'
import { applySession, session } from '../lib/session'
import { request, SESSION_PATH } from '../services/api'

const router = useRouter()
const form = reactive({ login: '', password: '' })
const errors = ref({})
const message = ref('')
const busy = ref(false)
const recent = ref([])
// only decoration for this page, so a failure just leaves it out
onMounted(() => request('/api/catalogue').then(data => { recent.value = data.items.slice(0, 6) }).catch(() => {}))

async function submit() {
  busy.value = true
  message.value = ''
  errors.value = {}
  try {
    applySession(await request(SESSION_PATH, { method: 'POST', body: form }))
    session.notice = ''
    router.push({ name: 'home' })
  } catch (failure) {
    errors.value = failure.errors ?? {}
    if (!errors.value.login && !errors.value.password) message.value = failure.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="welcome">
  <section class="signin">
    <h1>Đăng nhập</h1>
    <p v-if="$route.query.denied" class="alert alert-error" role="alert">Bạn không có quyền truy cập chức năng đó. Hãy đăng nhập bằng tài khoản phù hợp.</p>
    <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>
    <dl v-if="session.demo" class="demo-accounts">
      <div><dt>Thủ thư</dt><dd>{{ session.demo.librarian }}</dd></div>
      <div><dt>Bạn đọc</dt><dd>{{ session.demo.reader }}</dd></div>
      <div><dt>Mật khẩu</dt><dd>{{ session.demo.password }}</dd></div>
    </dl>
    <form class="form stacked login" novalidate @submit.prevent="submit">
      <div class="field">
        <label class="label" for="login">Người dùng</label>
        <div>
          <p v-if="errors.login" class="field-error">{{ errors.login }}</p>
          <input id="login" v-model="form.login" name="login" class="input" autocomplete="username" :aria-invalid="!!errors.login" />
          <p class="hint">Bạn đọc nhập email, thủ thư nhập mã đăng nhập.</p>
        </div>
      </div>
      <div class="field">
        <label class="label" for="password">Mật khẩu</label>
        <div>
          <p v-if="errors.password" class="field-error">{{ errors.password }}</p>
          <input id="password" v-model="form.password" name="password" type="password" class="input" autocomplete="current-password" :aria-invalid="!!errors.password" />
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block" :disabled="busy">{{ busy ? 'Đang đăng nhập…' : 'Đăng nhập' }}</button>
    </form>
    <p v-if="!session.demo" class="links">
      <RouterLink to="/quen-mat-khau">Quên mật khẩu</RouterLink>
      <RouterLink to="/dang-ky">Đăng ký tài khoản</RouterLink>
    </p>
  </section>
  <section v-if="recent.length" class="arrivals">
    <h2>Sách mới nhập</h2>
    <BookCards :books="recent" />
    <p class="links"><RouterLink to="/tra-cuu">Xem tất cả sách</RouterLink></p>
  </section>
  </div>
</template>
