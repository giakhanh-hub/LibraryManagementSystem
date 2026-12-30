<script setup>
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import SecretInput from '../components/SecretInput.vue'
import { request } from '../services/api'

const route = useRoute()
// read once, then taken out of the address bar and the history
const token = String(route.query.token ?? '')
if (token) useRouter().replace({ name: 'reset' })

const form = reactive({ password: '', password_confirm: '' })
const errors = ref({})
const message = ref('')
const done = ref('')
const busy = ref(false)

async function submit() {
  busy.value = true
  errors.value = {}
  message.value = ''
  try {
    await request('/api/password-resets', { method: 'POST', body: { token, ...form } })
    done.value = 'Đã đặt lại mật khẩu. Bạn có thể đăng nhập bằng mật khẩu mới.'
  } catch (failure) {
    errors.value = failure.errors ?? {}
    if (!errors.value.password && !errors.value.password_confirm) message.value = failure.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="page-narrow">
    <h1>Đặt lại mật khẩu</h1>
    <p v-if="done" class="alert alert-success" role="status">{{ done }}</p>
    <p v-else-if="!token" class="alert alert-error" role="alert">Liên kết không hợp lệ. Hãy mở đúng liên kết trong thư.</p>
    <template v-else>
      <p v-if="message" class="alert alert-error" role="alert">{{ message }}</p>
      <form class="form stacked" novalidate @submit.prevent="submit">
        <div class="field">
          <label class="label" for="password">Mật khẩu mới</label>
          <div>
            <SecretInput id="password" v-model="form.password" name="password" autocomplete="new-password" :aria-invalid="!!errors.password" />
            <p v-if="errors.password" class="field-error">{{ errors.password }}</p>
          </div>
        </div>
        <div class="field">
          <label class="label" for="password_confirm">Nhập lại mật khẩu</label>
          <div>
            <SecretInput id="password_confirm" v-model="form.password_confirm" name="password_confirm" autocomplete="new-password" :aria-invalid="!!errors.password_confirm" />
            <p v-if="errors.password_confirm" class="field-error">{{ errors.password_confirm }}</p>
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="busy">Đặt mật khẩu</button>
      </form>
    </template>
    <p class="links">
      <RouterLink to="/dang-nhap">Đăng nhập</RouterLink>
      <RouterLink v-if="message" to="/quen-mat-khau">Gửi lại yêu cầu</RouterLink>
    </p>
  </section>
</template>
