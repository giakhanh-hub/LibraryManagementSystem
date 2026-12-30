// Runs the browser demo's adapter in Node, with an in-memory IndexedDB.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { root } from '../support.mjs'

// the packages are installed for web/
const require = createRequire(join(root, 'web/package.json'))
export const { IDBFactory } = require('fake-indexeddb')
export const demo = file => import(pathToFileURL(join(root, 'web/src/demo', file)))
export const shippedSeed = () => JSON.parse(readFileSync(join(root, 'web/src/demo/seed.json'), 'utf8'))

const { createBackend } = await demo('backend.js')
const { DEMO } = await demo('config.js')

export const demoBackend = (seed = shippedSeed(), options = {}) =>
  createBackend({ indexedDB: new IDBFactory(), seed, ...options })

/** The same calls as client() in support.mjs, answered by the adapter. */
export function demoClient(backend) {
  const call = async (method, path, body) => {
    const { status, payload } = await backend.send(path, { method, body })
    // what JSON would carry to the page
    const sent = JSON.parse(JSON.stringify(payload))
    return { status, data: sent.data, errors: sent.errors ?? {}, message: sent.message }
  }
  return {
    get: path => call('GET', path),
    post: (path, body) => call('POST', path, body),
    delete: path => call('DELETE', path),
    login: (login, password = DEMO.password) => call('POST', '/api/session', { login, password }),
  }
}
