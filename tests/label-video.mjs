import { code39 } from '../web/src/lib/code39.js'

/** Y4M video showing each barcode for three seconds with a blank second after it. */
export function labelVideo(codes) {
  const [width, height, fps] = [640, 360, 10]
  const frame = code => {
    const luma = Buffer.alloc(width * height, 235)
    if (code) {
      const { bars, width: units } = code39(code)
      const unit = Math.floor((width - 80) / units)
      const left = Math.floor((width - units * unit) / 2)
      for (let y = 100; y < 260; y++) {
        for (const [x, w] of bars) luma.fill(16, y * width + left + x * unit, y * width + left + (x + w) * unit)
      }
    }
    return Buffer.concat([Buffer.from('FRAME\n'), luma, Buffer.alloc(width * height / 2, 128)])
  }
  const blank = frame()
  const frames = codes.flatMap(code => [...Array(3 * fps).fill(frame(code)), ...Array(fps).fill(blank)])
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F${fps}:1 Ip A1:1 C420jpeg\n`), ...frames])
}
