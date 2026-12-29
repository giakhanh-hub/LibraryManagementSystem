<script setup>
import { onMounted, reactive, ref } from 'vue'
import { addDays, formatDate, readerName, today } from '../lib/format'
import { query, request } from '../services/api'
import LoanChart from './LoanChart.vue'
import StateBlock from './StateBlock.vue'

const range = reactive({ from: addDays(today(), -29), to: today() })
const data = ref(null)
const loading = ref(true)
const error = ref('')
let serial = 0

async function load() {
  const mine = ++serial
  loading.value = !data.value
  error.value = ''
  try {
    const result = await request(`/api/dashboard${query(range)}`)
    if (mine === serial) data.value = result
  } catch (failure) {
    if (mine === serial) error.value = failure.message
  } finally {
    if (mine === serial) loading.value = false
  }
}
onMounted(load)
function preset(days) {
  Object.assign(range, { from: addDays(today(), 1 - days), to: today() })
  load()
}
const share = (value, list, key) => `${Math.round((100 * value) / Math.max(1, ...list.map(item => item[key])))}%`
</script>

<template>
  <!-- once there are figures, a refused range is shown by the form so the dates stay editable -->
  <StateBlock :loading="loading" :error="data ? '' : error" @retry="load">
    <template v-if="data">
      <div class="today">
        <section>
          <h2>Cần xử lý</h2>
          <ul class="tasks">
            <li><RouterLink :to="{ name: 'ledger', query: { status: 'overdue' } }">
              <strong :class="{ 'text-danger': data.overdue }">{{ data.overdue }}</strong><span>phiếu quá hạn</span></RouterLink></li>
            <li><RouterLink :to="{ name: 'ledger', query: { status: 'borrowing' } }">
              <strong>{{ data.due_soon }}</strong><span>phiếu đến hạn trong {{ data.due_soon_days }} ngày</span></RouterLink></li>
            <li><RouterLink to="/dat-truoc">
              <strong>{{ data.reservations }}</strong><span>yêu cầu đặt trước</span></RouterLink></li>
            <li><RouterLink :to="{ name: 'copies', query: { state: 'maintenance' } }">
              <strong>{{ data.damaged_or_lost }}</strong><span>bản hỏng, bảo trì hoặc mất</span></RouterLink></li>
          </ul>
        </section>
        <section class="today-late">
          <h2>Phiếu quá hạn lâu nhất</h2>
          <p v-if="!data.longest_overdue.length" class="state">Không có phiếu quá hạn.</p>
          <table v-else class="table">
            <thead><tr><th>Bạn đọc</th><th>Sách</th><th>Hạn trả</th><th class="num">Quá hạn</th></tr></thead>
            <tbody>
              <tr v-for="loan in data.longest_overdue" :key="loan.id">
                <td data-label="Bạn đọc">{{ readerName(loan) }}</td>
                <td data-label="Sách">{{ loan.book_name }}</td>
                <td data-label="Hạn trả">{{ formatDate(loan.due_on) }}</td>
                <td data-label="Quá hạn" class="num text-danger nowrap">{{ loan.late_days }} ngày</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <h2>Kho sách</h2>
      <dl class="figures">
        <div><dt>Đầu sách</dt><dd>{{ data.titles }}</dd><dd class="sub">{{ data.copies }} bản đang quản lý</dd></div>
        <div><dt>Còn trên kệ</dt><dd>{{ data.available }}</dd><dd class="sub">bản có thể mượn</dd></div>
        <div><dt>Đang được mượn</dt><dd>{{ data.borrowed }}</dd><dd class="sub">bản đang ở ngoài thư viện</dd></div>
      </dl>

      <h2>Trong khoảng thời gian</h2>
      <form class="filters" @submit.prevent="load">
        <label>Từ ngày<input v-model="range.from" name="from" type="date" class="input" /></label>
        <label>Đến<input v-model="range.to" name="to" type="date" class="input" /></label>
        <button type="submit" class="btn">Xem</button>
        <button type="button" class="btn" @click="preset(30)">30 ngày</button>
        <button type="button" class="btn" @click="preset(365)">12 tháng</button>
      </form>
      <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
      <dl class="figures">
        <div><dt>Lượt mượn</dt><dd>{{ data.loans }}</dd></div>
        <div><dt>Lượt trả</dt><dd>{{ data.returns }}</dd></div>
        <div><dt>Bạn đọc có mượn</dt><dd>{{ data.active_members }}</dd></div>
        <div><dt>Tỷ lệ trả muộn</dt><dd>{{ data.late_rate === null ? '—' : `${data.late_rate.toLocaleString('vi-VN')}%` }}</dd><dd class="sub">{{ data.late_returns }} lượt trên {{ data.returns }} lượt trả</dd></div>
      </dl>
      <LoanChart :series="data.series" />

      <div class="columns">
        <section>
          <h2>Được mượn nhiều</h2>
          <p v-if="!data.top_books.length" class="state">Chưa có lượt mượn.</p>
          <div v-for="item in data.top_books" :key="item.id" class="rank">
            <span>{{ item.name }}</span><span>{{ item.loans }}</span><i :style="{ width: share(item.loans, data.top_books, 'loans') }"></i>
          </div>
        </section>
        <section>
          <h2>Ít được mượn</h2>
          <div v-for="item in data.idle_books" :key="item.id" class="rank"><span>{{ item.name }}</span><span>{{ item.loans }}</span></div>
        </section>
        <section>
          <h2>Thể loại được mượn nhiều</h2>
          <p v-if="!data.categories.length" class="state">Chưa có lượt mượn.</p>
          <div v-for="item in data.categories" :key="item.name" class="rank">
            <span>{{ item.name }}</span><span>{{ item.loans }}</span><i :style="{ width: share(item.loans, data.categories, 'loans') }"></i>
          </div>
        </section>
        <section>
          <h2>Nhu cầu vượt số bản</h2>
          <p v-if="!data.demand.length" class="state">Không có đầu sách nào đang có hàng chờ.</p>
          <div v-for="item in data.demand" :key="item.id" class="rank">
            <RouterLink :to="{ name: 'copies', query: { book_id: item.id } }">{{ item.name }}</RouterLink><span>{{ item.waiting }} chờ / {{ item.copies }} bản</span>
          </div>
        </section>
      </div>
    </template>
  </StateBlock>
</template>
