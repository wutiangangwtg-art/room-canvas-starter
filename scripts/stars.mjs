import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const DAY = 86400000
const inRange = n => Number.isSafeInteger(n) && n >= 0 && n < 100000000
const dateOnly = ms => new Date(ms).toISOString().slice(0, 10)
function localDay(iso) {
  if (typeof iso !== 'string') throw Error('缺少统计日期')
  return dateOnly(Date.parse(iso) + 8 * 3600000)
}

export function aggregate({ created_at, stargazers_count: stars, forks_count: forks }, times, now) {
  const day = localDay(now)
  const end = Date.parse(day)
  const start = Math.max(Date.parse(localDay(created_at)), end - 13 * DAY)
  if (start > end || times.length !== stars) throw Error('Star 数据未同步，保留上次图表')
  const values = Array((end - start) / DAY + 1).fill(0)
  for (const t of times) {
    const i = (Date.parse(localDay(t)) - start) / DAY
    if (i >= values.length) throw Error('数据日期超出统计范围')
    if (i >= 0) values[i]++
  }
  return { day, stars, forks, values, mode: 'stars' }
}

const label = (n, x, y, size, fill = 'ink', anchor = 'start', bold = false) =>
  `<text x="${x}" y="${y}" class="${fill}" text-anchor="${anchor}" font-size="${size}" font-weight="${bold ? 600 : 400}">${n}</text>`

// Only a date and aggregate counts are embedded. No links, remote assets or user fields.
export function renderChart({ day, stars, forks, values, mode }) {
  if (!['stars', 'events'].includes(mode) || !/^\d{4}-\d\d-\d\d$/.test(day) ||
      dateOnly(Date.parse(day)) !== day || !inRange(stars) || !inRange(forks) ||
      !Array.isArray(values) || !values.length || values.length > 14 || !values.every(inRange) ||
      (mode === 'stars' && values.reduce((a,b) => a + b, 0) > stars)) throw Error('图表数据无效')
  const data = JSON.stringify({ day, stars, forks, values, mode })
  const dates = values.map((_, i) => dateOnly(Date.parse(day) - (values.length - 1 - i) * DAY))
  const total = n => n.toLocaleString('en-US')
  const peak = Math.max(1, ...values)
  const unit = 10 ** Math.floor(Math.log10(peak))
  const top = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(i => Math.ceil(i * unit)).find(v => v >= peak)
  const step = 772 / values.length
  const width = Math.min(92, Math.floor(step * .62))
  const desc = dates.map((d, i) => d + ' ' + values[i]).join('，')
  const title = mode === 'stars' ? '每日新增 Star' : '每日新增 Star（公开记录）'
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="864" height="362" viewBox="0 0 864 362" role="img" aria-labelledby="summary series">',
    `<title id="summary">${title}，截至 ${day}，${stars} Stars，${forks} Forks</title>`,
    `<desc id="series">${desc}</desc>`,
    `<metadata>${data}</metadata>`,
    `<style>
text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans CJK SC",sans-serif;font-variant-numeric:tabular-nums}
.paper{fill:#fcf8f2}.ink{fill:#332720}.muted{fill:#705d50}.rule{stroke:#e0d5c9}
.bar{fill:#9b5b36}.accent{fill:#2d6957}
@media(prefers-color-scheme:dark){
.paper{fill:#251f1c}.ink{fill:#faf5ec}.muted{fill:#d2bfb0}.rule{stroke:#52463e}
.bar{fill:#dca171}.accent{fill:#85cfb8}}
</style>`,
    '<rect class="paper" width="864" height="362" rx="15"/>',
    '<path class="bar" d="M39 22l5 10 11 1.7-8 7.8 1.9 11-9.9-5.2-9.9 5.2 1.9-11-8-7.8L34 32Z"/>',
    label(total(stars) + ' Stars', 67, 48, 29, 'ink', 'start', true),
    label(total(forks) + ' Forks', 836, 46, 23, 'muted', 'end', true),
    '<path class="rule" d="M28 70H836"/>',
    label(title, 28, 103, 20, 'ink', 'start', true),
    label(day.replaceAll('-', '.') + '   ·   UTC+8', 836, 103, 18, 'muted', 'end')
  ]
  const marks = top >= 3 && top % 3 === 0 ? 3 : top % 2 === 0 ? 2 : 1
  for (let i = 0; i <= marks; i++) {
    const y = 303 - 150 * i / marks
    svg.push(`<path class="rule" d="M64 ${y}H836"${i ? ' stroke-dasharray="4 5"' : ''}/>`,
      label(top * i / marks, 50, y + 6, top > 9999 ? 11 : 16, 'muted', 'end'))
  }
  values.forEach((value, i) => {
    const x = Math.round(64 + (i + .5) * step)
    const h = Math.round(value / top * 1500) / 10
    const y = +(303 - h).toFixed(1)
    const last = i === values.length - 1
    const color = last ? 'accent' : 'bar'
    if (value) {
      const r = Math.min(6, h/2)
      svg.push(`<path class="${color}" d="M${x-width/2} 303V${y+r}q0 -${r} ${r} -${r}h${width-2*r}q${r} 0 ${r} ${r}V303Z"/>`)
    }
    svg.push(label(value, x, +(y-11).toFixed(1), value >= 10000 ? 13 : 20, 'ink', 'middle', true))
    if (values.length <= 10 || last || (i % 2 === 0 && i < values.length - 2))
      svg.push(label(dates[i].slice(5).replace('-', '/'), x, 336, 17, last ? 'accent' : 'muted', 'middle', last))
  })
  return svg.join('\n') + '\n</svg>\n'
}

