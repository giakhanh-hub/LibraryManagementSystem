<script setup>
import FormFlow from '../components/FormFlow.vue'
import { request } from '../services/api'
import { formData } from '../lib/forms'

const fields = [
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'password', label: 'Mật khẩu', type: 'password', required: true, hint: '8–32 ký tự, có cả chữ và số.' },
  { name: 'password_confirm', label: 'Nhập lại mật khẩu', type: 'password', required: true },
  { name: 'name', label: 'Họ và tên', required: true },
  { name: 'avatar', label: 'Ảnh đại diện', type: 'file', accept: '.jpg,.jpeg,.png,.gif', hint: 'jpg, png hoặc gif, tối đa 2MB.' },
]
const submit = (values, check) => request(`/api/register${check ? '?check=1' : ''}`, { method: 'POST', body: formData(values) })
const done = result => `Đăng ký thành công. Email kích hoạt đã được gửi tới ${result.email}. Vui lòng bấm vào liên kết trong email trong vòng 24 giờ.`
</script>

<template>
  <section class="page-form">
    <div class="page-head"><h1>Đăng ký tài khoản</h1></div>
    <FormFlow :fields="fields" :submit="submit" save-label="Đăng ký" :done-message="done">
      <template #cancel><RouterLink class="btn" to="/dang-nhap">Đăng nhập</RouterLink></template>
      <template #done><RouterLink class="btn btn-primary" to="/dang-nhap">Đến trang đăng nhập</RouterLink></template>
    </FormFlow>
  </section>
</template>
