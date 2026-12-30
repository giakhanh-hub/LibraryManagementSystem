// CSV and a minimal XLSX writer. Mirrors api/src/Spreadsheet.php byte for byte.

/** A cell starting like a formula is kept as text by a leading apostrophe. */
export function safe(value) {
  const text = String(value ?? '')
  return typeof value !== 'number' && /^\s*[=+\-@]|^[\t\r\n]/.test(text) ? `'${text}` : text
}

const field = text => (/[",\n\r\t ]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)

export function csv(header, rows) {
  const lines = [header, ...rows].map(row => row.map(value => field(safe(value))).join(',') + '\n')
  // the byte order mark tells Excel it is UTF-8
  return new TextEncoder().encode('\uFEFF' + lines.join(''))
}

const xmlText = value => String(value ?? '')
  .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]))

export function xlsx(header, rows) {
  const sheet = [header, ...rows].map(row => '<row>' + row.map(value => (typeof value === 'number'
    ? `<c><v>${value}</v></c>`
    // inline strings are never evaluated as formulas
    : `<c t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`)).join('') + '</row>').join('')
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pack = 'http://schemas.openxmlformats.org/package/2006'
  return zip({
    '[Content_Types].xml': `${xml}<Types xmlns="${pack}/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': `${xml}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${xml}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${xml}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${xml}<worksheet xmlns="${main}"><sheetData>${sheet}</sheetData></worksheet>`,
  })
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
const crc32 = bytes => {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Little-endian numbers: 2 bytes each for "v", 4 for "V", as PHP's pack() does. */
function numbers(format, values) {
  const bytes = []
  values.forEach((value, i) => {
    for (let b = 0; b < (format[i] === 'v' ? 2 : 4); b++) bytes.push((value >>> (8 * b)) & 0xff)
  })
  return bytes
}

/** A zip archive with uncompressed entries. */
function zip(files) {
  const encoder = new TextEncoder()
  const data = []
  const directory = []
  const signature = (a, b) => [0x50, 0x4b, a, b]
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name)
    const bytes = encoder.encode(content)
    // version, flags, method, time, date (1980-01-01), crc, sizes, name length, extra length
    const common = numbers('vvvvvVVVvv', [20, 0, 0, 0, 33, crc32(bytes), bytes.length, bytes.length, nameBytes.length, 0])
    directory.push(...signature(1, 2), ...numbers('v', [20]), ...common, ...numbers('vvvVV', [0, 0, 0, 0, data.length]), ...nameBytes)
    data.push(...signature(3, 4), ...common, ...nameBytes)
    for (const byte of bytes) data.push(byte)
  }
  const count = Object.keys(files).length
  const end = [...signature(5, 6), ...numbers('vvvvVVv', [0, 0, count, count, directory.length, data.length, 0])]
  const out = new Uint8Array(data.length + directory.length + end.length)
  out.set(data, 0)
  out.set(directory, data.length)
  out.set(end, data.length + directory.length)
  return out
}
