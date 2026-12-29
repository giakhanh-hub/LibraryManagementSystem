<script setup>
// Keyboard-wedge scanners type the code and press Enter; typing by hand works the same way.
import { onBeforeUnmount, onMounted, ref } from 'vue'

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
const cameraMessage = ref('')
let queue = Promise.resolve()
let stream
let timer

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
  clearInterval(timer)
  stream?.getTracks().forEach(track => track.stop())
  stream = null
  camera.value = false
}
async function start() {
  cameraMessage.value = ''
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    cameraMessage.value = 'Trình duyệt này không quét được bằng camera. Hãy dùng máy quét hoặc nhập mã.'
    return
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
  } catch (failure) {
    cameraMessage.value = failure.name === 'NotAllowedError'
      ? 'Bạn chưa cho phép dùng camera. Hãy cấp quyền trong trình duyệt hoặc nhập mã.'
      : 'Không mở được camera. Hãy dùng máy quét hoặc nhập mã.'
    return
  }
  camera.value = true
  await new Promise(requestAnimationFrame)
  video.value.srcObject = stream
  await video.value.play()
  const detector = new window.BarcodeDetector()
  let last = ''
  let seen = 0
  timer = setInterval(async () => {
    const [found] = await detector.detect(video.value).catch(() => [])
    // the same label stays in view for a while; count it once
    if (!found || (found.rawValue === last && Date.now() - seen < 2500)) return
    last = found.rawValue
    seen = Date.now()
    accept(last)
  }, 250)
}

onMounted(() => input.value.focus())
onBeforeUnmount(stop)
defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <div class="scan">
    <label :for="id" class="scan-label">{{ label }}</label>
    <form class="scan-row" @submit.prevent="submit">
      <input :id="id" ref="input" v-model="value" class="input mono" maxlength="40" autocomplete="off" spellcheck="false" :placeholder="placeholder" />
      <button type="submit" class="btn">Nhập mã</button>
      <button type="button" class="btn" :aria-pressed="camera" @click="camera ? stop() : start()">{{ camera ? 'Tắt camera' : 'Camera' }}</button>
    </form>
    <p v-if="pending" class="hint" role="status">Đang đọc mã…</p>
    <p v-if="cameraMessage" class="field-error" role="alert">{{ cameraMessage }}</p>
    <video v-if="camera" ref="video" class="scan-video" muted playsinline></video>
  </div>
</template>
