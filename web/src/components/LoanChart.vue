<script setup>
import { computed } from 'vue'
import { formatDate } from '../lib/format'

const props = defineProps({ series: { type: Array, required: true } })
const WIDTH = 720
const HEIGHT = 200
const LEFT = 30
const PLOT = 176

const top = computed(() => {
  const max = Math.max(1, ...props.series.flatMap(p => [p.loans, p.returns]))
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(s => max / s <= 4) ?? 2000
  return { step, max: Math.ceil(max / step) * step }
})
const ticks = computed(() => Array.from({ length: top.value.max / top.value.step + 1 }, (_, i) => i * top.value.step))
const y = value => PLOT - (value / top.value.max) * (PLOT - 8)
const slot = computed(() => (WIDTH - LEFT) / props.series.length)
const bar = computed(() => Math.max(1.5, Math.min(18, (slot.value - 4) / 2)))
const every = computed(() => Math.ceil(props.series.length / 8))
const name = label => (label.length === 7 ? `${label.slice(5)}/${label.slice(0, 4)}` : formatDate(label))
const short = label => (label.length === 7 ? `${label.slice(5)}/${label.slice(2, 4)}` : `${label.slice(8)}/${label.slice(5, 7)}`)
</script>

<template>
  <div class="legend" aria-hidden="true"><span><i class="series-loans"></i>Lượt mượn</span><span><i class="series-returns"></i>Lượt trả</span></div>
  <svg class="chart" :viewBox="`0 0 ${WIDTH} ${HEIGHT}`" role="img" aria-label="Lượt mượn và trả theo thời gian, số liệu ở bảng bên dưới">
    <g v-for="tick in ticks" :key="tick">
      <line class="grid-line" :x1="LEFT" :x2="WIDTH" :y1="y(tick)" :y2="y(tick)" />
      <text :x="LEFT - 6" :y="y(tick) + 4" text-anchor="end">{{ tick }}</text>
    </g>
    <g v-for="(point, index) in series" :key="point.label" :transform="`translate(${LEFT + index * slot}, 0)`">
      <title>{{ name(point.label) }}: {{ point.loans }} mượn, {{ point.returns }} trả</title>
      <rect :width="slot" :height="PLOT" fill="transparent" />
      <rect class="series-loans" :x="slot / 2 - bar - 1" :y="y(point.loans)" :width="bar" :height="PLOT - y(point.loans)" rx="1.5" />
      <rect class="series-returns" :x="slot / 2 + 1" :y="y(point.returns)" :width="bar" :height="PLOT - y(point.returns)" rx="1.5" />
      <text v-if="index % every === 0" :x="slot / 2" :y="HEIGHT - 6" text-anchor="middle">{{ short(point.label) }}</text>
    </g>
  </svg>
  <details>
    <summary>Xem số liệu</summary>
    <table class="table">
      <thead><tr><th>Thời gian</th><th class="num">Mượn</th><th class="num">Trả</th></tr></thead>
      <tbody>
        <tr v-for="point in series" :key="point.label">
          <td data-label="Thời gian">{{ name(point.label) }}</td><td data-label="Mượn" class="num">{{ point.loans }}</td><td data-label="Trả" class="num">{{ point.returns }}</td>
        </tr>
      </tbody>
    </table>
  </details>
</template>
