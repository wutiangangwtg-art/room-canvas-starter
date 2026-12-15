import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createViewer, loadProject } from '../server.mjs'
import { buildCatalog, imageUrl, matches, patterns, scans } from '../src/catalog.js'
import { library } from '../src/library.js'
import { validateProject } from '../src/validate.js'

const { project } = await loadProject({ example: true })
const current = p => Object.fromEntries(p.rooms.map(r => [r.id, { ...r.finishes }]))

test('公开色样 ID 唯一，来源为公开链接或无品牌参考，材质协议可校验', () => {
  assert.equal(new Set(library.map(x => x.id)).size, library.length)
  assert.ok(library.length >= 71)
  assert.equal(scans.size, 10)
  for (const item of library) {
    assert.ok(patterns.includes(item.pattern))
    assert.ok(item.method && item.basis)
    if (item.source) {
      const url = new URL(item.source)
      assert.equal(url.protocol, 'https:')
      assert.equal(url.username + url.password, '')
    }
    if (item.group === '墙漆') assert.ok(item.source && item.brand && item.code)
  }
  const { materials } = buildCatalog(project)
  validateProject({ ...project, materials })
})

test('按中英文、色号、空格或连字符搜索', () => {
  const cases = [['佐敦 1001', 'paint-jotun-1001'], ['SW7008', 'paint-sw-7008'],
    ['爱格 w990st9', 'board-ice'], ['white dove', 'paint-bm-oc-17'],
    ['宣伟 9166', 'paint-sw-9166'], ['HC114', 'paint-bm-hc-114'], ['可丽夫 LR22', 'board-light']]
  for (const [q, id] of cases) assert.ok(library.find(x => x.id === id && matches(x, q)), q)
})

test('每一款可单独换入、导出、重新加载，不写入完整色库或远程地址', () => {
  const catalog = buildCatalog(project)
  assert.deepEqual(catalog.exportProject(current(project)), project)
  for (const item of catalog.entries.filter(m => m.group !== '项目材质')) {
    const plan = current(project)
    plan[project.rooms[0].id][item.surface] = item.id
    const output = validateProject(catalog.exportProject(plan))
    assert.equal(output.materials.length, project.materials.length + 1)
    assert.equal(JSON.stringify(output).includes('https:'), false)
    const again = buildCatalog(output)
    assert.equal(again.entries.length, catalog.entries.length)
    assert.deepEqual(again.exportProject(current(output)), output)
  }
})

test('项目的自定义 ID 与公共色样冲突时不覆盖，保留原始贴图', () => {
  const copy = structuredClone(project)
  const taken = 'lib-paint-jotun-1001-wall'
  copy.materials.push({ id: taken, surface: 'wall', name: '手绘', color: '#b2bdbe', texture: 'custom.png' })
  const cat = buildCatalog(copy)
  assert.equal(imageUrl(cat.materials.find(m => m.id === taken)), '/assets/custom.png')
  const preset = cat.entries.find(m => m.code === '1001')
  assert.notEqual(preset.id, taken)
  const changes = current(copy)
  changes[copy.rooms[0].id].wall = preset.id
  const exported = validateProject(cat.exportProject(changes))
  assert.ok(exported.materials.find(m => m.id === taken && m.texture === 'custom.png'))
  assert.equal(buildCatalog(exported).entries.length, cat.entries.length)
})

test('扫描图只按内置清单提供，未声明的文件和目录不可见', async t => {
  const server = await createViewer({ example: true })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const host = 'http://127.0.0.1:' + server.address().port
  for (const [pattern, url] of scans) {
    const result = await fetch(host + imageUrl({ pattern }))
    assert.equal(result.headers.get('content-type'), 'image/jpeg')
    const bytes = Buffer.from(await result.arrayBuffer())
    assert.equal(bytes.readUInt16BE(), 0xffd8)
    assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9)
    assert.deepEqual(bytes, await readFile(new URL('..' + url, import.meta.url)))
  }
  for (const url of ['/textures/', '/textures/not-listed.jpg', '/private/project.json']) {
    assert.equal((await fetch(host + url)).status, 404)
  }
})
