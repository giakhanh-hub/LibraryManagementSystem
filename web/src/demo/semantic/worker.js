// Runs the model off the main thread: downloads it once, keeps it in Cache Storage and
// turns texts into vectors on the CPU with WebAssembly.
import { Tokenizer } from '@huggingface/tokenizers'
import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { createEncoder, DOWNLOAD_BYTES, FILES, fileUrl, sha256 } from './model.js'

ort.env.wasm.wasmPaths = { wasm }
// several threads would need cross-origin isolation, which the site does not turn on
ort.env.wasm.numThreads = 1

const CACHE = 'library-demo-model'
let received = 0
let encoder

async function fetchFile(file, cache) {
  const url = fileUrl(file)
  const report = count => {
    received += count
    self.postMessage({ type: 'download', received, total: DOWNLOAD_BYTES })
  }
  const kept = await cache?.match(url)
  if (kept) {
    const bytes = new Uint8Array(await kept.arrayBuffer())
    if (await sha256(bytes) === file.sha256) {
      report(bytes.length)
      return bytes
    }
    await cache.delete(url)
  }
  const response = await fetch(url)
  if (!response.ok) throw new Error(`the model server answered ${response.status}`)
  const bytes = new Uint8Array(file.bytes)
  const reader = response.body.getReader()
  let at = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (at + value.length > bytes.length) throw new Error('a model file is larger than expected')
    bytes.set(value, at)
    at += value.length
    report(value.length)
  }
  // only the exact pinned files are used
  if (at !== file.bytes || await sha256(bytes) !== file.sha256) throw new Error('a model file did not arrive intact')
  // without room in the cache the model is downloaded again next time
  await cache?.put(url, new Response(bytes)).catch(() => {})
  return bytes
}

async function load() {
  received = 0
  const cache = await globalThis.caches?.open(CACHE).catch(() => null)
  const files = {}
  for (const [name, file] of Object.entries(FILES)) files[name] = await fetchFile(file, cache)
  self.postMessage({ type: 'prepare' })
  return createEncoder(ort, Tokenizer, files)
}

// one request at a time: the runtime cannot run two inferences at once
let queue = Promise.resolve()
self.onmessage = ({ data: { id, texts } }) => {
  queue = queue.then(async () => {
    try {
      encoder ??= load()
      const embed = await encoder
      const vectors = []
      for (const text of texts) {
        vectors.push(await embed(text))
        self.postMessage({ type: 'embedded', done: vectors.length, total: texts.length })
      }
      self.postMessage({ type: 'answer', id, vectors })
    } catch (error) {
      encoder = undefined
      self.postMessage({ type: 'answer', id, error: String(error?.message ?? error) })
    }
  })
}
