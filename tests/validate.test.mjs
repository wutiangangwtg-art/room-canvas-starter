import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { validateProject } from '../src/validate.js'
import { apertures, connectedAreas } from '../src/openings.js'

const source = await readFile(new URL('../example/project.json', import.meta.url), 'utf8')
const project = () => JSON.parse(source)

function rejects(field, change) {
  const data = project()
  change(data)
  assert.throws(() => validateProject(data), error => {
    assert.ok(error instanceof Error)
    assert.ok(error.message.includes(field), '错误应指出 ' + field)
    assert.match(error.message, /[\u4e00-\u9fff]/u)
    assert.doesNotMatch(error.message, /Confidential/)
    return true
  })
}

test('三居示例分区约 78.59 平方米，复用原有家具、三类材质和四种路径', () => {
  const data = project()
  assert.equal(validateProject(data), data)
  assert.deepEqual(data, project())
  assert.deepEqual(data.rooms.slice(0, 4).map(room => room.kind), ['lounge', 'sleep', 'dining', 'work'])
  assert.equal(data.rooms.length, 11)
  assert.equal(data.rooms.filter(r => r.kind === 'bath').length, 2)
  assert.equal(data.rooms.filter(r => r.kind === 'sleep').length, 2)
  assert.ok(data.rooms.every(room => room.height === 2.8))
  const area = data.rooms.reduce((sum, room) => sum + room.width * room.depth, 0)
  assert.ok(Math.abs(area - 78.59) < 1e-8)
  assert.equal(data.materials.length, 12)
  assert.deepEqual(new Set(data.materials.map(m => m.surface)), new Set(['floor', 'wall', 'wood']))
  assert.deepEqual(data.routes.map(route => route.kind), ['water', 'power', 'light', 'network'])
})

test('从入户门能到达每个房间，开口对齐，通厅可见阳台和餐厅', () => {
  const { rooms } = project()
  const gaps = apertures(rooms)
  const doors = gaps.filter(g => g.kind !== 'window')
  const external = doors.filter(g => !g.to)
  assert.equal(external.length, 1)
  assert.equal(external[0].from, 'entry')
  assert.equal(external[0].kind, 'door')
  const reached = new Set(['entry'])
  for (const id of reached) {
    for (const { from, to } of doors) {
      if (id === from && to) reached.add(to)
      if (id === to) reached.add(from)
    }
  }
  assert.deepEqual(reached, new Set(rooms.map(r => r.id)))
  assert.ok(gaps.filter(g => g.kind === 'window').every(g => !g.to))
  const open = connectedAreas(rooms)
  assert.deepEqual(open.get('lounge'), new Set(['lounge', 'dining', 'hall', 'entry', 'balcony']))
  assert.deepEqual(open.get('sleep'), new Set(['sleep']))
})

test('旧数据可以省略开口，开口必须位于墙内且互不重叠', () => {
  const data = project()
  for (const r of data.rooms) delete r.openings
  assert.doesNotThrow(() => validateProject(data))
  assert.deepEqual(apertures(data.rooms), [])
  for (const openings of [null, [null], Array(33).fill({})]) {
    rejects('rooms[0].openings', p => { p.rooms[0].openings = openings })
  }
  for (const patch of [{ side: 'x' }, { kind: 'x' }, { start: -1 }, { width: 0 }, { start: .1 }, { extra: true }]) {
    rejects('rooms[0].openings[0]', p => Object.assign(p.rooms[0].openings[0], patch))
  }
  rejects('rooms[0].openings[3]', p => p.rooms[0].openings.push({ ...p.rooms[0].openings[0] }))
})

test('允许空房间、负坐标、无路径和不带纹理的三种基础材质', () => {
  const data = project()
  data.rooms = [{ ...data.rooms[0], kind: 'empty', x: -3, z: -4 }]
  data.routes = []
  data.materials = data.materials.filter(m => Object.values(data.rooms[0].finishes).includes(m.id))
  for (const material of data.materials) delete material.pattern
  assert.doesNotThrow(() => validateProject(data))
})

test('仅接收指定版本和白名单字段，错误信息不包含输入值或自定义键名', () => {
  for (const input of [null, [], 1, 'Confidential']) assert.throws(() => validateProject(input), /项目/)
  rejects('version', p => { p.version = '1' })
  rejects('项目', p => { p.Confidential = 'Confidential' })
  rejects('rooms[0]', p => { p.rooms[0].Confidential = 1 })
  rejects('rooms[0].finishes', p => { p.rooms[0].finishes.Confidential = 1 })
  rejects('materials[0]', p => { p.materials[0].Confidential = true })
  rejects('routes[0]', p => { p.routes[0].Confidential = 'Confidential' })
  rejects('rooms[0]', p => { p.rooms[0] = Object.create(p.rooms[0]) })
  rejects('rooms[0].name', p => {
    Object.defineProperty(p.rooms[0], 'name', { get() { throw new Error('Confidential') } })
  })
  rejects('rooms[0].finishes.wall', p => { delete p.rooms[0].finishes.wall })
  rejects('routes', p => { delete p.routes })
})

