<script setup>
import { onMounted, ref } from 'vue'
import StateBlock from '../components/StateBlock.vue'
import { READER_TYPES } from '../lib/format'
import { request } from '../services/api'

const data = ref(null)
const error = ref('')

async function load() {
  error.value = ''
  try {
    data.value = await request('/api/library')
  } catch (failure) {
    error.value = failure.message
  }
}
onMounted(load)
</script>

<template>
  <section class="page-form">
    <div class="page-head"><h1>Quy định thư viện</h1></div>
    <StateBlock :loading="!data && !error" :error="error" @retry="load">
      <template v-if="data">
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Đối tượng</th><th class="num">Mượn tối đa</th><th class="num">Thời hạn</th><th>Gia hạn</th></tr></thead>
          <tbody>
            <tr v-for="policy in data.policies" :key="policy.member_type">
              <td data-label="Đối tượng" data-lead>{{ READER_TYPES[policy.member_type] }}</td>
              <td data-label="Mượn tối đa" class="num">{{ policy.max_open }} cuốn</td>
              <td data-label="Thời hạn" class="num">{{ policy.loan_days }} ngày</td>
              <td data-label="Gia hạn">{{ policy.max_renewals }} lần, mỗi lần {{ policy.renewal_days }} ngày</td>
            </tr>
          </tbody>
        </table></div>
        <h2>Đặt trước và gia hạn</h2>
        <ul class="rules">
          <li>Khi sách đã được mượn hết, bạn có thể đặt trước, tối đa {{ data.settings.max_reservations }} cuốn cùng lúc.</li>
          <li>Đến lượt, sách được giữ {{ data.settings.hold_hours }} giờ. Quá giờ, lượt chuyển cho người tiếp theo.</li>
          <li>Không gia hạn được khi phiếu đã quá hạn hoặc có người đang chờ cuốn đó.</li>
        </ul>
        <p class="links"><RouterLink to="/tra-cuu">Tra cứu sách</RouterLink></p>
      </template>
    </StateBlock>
  </section>
</template>
