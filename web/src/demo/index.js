// The browser demo, as the app loads it: see docs/browser-demo.md.
import { createBackend } from './backend.js'
import { DEMO } from './config.js'
import { search } from './semantic/client.js'
import seed from './seed.json'

export { DEMO }

const backend = createBackend({ indexedDB: globalThis.indexedDB, seed, search })
// other tabs reload when the account or all data changes under them
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('library-demo')
if (channel) channel.onmessage = () => window.location.reload()

export async function send(path, options = {}) {
  const answer = await backend.send(path, options)
  if (path === '/api/session' && options.method && options.method !== 'GET' && answer.status < 400) channel?.postMessage('session')
  return answer
}

export async function reset() {
  await backend.reset()
  channel?.postMessage('reset')
}

export const takeNotice = () => backend.takeNotice()