test('限制面板文案和各列表的长度', () => {
  rejects('title', p => { p.title = ' '.repeat(5) })
  rejects('title', p => { p.title = 'a'.repeat(101) })
  rejects('rooms[0].name', p => { p.rooms[0].name = 'a'.repeat(81) })
  rejects('materials[0].name', p => { p.materials[0].name = 'Confidential\n' })
  rejects('routes[0].detail', p => { p.routes[0].detail = 'a'.repeat(301) })
  for (const [field, length] of [['rooms', 0], ['rooms', 129], ['materials', 2], ['materials', 257], ['routes', 513]]) {
    rejects(field, p => { p[field].length = length })
  }
  for (const length of [0, 1, 257]) rejects('routes[0].points', p => { p.routes[0].points.length = length })
})

test('ID 使用安全字符，各类列表内无重复', () => {
  for (const id of ['[a]', '0abc', '_a', '有空格 ', 'A'.repeat(49), '__proto__', 'prototype', 'constructor', 'hasOwnProperty', 'toString']) {
    rejects('materials[0].id', p => { p.materials[0].id = id })
  }
  for (const field of ['rooms', 'materials', 'routes']) {
    rejects(field + '[1].id', p => { p[field][1].id = p[field][0].id })
  }
  const data = project()
  data.routes[0].id = 'Line_01-a'
  assert.doesNotThrow(() => validateProject(data))
})

test('房间与路径只引用已知对象，饰面按材质用途匹配', () => {
  rejects('rooms[0].kind', p => { p.rooms[0].kind = 'Confidential' })
  rejects('routes[0].kind', p => { p.routes[0].kind = 'Confidential' })
  rejects('routes[0].room', p => { p.routes[0].room = 'Confidential' })
  rejects('rooms[0].finishes.wall', p => { p.rooms[0].finishes.wall = 'Confidential' })
  rejects('rooms[0].finishes.floor', p => { p.rooms[0].finishes.floor = p.rooms[0].finishes.wood })
  rejects('materials[0].color', p => { p.materials[0].color = '#fff' })
  rejects('materials[0].pattern', p => { p.materials[0].pattern = 'Confidential' })
  rejects('materials[0].surface', p => { p.materials[0].surface = 'Confidential' })
})

test('文件字段只接收安全的本地单文件名，PDF 仅用于图纸', () => {
  for (const extension of ['png', 'JPG', 'jpeg', 'WebP']) {
    const data = project()
    data.rooms[0].drawing = '1_page-2.' + extension
    data.materials[0].texture = 'Map-a_1.' + extension
    assert.doesNotThrow(() => validateProject(data))
  }
  const data = project()
  data.rooms[0].drawing = 'Plan.PDF'
  assert.doesNotThrow(() => validateProject(data))
  rejects('materials[0].texture', p => { p.materials[0].texture = 'Plan.pdf' })
  for (const name of ['', 'A'.repeat(97) + '.png', '../a.png', 'a/b.png', 'a\\b.png', 'a%2fb.png', '.png',
    'a:b.png', 'a.png?x=1', 'a.png#x', 'a.gif', 'a.svg', 'a.js.png', 'NUL.png', 'Lpt2.jpg', 'a b.png', '图.jpg']) {
    rejects('rooms[0].drawing', p => { p.rooms[0].drawing = name })
    rejects('materials[0].texture', p => { p.materials[0].texture = name })
  }
})

test('接缝容忍小数运算误差，拒绝无效尺寸和交叠', () => {
  const data = project()
  data.rooms[2].x = 6.2 - Number.EPSILON * 4
  assert.doesNotThrow(() => validateProject(data))
  rejects('rooms[1]', p => { p.rooms[1].z = 5.59 })
  rejects('rooms[2]', p => { p.rooms[2].x = 6.19 })
  for (const [key, value] of [['x', NaN], ['z', Infinity], ['width', 0], ['depth', -1], ['height', 21], ['height', '2.8']]) {
    rejects('rooms[0].' + key, p => { p.rooms[0][key] = value })
  }
})

test('路径使用世界坐标 [x,y,z]，允许跨房间和贴边，拒绝越界与相邻重复点', () => {
  const data = project()
  data.routes[0].points = [[0, 0, 9], [6.2, 2.8, 9], [8.9, 2.8, 7.2], [11.2, 2.8, 4.9]]
  assert.doesNotThrow(() => validateProject(data))
  for (const point of [[1, 2], [1, 1, 2, 3], [NaN, 1, 1], [1, -0.01, 1], [1, 2.81, 1], [1, 2, Infinity], [9, 1, 3]]) {
    rejects('routes[0].points[0]', p => { p.routes[0].points[0] = point })
  }
  rejects('routes[0].points[1]', p => { p.routes[0].points[1] = p.routes[0].points[0] })
  rejects('routes[0].points', p => { p.routes[0].points = [[2, 1, 6], [3, 1, 6]] })
})
