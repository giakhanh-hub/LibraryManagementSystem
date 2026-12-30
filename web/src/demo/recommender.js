// Content-based suggestions: TF-IDF vectors and cosine similarity. A line-for-line port of
// api/src/Recommender.php, so both versions suggest the same books. See docs/recommendations.md.

const WEIGHTS = { title: 2, keywords: 3, author: 4, category: 3, summary: 1 }

const STOP = new Set(['va', 'cua', 'la', 'cho', 'trong', 'mot', 'nhung', 'cac', 'voi', 've', 'tu', 'den', 'khi', 'nguoi', 'co', 'khong',
  'the', 'nao', 'de', 'o', 'ra', 'len', 'qua', 'theo', 'nay', 'do', 'duoc', 'ban', 'cach', 'nhu', 'moi', 'hon'])

const MARKED = {
  a: 'àáảãạăằắẳẵặâầấẩẫậ', e: 'èéẻẽẹêềếểễệ', i: 'ìíỉĩị', o: 'òóỏõọôồốổỗộơờớởỡợ', u: 'ùúủũụưừứửữự', y: 'ỳýỷỹỵ', d: 'đ',
}
const PLAIN = new Map(Object.entries(MARKED).flatMap(([plain, marked]) => [...marked].map(c => [c, plain])))

export function fold(text) {
  let out = ''
  for (const c of text.toLowerCase()) out += PLAIN.get(c) ?? c
  // marks typed separately from their letter
  return out.replace(/\p{M}+/gu, '')
}

/** Words and neighbouring pairs: most Vietnamese words are two syllables. */
export function terms(text) {
  const found = []
  // a pair never crosses punctuation, so two keywords in a list stay apart
  for (const phrase of fold(text).split(/[^\p{L}\p{M}\p{N}\s]+/u)) {
    const words = phrase.match(/[\p{L}\p{N}]+/gu) ?? []
    words.forEach((word, i) => {
      if ([...word].length > 1 && !STOP.has(word)) found.push(word)
      if (i > 0) found.push(`${words[i - 1]}_${word}`)
    })
  }
  return found
}

function normalise(vector) {
  let squares = 0
  for (const value of vector.values()) squares += value * value
  const length = Math.sqrt(squares)
  return length > 0 ? new Map([...vector].map(([term, value]) => [term, value / length])) : new Map()
}

/** books: id => {title, author, category, keywords, summary}; returns id => Map(term => weight) */
export function vectors(books) {
  const counts = new Map()
  const seen = new Map()
  for (const [id, book] of books) {
    const tf = new Map()
    for (const [field, weight] of Object.entries(WEIGHTS)) {
      const value = String(book[field] ?? '')
      // the whole author and category names also count as one term each
      const list = field === 'author' || field === 'category' ? (value === '' ? [] : [`${field}:${fold(value)}`]) : terms(value)
      for (const term of list) tf.set(term, (tf.get(term) ?? 0) + weight)
    }
    counts.set(id, tf)
    for (const term of tf.keys()) seen.set(term, (seen.get(term) ?? 0) + 1)
  }
  const total = books.size
  return new Map([...counts].map(([id, tf]) => [
    id, normalise(new Map([...tf].map(([term, count]) => [term, count * (Math.log((1 + total) / (1 + seen.get(term))) + 1)]))),
  ]))
}

export function similarity(a, b) {
  if (a.size > b.size) [a, b] = [b, a]
  let sum = 0
  for (const [term, value] of a) sum += value * (b.get(term) ?? 0)
  return sum
}

/** Candidates against the books a reader already knows, best first; `like` is the closest known book. */
export function rank(all, known, limit = 6, minimum = 0.05, skip = []) {
  const profile = new Map()
  for (const id of known) for (const [term, value] of all.get(id) ?? []) profile.set(term, (profile.get(term) ?? 0) + value)
  const unit = normalise(profile)
  const excluded = new Set([...known, ...skip])
  const scored = []
  for (const [id, vector] of all) {
    if (excluded.has(id)) continue
    const score = similarity(unit, vector)
    if (score >= minimum) scored.push({ id, score: Math.round(score * 10000) / 10000 })
  }
  scored.sort((a, b) => b.score - a.score || a.id - b.id)
  return scored.slice(0, limit).map(match => {
    let like = 0
    let best = -1
    for (const other of known) {
      const close = similarity(all.get(other) ?? new Map(), all.get(match.id))
      if (close > best) [like, best] = [other, close]
    }
    return { ...match, like }
  })
}
