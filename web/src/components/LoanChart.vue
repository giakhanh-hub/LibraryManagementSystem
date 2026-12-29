<script setup>
// Loans rise from the line, returns hang below it, one pair for each day or month.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { formatDate } from '../lib/format'

const props = defineProps({ series: { type: Array, required: true }, loans: { type: Number, required: true }, returns: { type: Number, required: true } })
const UP = 74
const DOWN = 52
const HEIGHT = UP + DOWN + 22

const frame = ref(null)
const width = ref(640)
const at = ref(-1)
// drawn at its real size, so the labels keep theirs on every screen
const observer = new ResizeObserver(([entry]) => { width.value = Math.max(200, entry.contentRect.width) })
onMounted(() => observer.observe(frame.value))
onBeforeUnmount(() => observer.disconnect())

const top = computed(() => Math.max(1, ...props.series.flatMap(point => [point.loans, point.returns])))
const slot = computed(() => width.value / props.series.length)
const gap = computed(() => (slot.value > 12 ? 4 : slot.value > 5 ? 2 : 0.5))
const bar = computed(() => Math.min(36, slot.value - gap.value))
const point = computed(() => props.series[at.value])
const name = label => (label.length === 7 ? `Tháng ${label.slice(5)}/${label.slice(0, 4)}` : formatDate(label))
const short = label => (label.length === 7 ? `${label.slice(5)}/${label.slice(2, 4)}` : `${label.slice(8)}/${label.slice(5, 7)}`)
const labels = computed(() => {
  const count = Math.min(props.series.length, Math.max(2, Math.min(7, Math.floor(width.value / 90))))
  return Array.from({ length: count }, (_, i) => (count === 1 ? 0 : Math.round((i * (props.series.length - 1)) / (count - 1))))
})
// rounded at the end away from the line
function shape(value, room, down) {
  const height = (value / top.value) * room
  if (!value) return ''
  const x = (slot.value - bar.value) / 2
  const r = Math.min(3, bar.value / 2, height)
  const [base, end, near] = down ? [UP + 1, UP + 1 + height, UP + 1 + height - r] : [UP, UP - height, UP - height + r]
  return `M${x} ${base}V${near}Q${x} ${end} ${x + r} ${end}H${x + bar.value - r}Q${x + bar.value} ${end} ${x + bar.value} ${near}V${base}Z`
}

function move(event) {
  const box = event.currentTarget.getBoundingClientRect()
  at.value = Math.max(0, Math.min(props.series.length - 1, Math.floor(((event.clientX - box.left) / box.width) * props.series.length)))
}
function step(by) {
  const from = at.value < 0 ? (by > 0 ? -1 : props.series.length) : at.value
  at.value = Math.max(0, Math.min(props.series.length - 1, from + by))
}
</script>

<template>
  <div ref="frame">
    <p class="chart-head" aria-live="polite">
      <template v-if="point"><span class="when">{{ name(point.label) }}</span><span><i class="series-loans"></i>{{ point.loans }} mượn</span><span><i class="series-returns"></i>{{ point.returns }} trả</span></template>
      <template v-else><span><i class="series-loans"></i>Mượn {{ loans }} lượt</span><span><i class="series-returns"></i>Trả {{ returns }} lượt</span><slot /></template>
    </p>
    <svg class="chart" :viewBox="`0 0 ${width} ${HEIGHT}`" :height="HEIGHT" role="img" tabindex="0"
      :aria-label="`${loans} lượt mượn và ${returns} lượt trả, số liệu ở bảng bên dưới`"
      @pointermove="move" @pointerleave="at = -1" @blur="at = -1" @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)">
      <defs>
        <linearGradient id="fill-loans" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#e87f3c" /><stop offset="1" stop-color="#d96a26" /></linearGradient>
        <linearGradient id="fill-returns" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#3aa583" /><stop offset="1" stop-color="#55cda4" /></linearGradient>
      </defs>
      <g v-for="(item, index) in series" :key="item.label" :class="{ dim: at >= 0 && at !== index }" :transform="`translate(${index * slot}, 0)`">
        <title>{{ name(item.label) }}: {{ item.loans }} mượn, {{ item.returns }} trả</title>
        <rect :width="slot" :height="HEIGHT" fill="transparent" />
        <path :d="shape(item.loans, UP - 2, false)" fill="url(#fill-loans)" />
        <path :d="shape(item.returns, DOWN, true)" fill="url(#fill-returns)" />
      </g>
      <line class="base" x1="0" :x2="width" :y1="UP + 0.5" :y2="UP + 0.5" />
      <text v-for="(index, i) in labels" :key="index" :x="i === 0 ? 0 : i === labels.length - 1 ? width : (index + 0.5) * slot" :y="HEIGHT - 4"
        :text-anchor="i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'">{{ short(series[index].label) }}</text>
    </svg>
    <details class="chart-data">
      <summary>Xem số liệu</summary>
      <table class="table">
        <thead><tr><th>Thời gian</th><th class="num">Mượn</th><th class="num">Trả</th></tr></thead>
        <tbody>
          <tr v-for="item in series" :key="item.label">
            <td data-label="Thời gian">{{ name(item.label) }}</td><td data-label="Mượn" class="num">{{ item.loans }}</td><td data-label="Trả" class="num">{{ item.returns }}</td>
          </tr>
        </tbody>
      </table>
    </details>
  </div>
</template>
