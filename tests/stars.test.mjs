import test from 'node:test'
import assert from 'node:assert/strict'
import { aggregate, currentStats, renderChart, validChart, snapshot, publicEvents } from '../scripts/stars.mjs'

const now = '2026-01-02T04:00:00Z'
const data = { created_at: '2025-12-30T18:00:00Z', stargazers_count: 2, forks_count: 1 }

test('按 UTC+8 划分日期，跨年、缺日和未满两周的仓库', () => {
  const result = aggregate(data, ['2025-12-31T15:59:59Z', '2026-01-01T16:00:00Z'], now)
  assert.deepEqual(result.values, [1,0,1])
  assert.equal(result.day, '2026-01-02')
  assert.equal(result.stars, 2)
  assert.ok(validChart(renderChart(result)))
})

test('近 14 天可为空，历史仍计入总数', () => {
  const result = aggregate({ ...data, created_at: '2024-01-01' }, ['2024-02-01','2024-05-03'], now)
  assert.deepEqual(result.values, Array(14).fill(0))
  assert.doesNotMatch(renderChart(result), /NaN|Infinity/)
  assert.equal(result.stars, 2)
})

test('分页读取，图表中不含用户信息，拒绝非预期 SVG 内容', async () => {
  const read = async path => {
    if (!path) return { ...data, stargazers_count: 104 }
    return Array(path.endsWith('page=1') ? 100 : 4).fill({ starred_at: now, user: { login: 'not-published' } })
  }
  const result = await currentStats(read, now)
  assert.deepEqual(result.values, [0,0,104])
  const chart = renderChart(result)
  assert.ok(validChart(chart))
  assert.doesNotMatch(chart, /not-published|<image|<script|href=/)
  assert.ok(!validChart(chart.replace('104 Stars','103 Stars')))
  assert.ok(!validChart(chart.replace('</svg>', '<image/></svg>')))
  assert.throws(() => renderChart({ ...result, values:['x'] }))
  assert.throws(() => renderChart({ ...result, day:'2026-02-30' }))
  assert.throws(() => renderChart({ ...result, values:[-1] }))
})

test('无 Star 不请求明细，缺页或时间缺失不生成误导性统计', async () => {
  const result = await currentStats(async path => {
    assert.equal(path, '')
    return { ...data, stargazers_count: 0 }
  }, now)
  assert.ok(validChart(renderChart(result)))
  await assert.rejects(currentStats(async path => path ? [] : data, now))
  await assert.rejects(currentStats(async path => path ? [{},{}] : data, now))
})

test('列表受限时只汇总公开的点星事件，去重并保留独立的仓库总数', async () => {
  const star = { type: 'WatchEvent', id: '1', public: true, created_at: now, payload: { action: 'started' } }
  const read = async path => {
    if (!path) return data
    if (path.startsWith('/stargazers')) throw Object.assign(Error('Unavailable'), { status: 403 })
    return [star, star, { ...star, id: '2', public: false }, { ...star, id: '3', type: 'ForkEvent' }]
  }
  const result = await snapshot(read, now, () => assert.fail())
  assert.equal(result.stars, 2)
  assert.deepEqual(result.values, [0,0,1])
  assert.equal(result.mode, 'events')
  assert.ok(validChart(renderChart(result)))
})

test('公开记录在某日截断时只展示其后的日期', async () => {
  const rows = Array(100).fill({type: 'ForkEvent', created_at: '2026-01-01T08:00:00Z'})
  const result = await publicEvents(async path => path ? rows : data, now)
  assert.deepEqual(result.values, [0])
})

test('计数不同步时重试完整列表', async () => {
  let calls = 0
  const read = async path => {
    if (!path) return data
    if (path.startsWith('/stargazers')) return calls++ ? [{ starred_at: now }, { starred_at: now }] : []
    throw Error('unexpected request')
  }
  const result = await snapshot(read, now, async () => {})
  assert.equal(result.mode, 'stars')
  assert.deepEqual(result.values, [0,0,2])
})
