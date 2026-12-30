// Precomputes the catalogue vectors of the browser demo with the same model and code the browser
// uses. Run after export-browser-seed.mjs, with the model files of model.js in one folder:
//   node db/demo/embed-browser-seed.mjs <folder with model.onnx, tokenizer.json, tokenizer_config.json>
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const web = join(import.meta.dirname, '../../web')
// resolved from web/, where the packages are installed
const from = async name => {
  const module = await import(pathToFileURL(createRequire(join(web, 'package.json')).resolve(name)))
  return { ...module.default, ...module }
}
const demo = file => import(pathToFileURL(join(web, 'src/demo', file)))

const folder = process.argv[2]
if (!folder) throw new Error('Give the folder that holds the model files.')

const { createEncoder, FILES, hashText, passageText, sha256, VERSION } = await demo('semantic/model.js')
const { createBackend } = await demo('backend.js')
const { circulating } = await demo('routes/books.js')
const { IDBFactory } = await from('fake-indexeddb')
const ort = await from('onnxruntime-web')
const { Tokenizer } = await from('@huggingface/tokenizers')

const files = {}
for (const [name, local] of Object.entries({ model: 'model.onnx', tokenizer: 'tokenizer.json', config: 'tokenizer_config.json' })) {
  files[name] = readFileSync(join(folder, local))
  if (await sha256(files[name]) !== FILES[name].sha256) throw new Error(`${local} is not the pinned file`)
}

// the catalogue exactly as the demo builds it on a first visit
const seed = JSON.parse(readFileSync(join(web, 'src/demo/seed.json'), 'utf8'))
const backend = createBackend({ indexedDB: new IDBFactory(), seed })
await backend.send('/api/session')
const books = await backend.store.run(circulating)

const embed = await createEncoder(ort, Tokenizer, files)
const vectors = {}
for (const book of books) {
  const text = passageText(book)
  const vector = await embed(text)
  vectors[await hashText(text)] = Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength).toString('base64')
}
const output = join(web, 'src/demo/semantic/vectors.json')
writeFileSync(output, JSON.stringify({ version: VERSION, vectors }) + '\n')
console.log(`${output}: ${Object.keys(vectors).length} vectors`)
