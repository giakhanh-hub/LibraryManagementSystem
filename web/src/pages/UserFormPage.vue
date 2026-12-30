<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FormFlow from '../components/FormFlow.vue'
import { READER_TYPES } from '../lib/format'
import { formData } from '../lib/forms'
import { session } from '../lib/session'
import { assetUrl, request } from '../services/api'

const router = useRouter()
const id = useRoute().params.id
const user = ref(id ? null : { type: '' })
const url = `/api/members${id ? `/${id}` : ''}`

const fields = computed(() => [
  { name: 'name', label: 'Họ và tên', required: true },
  { name: 'type', label: 'Phân loại', type: 'radio', required: true, options: Object.entries(READER_TYPES).map(([value, label]) => ({ value, label })) },
  { name: 'member_code', label: 'Mã người dùng', required: true, hint: 'Mã sinh viên hoặc giáo viên, tối đa 10 chữ hoặc số' },
  { name: 'email', label: 'Email', type: 'email', required: true },
  { name: 'password', label: id ? 'Mật khẩu mới' : 'Mật khẩu ban đầu', type: 'password', required: !id,
    hint: session.demo?.browser ? `Bản demo không lưu mật khẩu. Tài khoản nào cũng đăng nhập bằng ${session.demo.password}`
      : id ? 'Để trống nếu không đổi' : '8–32 ký tự, có cả chữ và số' },
  { name: 'description', label: 'Mô tả chi tiết', type: 'textarea', required: true },
  { name: 'avatar', label: 'Ảnh đại diện', type: 'file', required: !id, accept: '.jpg,.jpeg,.png,.gif',
    hint: 'jpg, png hoặc gif, tối đa 2MB', current: assetUrl('avatar', user.value?.avatar) },
])
const submit = (values, check) => request(url + (check ? '?check=1' : ''), { method: 'POST', body: formData(values) })

onMounted(async () => {
  if (!id) return
  try {
    user.value = await request(url)
  } catch {
    router.replace('/ban-doc')
  }
})
</script>

<template>
  <section class="page-form">
    <div class="page-head"><h1>{{ id ? 'Sửa người dùng' : 'Thêm người dùng' }}</h1></div>
    <p v-if="!user" class="state" role="status">Đang tải…</p>
    <FormFlow v-else :fields="fields" :initial="user" :submit="submit" :save-label="id ? 'Cập nhật' : 'Đăng ký'"
      :done-message="id ? 'Đã lưu thay đổi của tài khoản.' : 'Đã tạo tài khoản mới.'">
      <template #cancel><RouterLink class="btn" to="/ban-doc">Hủy</RouterLink></template>
      <template #done="{ reset }">
        <RouterLink class="btn" to="/">Trở về trang chủ</RouterLink>
        <button v-if="!id" type="button" class="btn" @click="reset">Thêm tiếp</button>
        <RouterLink class="btn btn-primary" to="/ban-doc">Về danh sách</RouterLink>
      </template>
    </FormFlow>
  </section>
</template>
