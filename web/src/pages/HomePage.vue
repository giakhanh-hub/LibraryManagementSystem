<script setup>
import { onMounted, ref } from 'vue'
import StateBlock from '../components/StateBlock.vue'
import { session } from '../lib/session'
import { formatDate, readerName } from '../lib/format'
import { request } from '../services/api'

const admin = session.user.role === 'admin'
const LINKS = admin
  ? [
      ['Thể loại', [['/the-loai', 'Tìm kiếm'], ['/the-loai/them', 'Thêm mới']]],
      ['Sách', [['/sach', 'Tìm kiếm'], ['/sach/them', 'Thêm mới']]],
      ['Người dùng', [['/ban-doc', 'Tìm kiếm'], ['/ban-doc/them', 'Thêm mới']]],
      ['Mượn / trả', [['/muon-sach', 'Mượn sách'], ['/so-muon-tra', 'Sổ mượn – trả']]],
      ['Lịch sử mượn', [['/lich-su-muon', 'Xem lịch sử']]],
    ]
  : [['Tra cứu sách', [['/tra-cuu', 'Tìm sách']]], ['Sách của tôi', [['/sach-cua-toi', 'Phiếu mượn và gia hạn']]], ['Hồ sơ', [['/ho-so', 'Thông tin và mật khẩu']]]]
const data = ref(null)
const loading = ref(admin)
const error = ref('')

async function load() {
  if (!admin) return
  loading.value = true
  error.value = ''
  try {
    data.value = await request('/api/dashboard')
  } catch (failure) {
    error.value = failure.message
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<template>
  <section>
    <h1>Trang chủ</h1>
    <nav class="home-links" aria-label="Chức năng">
      <div v-for="[title, links] in LINKS" :key="title">
        <p class="home-title">{{ title }}</p>
        <RouterLink v-for="[to, label] in links" :key="to" :to="to">{{ label }}</RouterLink>
      </div>
    </nav>
    <h2 v-if="admin">Tổng quan hôm nay</h2>
    <StateBlock v-if="admin" :loading="loading" :error="error" @retry="load">
      <template v-if="admin && data">
        <p class="muted">{{ formatDate(data.today) }}</p>
        <dl class="figures">
          <div><dt>Đầu sách</dt><dd>{{ data.titles }}</dd><dd class="sub">{{ data.copies }} cuốn</dd></div>
          <div><dt>Đang được mượn</dt><dd>{{ data.borrowed }}</dd><dd class="sub">phiếu chưa trả</dd></div>
          <div><dt>Quá hạn</dt><dd :class="{ 'text-danger': data.overdue }">{{ data.overdue }}</dd>
            <dd class="sub"><RouterLink :to="{ name: 'ledger', query: { status: 'overdue' } }">Xem phiếu quá hạn</RouterLink></dd></div>
          <div><dt>Đến hạn trong 3 ngày</dt><dd>{{ data.due_soon }}</dd><dd class="sub">phiếu</dd></div>
        </dl>
        <h2>Phiếu quá hạn lâu nhất</h2>
        <p v-if="!data.longest_overdue.length" class="state">Không có phiếu quá hạn.</p>
        <table v-else class="table">
          <thead><tr><th>Bạn đọc</th><th>Sách</th><th>Hạn trả</th><th class="num">Quá hạn</th></tr></thead>
          <tbody>
            <tr v-for="loan in data.longest_overdue" :key="loan.id">
              <td data-label="Bạn đọc">{{ readerName(loan) }}</td>
              <td data-label="Sách">{{ loan.book_name }}</td>
              <td data-label="Hạn trả">{{ formatDate(loan.due_on) }}</td>
              <td data-label="Quá hạn" class="num text-danger">{{ loan.late_days }} ngày</td>
            </tr>
          </tbody>
        </table>
      </template>
    </StateBlock>
  </section>
</template>
