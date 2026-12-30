<script setup>
import { ref } from 'vue'
import BookCover from '../components/BookCover.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import FilterForm from '../components/FilterForm.vue'
import Pager from '../components/Pager.vue'
import StateBlock from '../components/StateBlock.vue'
import { formatDate, loanStatus, readerName } from '../lib/format'
import { useList } from '../lib/useList'
import { toast } from '../lib/toast'
import { request } from '../services/api'

const { filters, data, loading, error, errors, reload, search, setPage, setLimit, refreshing, filtered, clear } = useList('/api/loans', {
  book: '', reader: '', status: ['borrowing', 'overdue'], overdue_group: '', from: '', to: '',
})
const pending = ref(null)
const busy = ref(false)

function ask(action, loan) {
  pending.value = { action, loan }
}

async function run() {
  const { action, loan } = pending.value
  busy.value = true
  try {
    await request(`/api/loans/${loan.id}/${action}`, { method: 'POST' })
    toast(action === 'return'
      ? `Đã nhận trả sách “${loan.book_name}” của ${loan.reader_name}.`
      : `Đã gia hạn “${loan.book_name}” đến ${formatDate(loan.renew_to)}.`)
  } catch (failure) {
    toast(failure.message, 'error')
  } finally {
    busy.value = false
    pending.value = null
    await reload()
  }
}
</script>

<template>
  <section>
    <div class="page-head"><h1>Sổ mượn – trả</h1><RouterLink class="btn btn-primary" to="/muon-sach">Mượn sách</RouterLink></div>
    <FilterForm :filtered="filtered" @submit="search">
      <label>Sách<input v-model="filters.book" name="book" class="input" maxlength="100" placeholder="Tên, ISBN, mã" /></label>
      <label>Bạn đọc<input v-model="filters.reader" name="reader" class="input" maxlength="100" placeholder="Mã, tên, email" /></label>
      <label>Số ngày quá hạn
        <select v-model="filters.overdue_group" name="overdue_group" class="input" @change="search">
          <option value="">Tất cả</option>
          <option value="1-3">1–3 ngày</option>
          <option value="4-7">4–7 ngày</option>
          <option value="8-14">8–14 ngày</option>
          <option value="15+">Trên 14 ngày</option>
        </select>
      </label>
      <label class="half">Ngày mượn từ<input v-model="filters.from" name="from" type="date" class="input" :aria-invalid="!!errors.from" /></label>
      <label class="half">Đến<input v-model="filters.to" name="to" type="date" class="input" :aria-invalid="!!errors.to" /></label>
      <fieldset class="choices"><legend>Tình trạng</legend>
        <label><input v-model="filters.status" type="checkbox" value="borrowing" @change="search" /> Đang mượn</label>
        <label><input v-model="filters.status" type="checkbox" value="overdue" @change="search" /> Quá hạn</label>
        <label><input v-model="filters.status" type="checkbox" value="returned" @change="search" /> Đã trả</label>
      </fieldset>
      <button type="submit" class="btn">Tìm kiếm</button>
      <button v-if="filtered" type="button" class="link" @click="clear">Bỏ lọc</button>
    </FilterForm>
    <StateBlock :loading="loading" :refreshing="refreshing" :error="error" :empty="data?.total === 0" @retry="reload">
      <template v-if="data">
        <p class="count">Số phiếu tìm thấy: <strong>{{ data.total }}</strong></p>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Sách</th><th>Bạn đọc</th><th>Ngày mượn</th><th>Hạn trả</th><th>Ngày trả</th><th class="num">Gia hạn</th><th>Tình trạng</th><th class="row-actions"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            <tr v-for="loan in data.items" :key="loan.id">
              <td data-label="Sách" data-lead><div class="with-cover"><BookCover class="small" :book-id="loan.book_id" /><div>{{ loan.book_name }}<small v-if="loan.copy_code" class="sub">{{ loan.copy_code }}</small></div></div></td>
              <td data-label="Bạn đọc">{{ readerName(loan) }}</td>
              <td data-label="Ngày mượn" class="nowrap">{{ formatDate(loan.lent_on) }}</td>
              <td data-label="Hạn trả" class="nowrap">{{ formatDate(loan.due_on) }}</td>
              <td data-label="Ngày trả" class="nowrap" :data-empty="!loan.returned_on">{{ formatDate(loan.returned_on) }}</td>
              <td data-label="Gia hạn" class="num">{{ loan.renewals }}</td>
              <td data-label="Tình trạng"><span class="tag" :class="`tag-${loanStatus(loan).tone}`">{{ loanStatus(loan).text }}</span></td>
              <td class="row-actions">
                <button v-if="loan.can_return" type="button" class="btn btn-sm" @click="ask('return', loan)">Trả</button>
                <button v-if="loan.can_renew" type="button" class="btn btn-sm" @click="ask('renew', loan)">Gia hạn</button>
              </td>
            </tr>
          </tbody>
        </table></div>
        <Pager :data="data" @page="setPage" @limit="setLimit" />
      </template>
    </StateBlock>
    <ConfirmDialog v-if="pending" :title="pending.action === 'return' ? 'Nhận trả sách' : 'Gia hạn'"
      :confirm-label="pending.action === 'return' ? 'Xác nhận trả' : 'Gia hạn'" :busy="busy" @confirm="run" @cancel="pending = null">
      <template v-if="pending.action === 'return'">
        <p>Xác nhận bạn đọc {{ pending.loan.reader_name }} trả sách “{{ pending.loan.book_name }}”?</p>
        <p v-if="pending.loan.late_days" class="text-danger">Trả muộn {{ pending.loan.late_days }} ngày.</p>
      </template>
      <p v-else>Gia hạn sách “{{ pending.loan.book_name }}” đến {{ formatDate(pending.loan.renew_to) }}?</p>
    </ConfirmDialog>
  </section>
</template>
