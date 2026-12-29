<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'

const route = useRoute()
const view = computed(() => ({
  ok: { tone: 'success', text: 'Kích hoạt tài khoản thành công. Bạn có thể đăng nhập.', link: ['/dang-nhap', 'Đăng nhập'] },
  expired: { tone: 'error', text: 'Liên kết kích hoạt đã hết hạn. Vui lòng đăng ký lại.', link: ['/dang-ky', 'Đăng ký'] },
}[route.query.result] ?? { tone: 'error', text: 'Liên kết kích hoạt không hợp lệ hoặc đã được sử dụng.', link: ['/dang-nhap', 'Đăng nhập'] }))
</script>

<template>
  <section class="page-narrow">
    <h1>Kích hoạt tài khoản</h1>
    <p class="alert" :class="`alert-${view.tone}`" role="status">{{ view.text }}</p>
    <p class="links"><RouterLink :to="view.link[0]">{{ view.link[1] }}</RouterLink></p>
  </section>
</template>
