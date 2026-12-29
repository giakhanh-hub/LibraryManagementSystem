// Code 39: nine elements per character (bar, space, ... bar), three of them wide.
const BARS = ['10001', '01001', '11000', '00101', '10100', '01100', '00011', '10010', '01010', '00110']
const GROUPS = [['1234567890', 1], ['ABCDEFGHIJ', 2], ['KLMNOPQRST', 3], ['UVWXYZ-. *', 0]]

export const PATTERNS = Object.fromEntries(GROUPS.flatMap(([characters, wideSpace]) => [...characters].map((character, i) => [
  character,
  [...BARS[i]].map((bar, position) => bar + (position < 4 ? (position === wideSpace ? '1' : '0') : '')).join(''),
])))

/** Black rectangles [x, width] in units of a narrow bar, and the total width. */
export function code39(text) {
  const value = `*${String(text).toUpperCase()}*`
  const bars = []
  let x = 0
  for (const character of value) {
    const pattern = PATTERNS[character]
    if (!pattern) return null
    ;[...pattern].forEach((wide, index) => {
      const width = wide === '1' ? 3 : 1
      if (index % 2 === 0) bars.push([x, width])
      x += width
    })
    x += 1
  }
  return { bars, width: x - 1 }
}
