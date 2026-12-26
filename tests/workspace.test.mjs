import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { defaults, follow, nextLayout, validSun, validatePlans, workspaceKey } from '../src/workspace.js'
import { paths, solar } from '../src/walk.js'
import { buildCatalog, imageUrl } from '../src/catalog.js'
import { validateProject } from '../src/validate.js'

const example = JSON.parse(readFileSync(new URL('../example/project.json', import.meta.url)))
const plans = () => Object.fromEntries(example.rooms.map(r => [r.id, { ...r.finishes }]))

test('同一来源和相同项目可恢复，两种来源或不同项目分开保存', async () => {
  const key = await workspaceKey('example', example)
  assert.equal(key, await workspaceKey('example', structuredClone(example)))
  assert.notEqual(key, await workspaceKey('private', example))
  assert.notEqual(key, await workspaceKey('example', { ...example, title: '另一间' }))
  assert.ok(!key.includes(example.title))
})

test('只导出使用的新增样板，部件可跨分类，禁止外部地址与矛盾的贴图引用', () => {
  const catalog = buildCatalog(example)
  const item = { name: '清砂', id: 'mine', surface: 'floor', color: '#c7b9ab', roughness: .53,
    pattern: 'plain', repeat: [1, 2], brand: '样本', code: 'A1', swatch: 'data:image/jpeg;base64,/9j/2Q==' }
  catalog.register(item)
  catalog.register({ ...item, id: 'unused' })
  assert.throws(() => catalog.register(item))
  const A = plans(), B = plans()
  A.work.desk = item.id
  validatePlans(example.rooms, catalog.materials, { A, B })
  const saved = catalog.exportProject(A)
  validateProject(saved)
  assert.deepEqual(saved.materials.at(-1), item)
  assert.equal(imageUrl(saved.materials.at(-1)), item.swatch)
  assert.equal(catalog.exportProject(B).materials.length, example.materials.length)
  assert.equal(follow(A.work, 'drawer'), item.id)
  assert.equal(follow({ ...A.work, drawer: 'oak' }, 'drawer'), 'oak')
  assert.equal(follow(B.work, 'back'), B.work.wall)
  for (const bad of [{ swatch: 'https://example.org/image.jpg' }, { texture: 'two.jpg' },
    { repeat: [0, 1] }, { repeat: [.8] }, { roughness: 2 }]) {
    const copy = structuredClone(saved)
    Object.assign(copy.materials.at(-1), bad)
    assert.throws(() => validateProject(copy))
  }
  A.work.desk = 'missing'
  assert.throws(() => validatePlans(example.rooms, catalog.materials, { A, B }))
  assert.throws(() => validateProject(catalog.exportProject(A)))
})

test('门板、滤网与移动试验按顺序切换，不改变原布局', () => {
  const initial = { pet: 1, hide: 1 }
  const rack = nextLayout(initial, 'filter')
  assert.ok(rack.rack && rack.filter && !rack.pet)
  assert.equal(nextLayout(rack, 'door').filter, 0)
  const cart = nextLayout(initial, 'move')
  assert.ok(cart.fold && cart.move && !cart.pet)
  assert.equal(nextLayout(cart, 'fold').move, 0)
  assert.equal(nextLayout(cart, 'fold').hide, 0)
  assert.deepEqual(initial, { pet: 1, hide: 1 })
})

test('太阳高度、晨昏和图纸北向独立于系统时区，拒绝无效日期', () => {
  const june = { ...defaults, date:'2026-06-21', hour:12 }
  assert.ok(validSun(june))
  assert.ok(!validSun({ ...june, date:'2026-02-29' }))
  assert.ok(!validSun({ ...june, north:361 }))
  assert.ok(solar(june).altitude - solar({ ...june, date:'2026-12-21' }).altitude > 46)
  assert.equal(solar({ ...june, hour:0 }).day, 0)
  const east = solar({ ...june, hour:9 }).vector
  const rotated = solar({ ...june, hour:9, north:90 }).vector
  assert.ok(east[0] > 0 && Math.abs(east[0] - rotated[2]) < .0001)
  assert.ok(solar({ ...june, hour:15 }).vector[0] < 0)
})

test('大步移动不能穿墙、穿窗或越过未对齐的门洞，遇到障碍停止', () => {
  const area = (kind = 'door', start = 1) => paths([0,1].map(i => ({
    id: 'r'+i, x:i*3, z:0, width:3, depth:3,
    openings: [{ side:i ? 'left' : 'right', start:i ? start : 1, width:1, kind }]
  })))
  const start = { id:'r0', x:1.5, z:1.5 }
  assert.equal(area().move(start, 3, 0).id, 'r1')
  assert.equal(area('passage').move(start, 3, 0).id, 'r1')
  assert.equal(area().move({ ...start, z:.3 }, 3, 0).id, 'r0')
  assert.equal(area('door', 1.1).move(start, 3, 0).id, 'r0')
  assert.equal(area('window').move(start, 3, 0).id, 'r0')
  assert.ok(area().move(start, 3, 0, (_, x) => x > 2).x <= 2)
})
