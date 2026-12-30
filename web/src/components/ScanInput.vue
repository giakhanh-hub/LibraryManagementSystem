<script setup>
// Keyboard-wedge scanners type the code and press Enter; typing by hand works the same way.
// The camera stays on between reads, so a stack of books can be shown one after another.
import { Camera, CameraOff, ScanLine } from '@lucide/vue'
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { createDetector } from '../lib/detector'

const props = defineProps({
  label: { type: String, required: true },
  placeholder: { type: String, default: '' },
  // async (code) => void; codes are handled one after another, in scan order
  handler: { type: Function, required: true },
})

const id = `scan-${Math.random().toString(36).slice(2, 8)}`
const input = ref(null)
const video = ref(null)
const value = ref('')
const pending = ref(0)
const camera = ref(false)
const reading = ref(false)
const lastRead = ref('')
const cameras = ref([])
const cameraMessage = ref('')
let queue = Promise.resolve()
let stream
let timer
let audio
let run = 0

function accept(code) {
  pending.value++
  queue = queue.then(() => props.handler(code)).catch(() => {}).finally(() => { pending.value-- })
}
function submit() {
  const code = value.value.trim()
  value.value = ''
  if (code) accept(code)
}

function stop() {
  run++
  clearTimeout(timer)
  stream?.getTracks().forEach(track => track.stop())
  stream = null
  camera.value = false
  reading.value = false
  lastRead.value = ''
}

function beep() {
  if (!audio) return
  const tone = audio.createOscillator()
  const volume = audio.createGain()
  tone.frequency.value = 880
  volume.gain.value = 0.08
  tone.connect(volume).connect(audio.destination)
  tone.start()
  tone.stop(audio.currentTime + 0.08)
}

function watch(detector, mine) {
  let candidate = ''
  let hits = 0
  let accepted = ''
  let inView = 0
  const tick = async () => {
    const [found] = await detector.detect(video.value).catch(() => [])
    if (mine !== run) return
    const code = found?.rawValue.trim()
    if (code) {
      hits = code === candidate ? hits + 1 : 1
      candidate = code
      // two reads in a row rule out a misread; a label counts again after it has left the view
      if (hits >= 2) {
        const same = code === accepted && Date.now() - inView < 1500
        inView = Date.now()
        if (!same) {
          accepted = code
          lastRead.value = code
          beep()
          accept(code)
        }
      }
    }
    timer = setTimeout(tick, 120)
  }
  tick()
}

function refusal(failure) {
  if (failure.name === 'NotAllowedError') return 'Bạn chưa cho phép dùng camera. Hãy cấp quyền trong trình duyệt hoặc nhập mã.'
  if (failure.name === 'NotFoundError') return 'Không tìm thấy camera trên máy này. Hãy dùng máy quét hoặc nhập mã.'
  return 'Không mở được camera, có thể ứng dụng khác đang dùng. Hãy dùng máy quét hoặc nhập mã.'
}

async function start(deviceId) {
  stop()
  const mine = run
  cameraMessage.value = ''
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraMessage.value = window.isSecureContext
      ? 'Trình duyệt này không dùng được camera. Hãy dùng máy quét hoặc nhập mã.'
      : 'Camera chỉ mở được qua HTTPS hoặc localhost. Hãy dùng máy quét hoặc nhập mã.'
    return
  }
  const audioContext = window.AudioContext
  if (audioContext) audio ??= new audioContext()
  let opened
  try {
    opened = await navigator.mediaDevices.getUserMedia({
      video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }), width: { ideal: 1280 } },
    })
  } catch (failure) {
    if (mine === run) cameraMessage.value = refusal(failure)
    return
  }
  // closed or left the page while the permission prompt was open
  if (mine !== run) return opened.getTracks().forEach(track => track.stop())
  stream = opened
  camera.value = true
  await nextTick()
  video.value.srcObject = stream
  await video.value.play().catch(() => {})
  cameras.value = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput')
  try {
    const detector = await createDetector()
    if (mine !== run) return
    reading.value = true
    watch(detector, mine)
  } catch {
    if (mine !== run) return
    stop()
    cameraMessage.value = 'Không tải được bộ đọc mã. Hãy dùng máy quét hoặc nhập mã.'
  }
}

function nextCamera() {
  const current = stream?.getVideoTracks()[0]?.getSettings().deviceId
  const index = cameras.value.findIndex(device => device.deviceId === current)
  start(cameras.value[(index + 1) % cameras.value.length].deviceId)
}

onMounted(() => input.value.focus())
onBeforeUnmount(() => {
  stop()
  audio?.close()
})
defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <div class="scanner">
    <label :for="id" class="scan-label">{{ label }}</label>
    <form class="scan-row" @submit.prevent="submit">
      <ScanLine class="scan-icon" :size="22" :stroke-width="1.75" aria-hidden="true" />
      <input :id="id" ref="input" v-model="value" class="input" maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" :placeholder="placeholder" />
      <button type="submit" class="btn">Nhập mã</button>
      <button type="button" class="btn" :aria-pressed="camera" @click="camera ? stop() : start()"><component :is="camera ? CameraOff : Camera" :size="16" :stroke-width="1.75" aria-hidden="true" />{{ camera ? 'Tắt camera' : 'Camera' }}</button>
    </form>
    <p v-if="pending" class="hint" role="status">Đang đọc mã…</p>
    <p v-if="cameraMessage" class="field-error" role="alert">{{ cameraMessage }}</p>
    <div v-if="camera" class="viewfinder">
      <video ref="video" class="scan-video" muted playsinline></video>
      <p class="viewfinder-status" role="status">
        <template v-if="lastRead">Đã đọc <span class="code">{{ lastRead }}</span>. Đưa mã tiếp theo vào khung.</template>
        <template v-else-if="reading">Đưa mã vạch vào giữa khung hình.</template>
        <template v-else>Đang mở bộ đọc mã…</template>
      </p>
      <button v-if="cameras.length > 1" type="button" class="btn btn-sm" @click="nextCamera">Đổi camera</button>
    </div>
  </div>
</template>
