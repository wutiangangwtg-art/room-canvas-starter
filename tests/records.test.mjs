import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { emptyBook, lampDifference, parsePoints, readBook, relatedRecords, tileLayout, validateRecord } from '../src/records.js'

const project = JSON.parse(await readFile(new URL('../example/project.json', import.meta.url)))
function item(change) {
  return { id: 'fixture', name: '设备', layer: 'light', room: 'lounge', ref: '图 A', files: [],
    checked: false, points: [[3, 2, 6]], ...change }
}
const surface = { width: 600, height: 300, joint: 2, face: 'floor', align: 'start', stagger: 0 }
const select = (config = {}, room = { width: 1.202, depth: .602, height: 2.8 }) =>
  tileLayout(room, { ...surface, ...config })

test('未测点可保留空坐标，单点不补走线，原项目数据不变', () => {
  const base = item()
  const row = validateRecord(base, project)
  assert.deepEqual(row.points, [[3, 2, 6]])
  row.points[0][1] = 1
  assert.equal(base.points[0][1], 2)
  for (const layer of ['light', 'drain', 'control', 'network', 'ceiling', 'note']) {
    assert.deepEqual(validateRecord(item({ points: [], layer }), project).points, [])
  }
  for (const route of project.routes) {
    assert.deepEqual(validateRecord({ ...route, layer: route.kind, files: [] }, project).points, route.points)
  }
})

test('坐标允许中文逗号或空格，拒绝空列、非法高度、连续重复、越界和房间错配', () => {
  assert.deepEqual(parsePoints(' 2 ， 2.61，6.7\n\n 3 1 6.77'), [[2, 2.61, 6.7], [3, 1, 6.77]])
  assert.deepEqual(parsePoints(''), [])
  for (const bad of ['2,,4', '3,, 6, 8', '1 2', '1,2,3,', '1 Infinity 3', '. 1 2']) {
    assert.throws(() => parsePoints(bad))
  }
  for (const points of [[[3,-1,6]], [[3,3,6]], [[3,1,6],[3,1,6]], [[0,1,0]], [[8,1,8]], [[3,NaN,6]], [[3,null,7]]]) {
    assert.throws(() => validateRecord(item({ points }), project))
  }
  const linked = [[3,2,6], [6.8,2,7], [8,1,8]]
  assert.deepEqual(validateRecord(item({ points: linked }), project).points, linked)
})

test('同空开、同设备和同机柜端口可关联，不把其他机柜的同号端口视作同一端口', () => {
  const row = item({ breaker:'B', rack:'R1', port:'P1', patch:'5', device:'K' })
  const rows = [row, item({ id:'A', breaker:'B' }), item({ id:'B', rack:'R1', port:'P1' }),
    item({ id:'C', rack:'R2', port:'P1' }), item({ id:'D', device:'K' }),
    item({ id:'E', rack:'R1', patch:'5' }), item({ id:'F', port:'P1' })]
  assert.deepEqual(relatedRecords(row, rows).map(r => r.id), ['A','B','D','E'])
  assert.deepEqual(relatedRecords(item(), rows), [])
})

test('按明确的灯端编号比较最后一个点，未记录或一对多时不推断', () => {
  const lamp = item({ lamp: 'A' })
  const control = item({ id:'S', layer:'control', lamp:'A', points:[[2.8,1,7], [3.03,2,6.04]] })
  assert.equal(lampDifference(lamp, [control]), '灯端相差 50 mm')
  assert.equal(lampDifference(control, [lamp]), '灯端相差 50 mm')
  assert.equal(lampDifference(item(), [control]), null)
  assert.match(lampDifference(lamp, [item({ ...control, lamp:'B' })]), /缺少/)
  assert.match(lampDifference(lamp, [item({ ...control, points:[] })]), /待补/)
  assert.match(lampDifference(lamp, [control,control]), /多条/)
  assert.equal(lampDifference(lamp, [item({ ...control, points:[[3,2,6]] })]), '')
})

test('房间、附件与日期校验，导出导入不带执行内容或未知字段', () => {
  const file = { name:'参考.pdf', data:'data:application/pdf;base64,JVBERi0xLjQK' }
  const value = item({ files:[file], date:'2024-02-29', extra:'ignored' })
  const archive = { ...emptyBook(project), records:[value], paving:[{ ...surface, room:'lounge' }] }
  const valid = readBook(archive, project)
  assert.deepEqual(valid.records[0].files, [file])
  assert.equal(valid.records[0].extra, undefined)
  assert.deepEqual(readBook(JSON.parse(JSON.stringify(valid)), project), valid)
  for (const patch of [{ name:'  ' }, { layer:'constructor' }, { room:'unknown' }, { checked:1 },
    { date:'2023-02-29' }, { files:Array(9).fill(file) }, { files:[{ ...file, data:'https://example.invalid/asset' }] },
    { files:[{ ...file, data:'data:text/html;base64,PGgxPg==' }] },
    { files:[{ ...file, data:'data:image/png;base64,PGgxPg==' }] }]) {
    assert.throws(() => readBook({ ...archive, records:[{ ...value, ...patch }] }, project))
  }
  assert.throws(() => readBook({ ...archive, records:[value, value] }, project), /重复/)
  assert.throws(() => readBook({ ...archive, plan:[] }, project), /户型/)
  assert.throws(() => readBook({ ...archive, paving:[archive.paving[0], archive.paving[0]] }, project))
})

test('平面排砖计入砖缝，整砖精确铺满，居中起铺保留两侧等宽裁片', () => {
  const { tiles, w, h } = select()
  assert.deepEqual([w,h], [1202,602])
  assert.equal(tiles.length, 4)
  assert.ok(tiles.every(t => !t.cut))
  assert.equal(tiles[1].x, 602)
  assert.equal(tiles[2].y, 302)
  const cuts = select({ align:'center' }, { width:1, depth:.3, height:2.7 }).tiles
  assert.deepEqual(cuts.map(t => t.width), [499,499])
  assert.ok(cuts.every(t => t.cut))
})

test('立面、错缝、转向后的裁切均在可见范围内，拒绝异常尺寸与过密排砖', () => {
  for (const face of ['left','right','top','bottom']) {
    for (const stagger of [0,2,3]) {
      const { w, h, tiles } = select({ face, stagger, joint:.5, align:'center', width:300, height:600 })
      assert.equal(w, ['left','right'].includes(face) ? 602 : 1202)
      assert.equal(h, 2800)
      assert.ok(tiles.every(t => t.x >= 0 && t.y >= 0 && t.width > 0 && t.height > 0 &&
        t.x + t.width <= w + 1e-7 && t.y + t.height <= h + 1e-7))
    }
  }
  for (const patch of [{ width:-1 }, { height:NaN }, { joint:1.23 }, { stagger:1 }, { align:'random' }, { face:'bad' }]) {
    assert.throws(() => select(patch))
  }
  assert.throws(() => select({ width:20, height:20 }, { width:40, depth:60 }), /过多/)
})