export function validChart(text) {
  try {
    const data = JSON.parse(text.match(/<metadata>([^<]+)<\/metadata>/)[1])
    return text === renderChart(data)
  } catch { return false }
}

// Paginate over active stars. Keep only timestamps in memory and publish only daily totals.
export async function currentStats(read, now) {
  const info = await read('')
  const { stargazers_count: count } = info
  if (!inRange(count)) throw Error('无法读取 Star 总数')
  const times = []
  for (let page = 1; times.length < count; ++page) {
    const rows = await read('/stargazers?per_page=100&page=' + page)
    if (!Array.isArray(rows) || rows.length !== Math.min(100, count - times.length))
      throw Error('Star 列表不完整，保留上次图表')
    times.push(...rows.map(row => row.starred_at))
  }
  return aggregate(info, times, now)
}

// When GitHub limits star lists, chart only observed public star events.
// An event feed can lag the total. Do not treat a truncated day as a complete day.
export async function publicEvents(read, now) {
  const info = await read('')
  const day = localDay(now)
  const end = Date.parse(day)
  const created = Date.parse(localDay(info.created_at))
  let start = Math.max(created, end - 13 * DAY)
  const events = new Map()
  for (let page = 1; page <= 3; page++) {
    const rows = await read('/events?per_page=100&page=' + page)
    if (!Array.isArray(rows)) throw Error('公开活动不可用')
    for (const event of rows) {
      if (event.public === false || event.type !== 'WatchEvent' || event.payload?.action !== 'started') continue
      if (!event.id) throw Error('公开活动缺少标识')
      events.set(event.id, Date.parse(localDay(event.created_at)))
    }
    if (rows.length < 100) break
    const oldest = Date.parse(localDay(rows.at(-1).created_at))
    if (oldest < start) break
    if (page === 3) start = oldest + DAY
  }
  if (start > end || (!events.size && info.stargazers_count && start === created))
    throw Error('可用活动不足，保留上次图表')
  const values = Array(1 + (end - start) / DAY).fill(0)
  for (const date of events.values()) {
    if (date >= start && date <= end) values[(date - start) / DAY]++
  }
  return { day, stars: info.stargazers_count, forks: info.forks_count, values, mode: 'events' }
}

export async function snapshot(read, now, pause) {
  for (let i = 0; i < 2; i++) {
    try { return await currentStats(read, now) }
    catch (err) {
      if (err.status === 403 || err.status === 404) break
      if (i === 0) await pause()
    }
  }
  return publicEvents(read, now)
}

async function update() {
  const { GITHUB_REPOSITORY: repo, GH_TOKEN: token } = process.env
  if (!token || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw Error('未配置仓库')
  const read = async path => {
    const res = await fetch('https://api.github.com/repos/' + repo + path, {
      headers: { Accept: path.startsWith('/stargazers?') ? 'application/vnd.github.star+json' : 'application/vnd.github+json',
        Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(20000)
    })
    if (!res.ok) throw Object.assign(Error('GitHub HTTP ' + res.status), { status: res.status })
    return res.json()
  }
  const stats = await snapshot(read, new Date().toISOString(), () => new Promise(resolve => setTimeout(resolve, 3000)))
  console.log('统计来源', stats.mode, '日期', stats.day, '天数', stats.values.length)
  await writeFile(new URL('../docs/stars.svg', import.meta.url), renderChart(stats))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await update()
