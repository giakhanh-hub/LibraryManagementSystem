<script setup>
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import FilePicker from '../components/FilePicker.vue'
import Thumb from '../components/Thumb.vue'
import { READER_TYPES } from '../lib/format'
import { formData } from '../lib/forms'
import { assetUrl, loadSession, request } from '../services/api'

const profile = ref(null)
const loadError = ref('')
const info = reactive({ name: '', avatar: null, busy: false, errors: {}, feedback: null })
const secret = reactive({ current_password: '', password: '', password_confirm: '', busy: false, errors: {}, feedback: null })
const preview = ref('')
const saves = ref(0) // a new key empties the file input

onMounted(async () => {
  try {
    profile.value = await request('/api/profile')
    info.name = profile.value.name
  } catch (failure) {
    loadError.value = failure.message
  }
})
onBeforeUnmount(() => preview.value && URL.revokeObjectURL(preview.value))

function pick(event) {
  if (preview.value) URL.revokeObjectURL(preview.value)
  info.avatar = event.target.files[0] ?? null
  preview.value = info.avatar ? URL.createObjectURL(info.avatar) : ''
}

async function send(form, action, success) {
  form.busy = true
  form.errors = {}
  form.feedback = null
  try {
    const result = await action()
    form.feedback = { tone: 'success', text: success }
    return result
  } catch (failure) {
    form.errors = failure.errors ?? {}
    form.feedback = { tone: 'error', text: failure.message }
  } finally {
    form.busy = false
  }
}

async function saveInfo() {
  const saved = await send(info, () => request('/api/profile', { method: 'POST', body: formData({ name: info.name, avatar: info.avatar }) }), 'Đã cập nhật hồ sơ.')
  if (!saved) return
  profile.value = saved
  pick({ target: { files: [] } })
  saves.value++
  await loadSession()
}

async function savePassword() {
  const { current_password, password, password_confirm } = secret
  const done = await send(secret, () => request('/api/profile/password', { method: 'POST', body: { current_password, password, password_confirm } }), 'Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.')
  if (done !== undefined) Object.assign(secret, { current_password: '', password: '', password_confirm: '' })
}
const PASSWORD_FIELDS = [['current_password', 'Mật khẩu hiện tại'], ['password', 'Mật khẩu mới'], ['password_confirm', 'Nhập lại mật khẩu mới']]
</script>

<template>
  <section class="page-form">
    <div class="page-head"><h1>Hồ sơ</h1></div>
    <p v-if="loadError" class="alert alert-error" role="alert">{{ loadError }}</p>
    <p v-else-if="!profile" class="state" role="status">Đang tải…</p>
    <template v-else>
      <h2>Thông tin tài khoản</h2>
      <p v-if="info.feedback" class="alert" :class="`alert-${info.feedback.tone}`" role="status">{{ info.feedback.text }}</p>
      <dl class="summary">
        <dt>Email</dt><dd class="break">{{ profile.email }}</dd>
        <dt>Mã</dt><dd>{{ profile.member_code || '(chưa cấp)' }}</dd>
        <dt>Phân loại</dt><dd>{{ READER_TYPES[profile.type] }}</dd>
      </dl>
      <form class="form profile-info" novalidate @submit.prevent="saveInfo">
        <div class="field">
          <label class="label" for="name">Họ và tên</label>
          <div><input id="name" v-model="info.name" name="name" class="input" :aria-invalid="!!info.errors.name" />
            <p v-if="info.errors.name" class="field-error">{{ info.errors.name }}</p></div>
        </div>
        <div class="field">
          <label class="label" for="avatar">Ảnh đại diện</label>
          <div>
            <Thumb v-if="preview || profile.avatar" :src="preview || assetUrl('avatar', profile.avatar)" alt="Ảnh đại diện" />
            <FilePicker id="avatar" :key="saves" :file="info.avatar" name="avatar" accept=".jpg,.jpeg,.png,.gif" @change="pick" />
            <p v-if="info.errors.avatar" class="field-error">{{ info.errors.avatar }}</p>
          </div>
        </div>
        <div class="actions"><button type="submit" class="btn btn-primary" :disabled="info.busy">Cập nhật</button></div>
      </form>

      <h2>Đổi mật khẩu</h2>
      <p v-if="secret.feedback" class="alert" :class="`alert-${secret.feedback.tone}`" role="status">{{ secret.feedback.text }}</p>
      <form class="form profile-password" novalidate @submit.prevent="savePassword">
        <div v-for="[name, label] in PASSWORD_FIELDS" :key="name" class="field">
          <label class="label" :for="name">{{ label }}</label>
          <div><input :id="name" v-model="secret[name]" :name="name" type="password" class="input"
              :autocomplete="name === 'current_password' ? 'current-password' : 'new-password'" :aria-invalid="!!secret.errors[name]" />
            <p v-if="secret.errors[name]" class="field-error">{{ secret.errors[name] }}</p></div>
        </div>
        <div class="actions"><button type="submit" class="btn btn-primary" :disabled="secret.busy">Đổi mật khẩu</button></div>
      </form>
    </template>
  </section>
</template>
