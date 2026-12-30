<script setup>
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import SecretInput from '../components/SecretInput.vue'
import { applySession, session } from '../lib/session'
import { request, SESSION_PATH } from '../services/api'

const router = useRouter()
const form = reactive({ login: '', password: '' })
const errors = ref({})
const message = ref('')
const busy = ref(false)

// browser demo: one click fills in a demo account
function enter(role) {
  form.login = session.demo[role]
  form.password = session.demo.password
  submit()
}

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
  <section class="page-narrow">
    <h1>Đăng nhập</h1>
    <p v-if="$route.query.denied" class="alert alert-error" role="alert">Bạn không có quyền truy cập chức năng đó. Hãy đăng nhập bằng tài khoản phù hợp.</p>
    <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>
    <div v-if="session.demo?.browser" class="demo-roles">
      <button type="button" class="btn" :disabled="busy" @click="enter('librarian')">Vào với vai trò thủ thư</button>
      <button type="button" class="btn" :disabled="busy" @click="enter('reader')">Vào với vai trò bạn đọc</button>
    </div>
    <dl v-if="session.demo" class="demo-accounts">
      <div><dt>Thủ thư</dt><dd>{{ session.demo.librarian }}</dd></div>
      <div><dt>Bạn đọc</dt><dd>{{ session.demo.reader }}</dd></div>
      <div><dt>Mật khẩu</dt><dd>{{ session.demo.password }}</dd></div>
    </dl>
    <form class="form stacked" novalidate @submit.prevent="submit">
      <div class="field">
        <label class="label" for="login">Email hoặc mã đăng nhập</label>
        <div>
          <input id="login" v-model="form.login" name="login" class="input" autocomplete="username" autocapitalize="none" spellcheck="false" enterkeyhint="next" :aria-invalid="!!errors.login" />
          <p v-if="errors.login" class="field-error">{{ errors.login }}</p>
          <p v-else class="hint">Bạn đọc dùng email, thủ thư dùng mã đăng nhập</p>
        </div>
      </div>
      <div class="field">
        <label class="label" for="password">Mật khẩu</label>
        <div>
          <SecretInput id="password" v-model="form.password" name="password" autocomplete="current-password" enterkeyhint="go" :aria-invalid="!!errors.password" />
          <p v-if="errors.password" class="field-error">{{ errors.password }}</p>
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block" :disabled="busy">{{ busy ? 'Đang đăng nhập…' : 'Đăng nhập' }}</button>
    </form>
    <p v-if="!session.demo" class="links">
      <RouterLink to="/quen-mat-khau">Quên mật khẩu</RouterLink>
      <RouterLink to="/dang-ky">Đăng ký tài khoản</RouterLink>
    </p>
  </section>
</template>
