import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const enabled = process.env.SEMANTIC_DOCKER_TESTS === '1'
// the PHP container, and the name under which it reaches this computer (on Linux: the network gateway)
const container = process.env.SEMANTIC_API_CONTAINER || 'library-api-1'
const host = process.env.SEMANTIC_FAKE_HOST || 'host.docker.internal'
for (const mode of ['unavailable', 'timeout', 'malformed', 'unknown-id']) {
  test('PHP falls back on AI ' + mode, { skip: !enabled }, async () => {
    const server = createServer((request, response) => {
      request.resume()
      const send = () => {
        response.writeHead(mode === 'unavailable' ? 503 : 200, {'Content-Type':'application/json'})
        response.end(mode === 'malformed' ? '{bad' : JSON.stringify({items:[{id:999999999}]}))
      }
      if (mode === 'timeout') setTimeout(send, 4500).unref()
      else send()
    })
    await new Promise(resolve => server.listen(0, '0.0.0.0', resolve))
    try {
      const url = `http://${host}:${server.address().port}`
      const code = 'require "/srv/app/api/src/bootstrap.php"; $_GET=["mode"=>"semantic","q"=>"Python"]; $r=Library\\Controllers\\BookController::catalogue(new Library\\Request()); echo json_encode([$r[1]["search_mode"],$r[1]["total"],isset($r[1]["search_notice"])]);'
      const start = performance.now()
      const {stdout} = await run('docker',['exec','-e','SEMANTIC_URL='+url,container,'php','-r',code],{timeout:15000})
      assert.deepEqual(JSON.parse(stdout),['keyword',1,true])
      if (mode === 'timeout') assert.ok(performance.now()-start < 6500)
    } finally {
      server.closeAllConnections()
      await new Promise(resolve => server.close(resolve))
    }
  })
}
