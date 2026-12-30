<script setup>
import { ref } from 'vue'
import { request } from '../services/api'

const email = ref('')
const error = ref('')
const message = ref('')
const done = ref('')
const busy = ref(false)

async function submit() {
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    await request('/api/password-requests', { method: 'POST', body: { email: email.value } })
    done.value = 'Đã ghi nhận. Nếu email này có tài khoản, thủ thư sẽ gửi liên kết đặt lại mật khẩu vào hộp thư đó.'
  } catch (failure) {
    error.value = failure.errors?.email ?? ''
    if (!error.value) message.value = failure.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="page-narrow">
    <h1>Quên mật khẩu</h1>
    <p v-if="done" class="alert alert-success" role="status">{{ done }}</p>
    <template v-else>
      <p class="muted">Thủ thư sẽ gửi vào email của bạn một liên kết để tự đặt mật khẩu mới.</p>
      <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>
      <form class="form stacked" novalidate @submit.prevent="submit">
        <div class="field">
          <label class="label" for="email">Email</label>
          <div>
            <input id="email" v-model="email" name="email" type="email" class="input" autocomplete="email" :aria-invalid="!!error" />
            <p v-if="error" class="field-error">{{ error }}</p>
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="busy">Gửi yêu cầu</button>
      </form>
    </template>
    <p class="links"><RouterLink to="/dang-nhap">Đăng nhập</RouterLink></p>
  </section>
</template>
