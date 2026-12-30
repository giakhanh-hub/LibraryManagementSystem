import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
// Explicitly targets the disposable development instance. Set SEMANTIC_DEMO_URL to run.
const base = process.env.SEMANTIC_DEMO_URL
test('semantic catalogue browser search and empty result', { skip: !process.env.SEMANTIC_WEB_URL }, async () => {
  const require = createRequire(new URL('../web/package.json', import.meta.url))
  const browser = await require('playwright').chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(process.env.SEMANTIC_WEB_URL + '/#/tra-cuu')
    await page.getByLabel('Phương pháp tìm kiếm').selectOption('semantic')
    await page.getByLabel('Từ khóa', { exact: true }).fill('Tôi muốn học Python nhưng chưa biết lập trình')
    await page.getByRole('button', {name:'Tìm kiếm',exact:true}).click()
    await page.getByText('Lập trình Python qua dự án nhỏ',{exact:true}).first().waitFor()
    await page.getByLabel('Từ khóa',{exact:true}).fill('mua vé máy bay đi Đà Lạt')
    await page.getByRole('button',{name:'Tìm kiếm',exact:true}).click()
    await page.getByText('Không tìm thấy sách phù hợp.',{exact:false}).waitFor()
  } finally { await browser.close() }
})
test('semantic catalogue validates, ranks real ids and preserves live availability', { skip: !base }, async () => {
  const query = new URLSearchParams({ mode: 'semantic', q: 'Lập trình Python qua dự án nhỏ' })
  const response = await fetch(base + '/api/catalogue?' + query)
  assert.equal(response.status, 200)
  const { data: result } = await response.json()
  assert.equal(result.search_mode, 'semantic')
  assert.equal(result.items[0].name, 'Lập trình Python qua dự án nhỏ')
  for (const item of result.items) {
    const { data: detail } = await (await fetch(base + '/api/catalogue/' + item.id)).json()
    assert.equal(item.available, detail.available)
  }
  const bad = await fetch(base + '/api/catalogue?' + new URLSearchParams({mode:'semantic',q:'a'.repeat(301)}))
  assert.equal(bad.status,422)
})
