<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FormFlow from '../components/FormFlow.vue'
import { forgetCover } from '../lib/books'
import { formData } from '../lib/forms'
import { assetUrl, request } from '../services/api'

const router = useRouter()
const id = useRoute().params.id
const book = ref(null)
const categories = ref(null)
const error = ref('')
const url = `/api/books${id ? `/${id}` : ''}`

const fields = computed(() => [
  { name: 'category_id', label: 'Thể loại', type: 'select', required: true, options: categories.value.map(c => ({ value: c.id, label: c.name })) },
  { name: 'isbn', label: 'ISBN', hint: '10 hoặc 13 chữ số, có thể nhập dấu gạch ngang.' },
  { name: 'name', label: 'Tên sách', required: true },
  { name: 'author', label: 'Tác giả', required: true, hint: 'Nhiều tác giả cách nhau bằng dấu phẩy.' },
  { name: 'publisher', label: 'Nhà xuất bản' },
  { name: 'year', label: 'Năm xuất bản', inputmode: 'numeric' },
  { name: 'shelf', label: 'Vị trí kệ', hint: 'Ví dụ A2-05.' },
  // later copies are added one by one on the copies screen
  ...(id ? [] : [{ name: 'quantity', label: 'Số bản', inputmode: 'numeric', required: true, hint: 'Mỗi bản được cấp mã và mã vạch riêng.' }]),
  { name: 'cover', label: 'Ảnh bìa', type: 'file', accept: '.jpg,.jpeg,.png', hint: 'jpg hoặc png, tối đa 2MB.', current: assetUrl('cover', book.value?.cover) },
  { name: 'keywords', label: 'Từ khóa', hint: 'Cách nhau bằng dấu phẩy, dùng cho tìm kiếm và gợi ý.' },
  { name: 'description', label: 'Mô tả', type: 'textarea' },
])
const submit = (values, check) => {
  if (!check && id) forgetCover(Number(id))
  return request(url + (check ? '?check=1' : ''), { method: 'POST', body: formData(values) })
}

onMounted(async () => {
  try {
    const list = await request('/api/books')
    if (id) book.value = await request(url)
    categories.value = list.categories
  } catch (failure) {
    if (failure.status === 404) router.replace('/sach')
    else error.value = failure.message
  }
})
</script>

<template>
  <section class="page-form">
    <div class="page-head"><h1>{{ id ? 'Sửa sách' : 'Thêm sách' }}</h1></div>
    <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
    <p v-else-if="!categories" class="state" role="status">Đang tải…</p>
    <FormFlow v-else :fields="fields" :initial="book ?? {}" :submit="submit" :save-label="id ? 'Cập nhật' : 'Đăng ký'"
      :done-message="id ? 'Đã lưu thay đổi của sách.' : 'Đã thêm sách vào kho.'">
      <template #cancel><RouterLink class="btn" to="/sach">Hủy</RouterLink></template>
      <template #done="{ reset }">
        <RouterLink class="btn" to="/">Trở về trang chủ</RouterLink>
        <button v-if="!id" type="button" class="btn" @click="reset">Thêm tiếp</button>
        <RouterLink class="btn btn-primary" to="/sach">Về danh sách</RouterLink>
      </template>
    </FormFlow>
  </section>
</template>
