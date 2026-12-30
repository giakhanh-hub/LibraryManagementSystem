// Pictures chosen by the visitor stay in this browser as data URLs. Mirrors api/src/Uploads.php:
// the content decides the type, not the file name.

const LIMIT = 2 * 1024 * 1024
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif' }

/** Type and size from the first bytes of a PNG, GIF or JPEG. */
export function measure(bytes) {
  const at = (offset, text) => [...text].every((c, i) => bytes[offset + i] === c.charCodeAt(0))
  const u16 = offset => (bytes[offset] << 8) | bytes[offset + 1]
  if (bytes[0] === 0x89 && at(1, 'PNG') && at(12, 'IHDR')) {
    return { type: 'image/png', width: u16(16) * 65536 + u16(18), height: u16(20) * 65536 + u16(22) }
  }
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) {
    return { type: 'image/gif', width: bytes[6] | (bytes[7] << 8), height: bytes[8] | (bytes[9] << 8) }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let offset = 2; offset + 9 < bytes.length;) {
      if (bytes[offset] !== 0xff) return null
      const marker = bytes[offset + 1]
      // a start-of-frame marker carries the size
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: 'image/jpeg', height: u16(offset + 5), width: u16(offset + 7) }
      }
      offset += 2 + u16(offset + 2)
    }
  }
  return null
}

/** Reads a chosen file before the request transaction starts, which cannot wait. */
export async function readUpload(file) {
  if (file.size > LIMIT) return { name: file.name, tooBig: true }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const image = measure(bytes)
  let data = null
  if (image) {
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    data = `data:${image.type};base64,${btoa(binary)}`
  }
  return { name: file.name, image, data }
}

/** Returns [error message, data URL to keep]. */
export function inspect(file, extensions, required = false) {
  if (!file) return [required ? 'Chưa chọn ảnh.' : null, null]
  const message = `Chỉ nhận ảnh ${extensions.join(', ')}, dung lượng không quá 2MB.`
  if (file.tooBig || !file.image) return [message, null]
  const extension = file.name.split('.').pop().toLowerCase()
  const detected = EXTENSIONS[file.image.type]
  const { width, height } = file.image
  if (!extensions.includes(extension) || !extensions.includes(detected) || width < 1 || height < 1 || width > 8000 || height > 8000) {
    return [message, null]
  }
  return [null, file.data]
}
