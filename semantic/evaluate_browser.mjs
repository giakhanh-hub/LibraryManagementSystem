// The browser demo against the recorded Python results, on the same catalogue and queries.
// Runs the demo's own code with onnxruntime-web (WebAssembly, one thread) in Node:
//   node semantic/evaluate_browser.mjs <model folder> [queries.json] [recorded results.json] [threshold]
// Metrics are computed as in evaluate.py. The threshold may only be chosen on queries.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = join(import.meta.dirname, '..')
const web = join(root, 'web')
const from = async name => {
  const module = await import(pathToFileURL(createRequire(join(web, 'package.json')).resolve(name)))
  return { ...module.default, ...module }
}
const demo = file => import(pathToFileURL(join(web, 'src/demo', file)))
const json = file => JSON.parse(readFileSync(file, 'utf8'))

const [folder, queries = 'semantic/queries.json', recorded = 'docs/semantic-search-results.json', chosen] = process.argv.slice(2)
if (!folder) throw new Error('Give the folder that holds the model files.')

const { closest, createEncoder, hashText, passageText, queryText, THRESHOLD } = await demo('semantic/model.js')
const { createBackend } = await demo('backend.js')
const { circulating } = await demo('routes/books.js')
const { IDBFactory } = await from('fake-indexeddb')
const ort = await from('onnxruntime-web')
const { Tokenizer } = await from('@huggingface/tokenizers')
const threshold = chosen ? Number(chosen) : THRESHOLD

let started = performance.now()
const embed = await createEncoder(ort, Tokenizer, {
  model: readFileSync(join(folder, 'model.onnx')),
  tokenizer: readFileSync(join(folder, 'tokenizer.json')),
  config: readFileSync(join(folder, 'tokenizer_config.json')),
})
const load = performance.now() - started

const stored = json(join(web, 'src/demo/semantic/vectors.json')).vectors
const vectorOf = async book => {
  const bytes = Buffer.from(stored[await hashText(passageText(book))], 'base64')
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
}
const embedTimes = []
const semanticIds = async (query, books) => {
  const start = performance.now()
  const vector = await embed(queryText(query))
  embedTimes.push(performance.now() - start)
  const entries = []
  for (const book of books) entries.push([book.id, await vectorOf(book)])
  return closest(vector, entries, threshold)
}

const backend = createBackend({ indexedDB: new IDBFactory(), seed: json(join(web, 'src/demo/seed.json')), search: semanticIds })
await backend.send('/api/session')
const books = await backend.store.run(circulating)

function metrics(ids, labels) {
  const grades = new Map(Object.entries(labels).map(([id, grade]) => [Number(id), grade]))
  const top = ids.slice(0, 5)
  const hits = top.filter(id => grades.get(id) > 0).length
  const relevant = [...grades.values()].filter(g => g > 0).length
  const gain = (g, i) => (2 ** g - 1) / Math.log2(i + 2)
  const dcg = top.reduce((sum, id, i) => sum + gain(grades.get(id) ?? 0, i), 0)
  const ideal = [...grades.values()].sort((a, b) => b - a).slice(0, 5).reduce((sum, g, i) => sum + gain(g, i), 0)
  const first = ids.findIndex(id => grades.get(id) > 0)
  return [hits / 5, relevant ? hits / relevant : 0, first < 0 ? 0 : 1 / (first + 1), ideal ? dcg / ideal : 0]
}

const python = new Map(json(join(root, recorded)).cases.map(c => [c.query, c]))
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (sorted.length - 1) * p / 100
  return sorted[Math.floor(at)] + (sorted[Math.ceil(at)] - sorted[Math.floor(at)]) * (at - Math.floor(at))
}

const cases = []
for (const item of json(join(root, queries))) {
  const row = { query: item.query, kind: item.kind, labels: item.labels }
  const page = async mode => {
    const params = new URLSearchParams({ q: item.query, limit: '20', ...(mode === 'hybrid' ? { mode: 'semantic' } : {}) })
    const start = performance.now()
    const { payload } = await backend.send(`/api/catalogue?${params}`)
    return { ids: payload.data.items.map(b => b.id), ms: performance.now() - start }
  }
  row.keyword = await page('keyword')
  row.hybrid = await page('hybrid')
  const start = performance.now()
  row.semantic = { ids: await semanticIds(item.query, books), ms: performance.now() - start }
  const reference = python.get(item.query)
  if (reference) row.python = { semantic: reference.semantic.ids, hybrid: reference.hybrid.ids }
  cases.push(row)
}

const summary = {}
for (const mode of ['keyword', 'semantic', 'hybrid']) {
  const positive = cases.filter(c => Object.keys(c.labels).length).map(c => metrics(c[mode].ids, c.labels))
  const negative = cases.filter(c => !Object.keys(c.labels).length)
  const mean = i => positive.reduce((sum, m) => sum + m[i], 0) / positive.length
  summary[mode] = {
    'precision@5': mean(0), 'recall@5': mean(1), mrr: mean(2), 'ndcg@5': mean(3),
    p50_ms: percentile(cases.map(c => c[mode].ms), 50), p95_ms: percentile(cases.map(c => c[mode].ms), 95),
    negative_correct: negative.filter(c => !c[mode].ids.length).length, negative_total: negative.length,
  }
}
const same = (a, b) => a.length === b.length && a.every((id, i) => id === b[i])
const compared = cases.filter(c => c.python)
const agreement = Object.fromEntries(['semantic', 'hybrid'].map(mode => [mode, {
  same_order: compared.filter(c => same(c[mode].ids, c.python[mode])).length,
  same_top5: compared.filter(c => same(c[mode].ids.slice(0, 5), c.python[mode].slice(0, 5))).length,
  same_set: compared.filter(c => same([...c[mode].ids].sort(), [...c.python[mode]].sort())).length,
  of: compared.length,
}]))
const result = {
  threshold, summary, agreement,
  timing: { load_ms: load, embed_p50_ms: percentile(embedTimes, 50), embed_p95_ms: percentile(embedTimes, 95), rss_mb: process.memoryUsage().rss / 1048576 },
  cases,
}
mkdirSync(join(root, '.local'), { recursive: true })
writeFileSync(join(root, '.local/browser-evaluation.json'), JSON.stringify(result, null, 2))
console.log(JSON.stringify({ threshold, summary, agreement, timing: result.timing }, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)))
