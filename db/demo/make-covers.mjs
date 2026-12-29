// Generates the demo book covers (all titles are made up).
// node db/demo/make-covers.mjs  (run npm install in web first)
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../../web/package.json', import.meta.url))
const { chromium } = require('playwright')
const out = fileURLToPath(new URL('covers/', import.meta.url))

const range = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('')
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`
const circle = (x, y, r, fill, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`
const path = (d, stroke, width = 8, fill = 'none') => `<path d="${d}" stroke="${stroke}" stroke-width="${width}" fill="${fill}" stroke-linecap="round" stroke-linejoin="round"/>`

// drawing area is 520 x 420
const art = {
  braces: (a, b) => path('M180 60 q-60 0 -60 60 v50 q0 40 -40 40 q40 0 40 40 v50 q0 60 60 60', a, 22) + path('M340 60 q60 0 60 60 v50 q0 40 40 40 q-40 0 -40 40 v50 q0 60 -60 60', a, 22) + path('M235 270 L285 150', b, 22),
  table: (a, b) => range(5, r => range(4, c => rect(40 + c * 112, 60 + r * 64, 104, 56, r === 0 ? a : (r === 2 && c === 1 ? b : 'none'), `stroke="${a}" stroke-width="4"`))),
  dice: (a, b) => rect(70, 90, 190, 190, a, 'rx="26" transform="rotate(-9 165 185)"') + rect(280, 160, 170, 170, b, 'rx="24" transform="rotate(11 365 245)"') + [[120, 140], [165, 185], [210, 230]].map(([x, y]) => circle(x, y, 15, '#fff')).join('') + [[325, 205], [405, 285], [325, 285], [405, 205]].map(([x, y]) => circle(x, y, 13, '#fff')).join(''),
  windows: (a, b) => rect(50, 50, 300, 210, 'none', `stroke="${a}" stroke-width="10"`) + rect(50, 50, 300, 36, a) + rect(150, 160, 320, 210, b) + range(3, i => rect(180, 205 + i * 46, 250 - i * 50, 18, '#fff')),
  plants: (a, b) => range(5, i => path(`M${80 + i * 90} 300 v-${90 + (i % 3) * 50}`, a, 9) + circle(80 + i * 90 - 22, 215 - (i % 3) * 50, 25, a) + circle(80 + i * 90 + 22, 190 - (i % 3) * 50, 25, a)) + rect(30, 300, 460, 80, b),
  coins: (a, b) => range(4, c => range(2 + c, r => `<ellipse cx="${90 + c * 115}" cy="${350 - r * 36}" rx="50" ry="17" fill="${c === 3 ? b : a}" stroke="#fff" stroke-width="4"/>`)),
  calendar: (a, b) => range(5, r => range(6, c => rect(45 + c * 74, 70 + r * 62, 60, 48, (r * 6 + c) % 7 === 3 ? b : 'none', `stroke="${a}" stroke-width="4"`))) + path('M60 200 l24 24 l40 -46', b, 10),
  speech: (a, b) => path('M60 70 h290 v180 h-170 l-70 60 v-60 h-50 z', a, 6, a) + path('M230 190 h230 v140 h-40 v50 l-60 -50 h-130 z', b, 6, b) + range(3, i => rect(95, 115 + i * 40, 200 - i * 40, 14, '#fff')),
  ferry: (a, b) => circle(390, 110, 60, b) + path('M110 250 h300 l-40 60 h-220 z', a, 6, a) + rect(180, 190, 150, 60, a) + rect(225, 140, 30, 50, a) + range(3, i => path(`M20 ${335 + i * 30} q40 -22 80 0 t80 0 t80 0 t80 0 t80 0 t80 0`, a, 6)),
  talk: (a, b) => range(9, i => circle(260, 215, 30 + i * 19, 'none', `stroke="${i % 3 === 0 ? b : a}" stroke-width="7" stroke-dasharray="${70 + i * 90} 1200" transform="rotate(${i * 47} 260 215)"`)),
  circuit: (a, b) => path('M30 90 h140 v110 h130 v-130 h190 M30 330 h110 v-60 h220 v90 h130 M300 200 v70', a, 9) + [[30, 90], [490, 70], [30, 330], [490, 360], [170, 200], [360, 270]].map(([x, y]) => circle(x, y, 17, b)).join('') + rect(230, 165, 90, 70, b),
  notebook: (a, b) => rect(100, 30, 320, 380, '#fff') + range(9, i => rect(140, 85 + i * 34, i % 4 === 3 ? 140 : 240, 5, a)) + range(10, i => circle(100, 55 + i * 36, 9, a)) + rect(330, 30, 34, 130, b),
  rain: (a, b) => path('M40 200 L260 60 L480 200', a, 20) + rect(90, 215, 16, 170, a) + rect(414, 215, 16, 170, a) + range(30, i => path(`M${(i * 97) % 490 + 20} ${(i * 61) % 340 + 40} l-10 34`, b, 4)),
  river: (a, b) => path('M330 0 C150 100 420 190 230 280 C130 330 160 390 90 420', a, 56) + [[120, 90], [390, 200], [110, 250], [380, 340]].map(([x, y]) => path(`M${x - 40} ${y} l40 -34 l40 34 z`, b, 4, b)).join(''),
  contract: (a, b) => rect(110, 30, 300, 380, '#fff') + range(7, i => rect(145, 90 + i * 36, i === 6 ? 120 : 230, 7, a)) + path('M160 360 q30 -50 50 -10 t50 -5 t60 -12', b, 6) + circle(360, 345, 36, 'none', `stroke="${b}" stroke-width="7"`),
  shapes: (a, b) => rect(50, 60, 200, 200, a) + circle(320, 160, 100, b) + path('M150 390 L270 200 L390 390 z', '#1f1f1f', 4, '#1f1f1f'),
  street: (a, b) => [[30, 150, 90], [135, 60, 110], [260, 190, 80], [355, 110, 130]].map(([x, y, w]) => rect(x, y, w, 390 - y, a) + range(3, r => range(2, c => rect(x + 16 + c * (w - 54), y + 22 + r * 55, 24, 30, '#fff')))).join('') + circle(130, 350, 45, b) + circle(330, 355, 38, b),
  birds: (a, b) => path('M0 250 Q260 210 520 260', a, 8) + [[90, 228], [190, 218], [345, 228]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="34" ry="24" fill="${b}"/>` + circle(x + 30, y - 22, 16, b) + path(`M${x + 44} ${y - 22} l20 4`, a, 6) + path(`M${x - 30} ${y - 5} l-30 -14`, b, 12)).join('') + path('M320 80 q25 -30 50 0 q25 -30 50 0 M130 110 q18 -22 36 0 q18 -22 36 0', a, 6),
  chart: (a, b) => path('M50 40 V370 H490', a, 8) + [120, 210, 160, 290].map((h, i) => rect(90 + i * 100, 366 - h, 62, h, i === 3 ? b : a)).join('') + path('M80 300 L200 190 L300 250 L450 70', '#1f1f1f', 6),
  branches: (a, b) => path('M110 40 V390 M110 120 C110 180 290 150 290 220 V270 C290 330 110 300 110 360 M290 220 C290 170 420 180 420 100', a, 14) + [[110, 70], [110, 200], [110, 360], [290, 245], [420, 100]].map(([x, y], i) => circle(x, y, 27, i > 2 ? b : '#fff', `stroke="${a}" stroke-width="10"`)).join(''),
  tower: (a, b) => rect(180, 130, 160, 270, a) + path('M165 135 L260 30 L355 135 z', a, 4, a) + circle(260, 195, 46, b) + path('M260 195 v-28 M260 195 h22', a, 8) + path('M235 400 v-80 a25 25 0 0 1 50 0 v80', b, 4, b) + circle(430, 80, 34, b),
  signs: (a, b) => [[60, 40, 100, 320, a, '駅'], [200, 90, 110, 110, b, '本'], [340, 40, 120, 300, b, '茶'], [200, 230, 110, 140, a, '道']].map(([x, y, w, h, fill, word]) => rect(x, y, w, h, fill, 'rx="8"') + `<text x="${x + w / 2}" y="${y + h / 2 + 22}" text-anchor="middle" font-size="62" fill="#fff" font-family="Yu Gothic, Meiryo, serif">${word}</text>`).join(''),
  reading: (a, b) => path('M260 130 C190 80 90 80 40 110 V340 C90 310 190 310 260 360 C330 310 430 310 480 340 V110 C430 80 330 80 260 130 z', a, 10, '#fff') + path('M260 130 V360', a, 8) + range(5, i => path(`M75 ${150 + i * 35} h145 M300 ${150 + i * 35} h145`, i === 2 ? b : a, i === 2 ? 12 : 4)),
  meeting: (a, b) => circle(260, 215, 95, a) + range(6, i => circle(260 + 165 * Math.cos(i * Math.PI / 3), 215 + 165 * Math.sin(i * Math.PI / 3), 34, i === 0 ? b : 'none', `stroke="${a}" stroke-width="10"`)) + path('M260 215 v-55 M260 215 l42 24', '#fff', 11),
}

// name, author, drawing, paper, ink, first colour, second colour, serif title, title first
export const covers = [
  ['PHP cho người mới bắt đầu', 'Vương Hải Đăng', 'braces', '#2d3561', '#ffffff', '#c8d1ff', '#f2b134', false, true],
  ['Sổ tay truy vấn MySQL', 'Phan Yến Nhi', 'table', '#f1eee6', '#1d3b44', '#1d6f7a', '#e8a33d', false, false],
  ['Đếm và đoán: xác suất vui', 'Hồ Minh Khang', 'dice', '#f4d35e', '#22223b', '#d1495b', '#30638e', false, true],
  ['Dựng giao diện từng bước', 'Trịnh Bích Ngọc', 'windows', '#eef4ed', '#13315c', '#13315c', '#ee6c4d', false, false],
  ['Vườn ươm trên sân thượng', 'Đoàn Phú Quý', 'plants', '#f3efe0', '#264d36', '#3a7d44', '#b86b45', true, true],
  ['Tiêu ít hiểu nhiều', 'Lương Thu Thảo', 'coins', '#16473a', '#f6f1e4', '#d9a441', '#e76f51', true, true],
  ['Lập kế hoạch một học kỳ', 'Bùi Anh Tuấn', 'calendar', '#ffffff', '#1f2a37', '#52667a', '#d9534f', false, true],
  ['Mỗi ngày mười câu tiếng Anh', 'Ngô Kim Oanh', 'speech', '#fbe9d0', '#432818', '#bb4d3e', '#2a7f62', false, false],
  ['Chuyến phà cuối chiều', 'Dương Hạ Vi', 'ferry', '#e9a178', '#2b1d2e', '#3d2c4e', '#f7e1a0', true, false],
  ['Nói ra cho nhẹ lòng', 'Chu Nhật Minh', 'talk', '#cfe3e0', '#1e3d3a', '#2f6f68', '#e07a5f', true, true],
  ['Mạch điện quanh ta', 'Lý Công Thành', 'circuit', '#1b1f23', '#f2f2f2', '#59c9a5', '#f4a259', false, false],
  ['Ghi chép để nhớ lâu', 'Tô Diệu Linh', 'notebook', '#b5482f', '#fff8ee', '#6b7c93', '#f2c14e', true, true],
  ['Mưa qua hiên cũ', 'Hà An Nhiên', 'rain', '#31435a', '#f0ece2', '#f0ece2', '#9fb8d0', true, true],
  ['Đi dọc những triền đê', 'Kiều Văn Lộc', 'river', '#e8ddc3', '#35402a', '#5b8aa6', '#6f8f4e', true, false],
  ['Bản hợp đồng đầu tiên', 'Mạc Thu Hiền', 'contract', '#5c2a35', '#f7eee3', '#8a7f78', '#a8323e', true, true],
  ['Màu sắc và bố cục', 'Quách Lam Giang', 'shapes', '#f7f5f0', '#1f1f1f', '#e4572e', '#2e86ab', false, false],
  ['Ngõ nhỏ, khoảng xanh', 'Âu Đức Kiên', 'street', '#dfe7ea', '#20303a', '#44606e', '#6a9c5a', false, true],
  ['Chim trong thành phố', 'Lạc Bảo Yến', 'birds', '#bcd9ea', '#1c2b36', '#1c2b36', '#b5562f', true, false],
  ['Đọc biểu đồ cho đúng', 'Nghiêm Tấn Phát', 'chart', '#fdfaf3', '#232323', '#7a9e9f', '#d1495b', false, true],
  ['Git cho nhóm nhỏ', 'Thái Khôi Nguyên', 'branches', '#e6e1f0', '#2e2447', '#4a3b78', '#e59500', false, true],
  ['Người giữ chìa khóa gác chuông', 'Vi Thanh Sương', 'tower', '#101b2d', '#f4ead5', '#4a5a78', '#e9c46a', true, false],
  ['Tiếng Nhật qua biển hiệu', 'Khổng Mai Chi', 'signs', '#f6f1e8', '#27211c', '#b23a48', '#2d4a53', false, true],
  ['Đọc sâu giữa ngày vội', 'Uông Gia Huy', 'reading', '#8fae9b', '#14281f', '#1f4435', '#b5482f', true, true],
  ['Họp ngắn, việc rõ', 'Diệp Quang Vinh', 'meeting', '#f2c14e', '#26221a', '#26221a', '#b23a48', false, false],
]

function page([title, author, motif, paper, ink, first, second, serif, titleFirst]) {
  const heading = `<h1 style="font-family:${serif ? 'Cambria, \'Times New Roman\', serif' : '\'Segoe UI\', Arial, sans-serif'}">${title}</h1><p>${author}</p>`
  const drawing = `<svg viewBox="0 0 520 420" width="520" height="420">${art[motif](first, second)}</svg>`
  return `<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; width: 600px; height: 850px; background: ${paper}; color: ${ink}; font-family: 'Segoe UI', Arial, sans-serif;
      display: flex; flex-direction: column; align-items: center; justify-content: space-between; box-sizing: border-box; padding: 58px 40px; }
    header { align-self: stretch; text-align: ${titleFirst ? 'left' : 'center'}; }
    h1 { margin: 0 0 16px; font-size: 56px; line-height: 1.22; font-weight: ${serif ? 400 : 700}; text-wrap: balance; }
    p { margin: 0; font-size: 26px; }
  </style>${titleFirst ? `<header>${heading}</header>${drawing}` : `${drawing}<header>${heading}</header>`}`
}

// books 25 onwards reuse the drawings with other colours
const palettes = [['#2d3561', '#ffffff', '#c8d1ff', '#f2b134'], ['#f1eee6', '#1d3b44', '#1d6f7a', '#e8a33d'], ['#f4d35e', '#22223b', '#d1495b', '#30638e'],
  ['#16473a', '#f6f1e4', '#d9a441', '#e76f51'], ['#cfe3e0', '#1e3d3a', '#2f6f68', '#e07a5f'], ['#5c2a35', '#f7eee3', '#8a7f78', '#e9c46a'],
  ['#fdfaf3', '#232323', '#7a9e9f', '#d1495b'], ['#31435a', '#f0ece2', '#f0ece2', '#9fb8d0'], ['#e6e1f0', '#2e2447', '#4a3b78', '#e59500'], ['#8fae9b', '#14281f', '#1f4435', '#b5482f']]
const motifs = { CNTT: ['braces', 'table', 'windows', 'branches'], TNMT: ['plants', 'birds', 'river'], TOAN: ['dice', 'chart', 'shapes'],
  TAICHINH: ['coins', 'chart', 'contract'], DUAN: ['calendar', 'meeting'], NGONNGU: ['speech', 'signs'], TRUYEN: ['ferry', 'tower', 'rain'],
  THO: ['rain', 'river', 'street'], SUDIA: ['river', 'street', 'signs'], LUAT: ['contract', 'signs'], TAMLY: ['talk', 'reading'],
  THIETKE: ['shapes', 'windows'], DIENTU: ['circuit'], XAYDUNG: ['street', 'tower'], KYNANG: ['notebook', 'reading', 'calendar'] }
readFileSync(new URL('books.txt', import.meta.url), 'utf8').split(/\r?\n/).filter(line => line && !line.startsWith('#')).forEach((line, index) => {
  const [title, author, category] = line.split('|')
  const choices = motifs[category]
  covers.push([title, author, choices[index % choices.length], ...palettes[(index * 3) % palettes.length], index % 3 === 0, index % 2 === 0])
})

mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const tab = await browser.newPage({ viewport: { width: 600, height: 850 } })
for (const [index, cover] of covers.entries()) {
  await tab.setContent(page(cover))
  await tab.screenshot({ path: `${out}demo-${String(index + 1).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 85 })
}
await browser.close()
console.log(`${covers.length} covers written`)
