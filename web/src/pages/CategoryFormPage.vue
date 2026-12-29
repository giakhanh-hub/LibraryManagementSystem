<script setup>
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FormFlow from '../components/FormFlow.vue'
import { request } from '../services/api'

const router = useRouter()
const id = useRoute().params.id
const initial = ref(id ? null : {})
const url = `/api/categories${id ? `/${id}` : ''}`

const fields = [
  { name: 'code', label: 'Mã thể loại', required: true, hint: 'Chữ in hoa và số, tối đa 10 ký tự.' },
  { name: 'name', label: 'Tên thể loại', required: true },
  { name: 'position', label: 'Thứ tự hiển thị', inputmode: 'numeric', required: true, hint: '0–999; số nhỏ hiển thị trước.' },
]
const submit = (values, check) => request(url + (check ? '?check=1' : ''), { method: 'POST', body: values })

onMounted(async () => {
  if (!id) return
  try {
    initial.value = await request(url)
  } catch {
    router.replace('/the-loai')
  }
})
</script>

<template>
  <section class="page-form">
    <div class="page-head"><h1>{{ id ? 'Sửa thể loại' : 'Thêm thể loại' }}</h1></div>
    <p v-if="!initial" class="state" role="status">Đang tải…</p>
    <FormFlow v-else :fields="fields" :initial="initial" :submit="submit" :save-label="id ? 'Cập nhật' : 'Đăng ký'"
      :done-message="id ? 'Đã lưu thay đổi của thể loại.' : 'Đã thêm thể loại mới.'">
      <template #cancel><RouterLink class="btn" to="/the-loai">Hủy</RouterLink></template>
      <template #done="{ reset }">
        <RouterLink class="btn" to="/">Trở về trang chủ</RouterLink>
        <button v-if="!id" type="button" class="btn" @click="reset">Thêm tiếp</button>
        <RouterLink class="btn btn-primary" to="/the-loai">Về danh sách</RouterLink>
      </template>
    </FormFlow>
  </section>
</template>
