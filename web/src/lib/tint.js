import { ref, watch } from 'vue'

const NEUTRAL = '#5b7a8c'
const known = new Map()
const hex = channels => `#${channels.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`

/** The strongest colour of a cover: pixels are grouped by hue and the most colourful group wins. */
function strongest(pixels) {
  const groups = Array.from({ length: 12 }, () => ({ weight: 0, sum: [0, 0, 0] }))
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = pixels.subarray(i, i + 3)
    const high = Math.max(r, g, b)
    const chroma = high - Math.min(r, g, b)
    if (chroma < 28) continue
    const hue = high === r ? ((g - b) / chroma + 6) % 6 : high === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
    const group = groups[Math.floor(hue * 2) % 12]
    group.weight += chroma
    ;[r, g, b].forEach((value, k) => { group.sum[k] += value * chroma })
  }
  const best = groups.reduce((a, b) => (b.weight > a.weight ? b : a))
  if (best.weight < pixels.length) return NEUTRAL
  const colour = best.sum.map(value => value / best.weight)
  // white text sits on this colour, so bright covers are taken down a step
  const light = colour[0] * 0.3 + colour[1] * 0.59 + colour[2] * 0.11
  const scale = Math.min(1, 150 / light)
  return hex(colour.map(value => value * scale))
}

function tintOf(src) {
  if (!src) return Promise.resolve(NEUTRAL)
  if (!known.has(src)) {
    known.set(src, new Promise(done => {
      const image = new Image()
      image.onerror = () => done(NEUTRAL)
      image.onload = () => {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = 24
          canvas.height = 34
          const context = canvas.getContext('2d')
          context.drawImage(image, 0, 0, 24, 34)
          done(strongest(context.getImageData(0, 0, 24, 34).data))
        } catch {
          // covers served from another origin cannot be read
          done(NEUTRAL)
        }
      }
      image.src = src
    }))
  }
  return known.get(src)
}

export function useTint(src) {
  const tint = ref(NEUTRAL)
  watch(src, async value => {
    const colour = await tintOf(value)
    if (value === src()) tint.value = colour
  }, { immediate: true })
  return tint
}
