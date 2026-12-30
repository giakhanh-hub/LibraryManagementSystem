// The embedding model of the browser demo, shared by the worker and by the script that
// precomputes the catalogue vectors, so both do exactly the same thing.
//
// Same model and revision as the Python service (semantic/index.py), in its published int8 ONNX
// form (MIT licence). The files are fetched from Hugging Face and never stored in this repository.

export const MODEL = 'intfloat/multilingual-e5-small'
export const REVISION = '614241f622f53c4eeff9890bdc4f31cfecc418b3'
export const FILES = {
  model: {
    path: 'onnx/model_qint8_avx512_vnni.onnx', bytes: 118346824,
    sha256: 'dd476dd0c2514e9b9be83aeb3853fac0763e0bdf4a71645407587d77c48a2d88',
  },
  tokenizer: {
    path: 'tokenizer.json', bytes: 17082730, sha256: '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
  },
  config: {
    path: 'tokenizer_config.json', bytes: 443, sha256: 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
  },
}
export const DOWNLOAD_BYTES = Object.values(FILES).reduce((sum, file) => sum + file.bytes, 0)
export const fileUrl = file => `https://huggingface.co/${MODEL}/resolve/${REVISION}/${file.path}`

/** Vectors made by another model, revision or text layout are not comparable. */
export const VERSION = `${MODEL}@${REVISION}:qint8:passage-v1`

const LIMIT = 512

/** Smallest cosine similarity counted as a match. The Python service uses the same value. */
export const THRESHOLD = 0.875

// E5 expects these prefixes; the passage fields and their order follow semantic/index.py
export const passageText = book => 'passage: ' + [book.title, book.author, book.category, book.keywords, book.summary].join('\n')
export const queryText = query => `query: ${query}`

export async function hashText(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

export const sha256 = async bytes =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('')

/** Mean of the token vectors, scaled to length 1, as sentence-transformers does for E5. */
export function pool(hidden, tokens, width) {
  const vector = new Float32Array(width)
  for (let t = 0; t < tokens; t++) for (let i = 0; i < width; i++) vector[i] += hidden[t * width + i]
  let squares = 0
  for (let i = 0; i < width; i++) {
    vector[i] /= tokens
    squares += vector[i] * vector[i]
  }
  const length = Math.sqrt(squares) || 1
  for (let i = 0; i < width; i++) vector[i] /= length
  return vector
}

export const cosine = (a, b) => {
  let dot = 0
  let x = 0
  let y = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    x += a[i] * a[i]
    y += b[i] * b[i]
  }
  return dot / Math.max(Math.sqrt(x) * Math.sqrt(y), 1e-12)
}

/** ids of the entries at least `threshold` close to the query, closest first, ties by id. */
export function closest(query, entries, threshold) {
  return entries.map(([id, vector]) => ({ id, score: cosine(query, vector) }))
    .filter(match => match.score >= threshold)
    .sort((a, b) => b.score - a.score || a.id - b.id)
    .map(match => match.id)
}

/**
 * `ort` is onnxruntime-web and `Tokenizer` comes from @huggingface/tokenizers; both are passed in
 * so the browser and Node can load them their own way.
 */
export async function createEncoder(ort, Tokenizer, files) {
  const text = bytes => JSON.parse(new TextDecoder().decode(bytes))
  const tokenizer = new Tokenizer(text(files.tokenizer), text(files.config))
  const session = await ort.InferenceSession.create(files.model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })

  return async function embed(input) {
    let ids = tokenizer.encode(input).ids
    // keep the closing token when cutting a long description
    if (ids.length > LIMIT) ids = [...ids.slice(0, LIMIT - 1), ids.at(-1)]
    const shape = [1, ids.length]
    const tensor = values => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), shape)
    const feeds = { input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)) }
    if (session.inputNames.includes('token_type_ids')) feeds.token_type_ids = tensor(ids.map(() => 0))
    const output = (await session.run(feeds))[session.outputNames[0]]
    return pool(output.data, ids.length, output.dims.at(-1))
  }
}
