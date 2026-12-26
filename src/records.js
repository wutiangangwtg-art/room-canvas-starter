// Local notebook. Corrections overlay project routes without changing the source files.
const layers = {
  water: ['给水', 'water'], drain: ['排水', 'water'], power: ['强电', 'power'],
  light: ['灯具', 'light'], control: ['照明控制', 'light'], network: ['墙面弱电', 'network'],
  ceiling: ['吊顶弱电', 'network'], note: ['施工记录', null]
}
const faces = { floor: '地面', top: '上墙', right: '右墙', bottom: '下墙', left: '左墙' }
const fields = { device: '设备编号', breaker: '空开编号', rack: '机柜编号', port: '交换机端口', patch: '配线架端口', lamp: '灯端编号' }
const limits = { name: 80, detail: 2000, ref: 180, date: 10, ...Object.fromEntries(Object.keys(fields).map(k => [k, 80])) }
const mib = 1024 * 1024
const maxFile = 8 * mib
const maxBook = 48 * mib
const idPattern = /^[a-z][a-z\d_-]{0,63}$/i
const mime = {
  'image/png': '\x89PNG\r\n\x1a\n', 'image/jpeg': '\xff\xd8\xff', 'image/webp': 'RIFF', 'application/pdf': '%PDF-'
}

function check(ok, message = '文件格式不正确，请选择本项目的档案备份。') {
  if (!ok) throw new Error(message)
}

function readText(value, max) {
  check(typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value))
  return value.trim()
}

function attachment(raw) {
  check(raw && typeof raw.data === 'string')
  const comma = raw.data.indexOf(',')
  const type = raw.data.slice(5, comma - 7)
  const hint = '仅支持 8 MB 内的 PNG、JPEG、WebP 和 PDF。'
  check(Object.hasOwn(mime, type) && raw.data.startsWith('data:' + type + ';base64,'), hint)
  const base64 = raw.data.slice(comma + 1)
  check(base64.length <= Math.ceil(maxFile / 3) * 4 && base64.length % 4 === 0 &&
    !/[^a-zA-Z\d+/=]/.test(base64), hint)
  let bytes
  try { bytes = atob(base64) } catch { throw new Error(hint) }
  check(bytes.length <= maxFile && bytes.startsWith(mime[type]) &&
    (type !== 'image/webp' || bytes.slice(8, 12) === 'WEBP'), hint)
  return { name: readText(raw.name, 240) || '附件', data: raw.data }
}

export function parsePoints(text) {
  if (!text.trim()) return []
  const rows = text.trim().split(/\n/).filter(row => row.trim())
  return rows.map((row, index) => {
    const parts = row.trim().replace(/\s*[,，]\s*/g, ',').split(/,|\s+/)
    check(parts.length === 3 && parts.every(v => /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)),
      '第 ' + (index + 1) + ' 行请按 X、高度、Z 填写三个数字。')
    return parts.map(Number)
  })
}

export function validateRecord(raw, project) {
  check(raw && typeof raw.id === 'string' && idPattern.test(raw.id))
  check(typeof raw.layer === 'string' && Object.hasOwn(layers, raw.layer))
  const room = project.rooms.find(r => r.id === raw.room)
  check(room, '请选择所属房间。')
  const row = { id: raw.id, room: room.id, layer: raw.layer }
  for (const [k, max] of Object.entries(limits)) row[k] = readText(raw[k] ?? '', max)
  check(row.name, '请填写名称。')
  if (row.date) {
    const d = new Date(row.date)
    check(/^\d{4}-\d\d-\d\d$/.test(row.date) && Number.isFinite(d.valueOf()) &&
      d.toISOString().slice(0, 10) === row.date, '请检查日期。')
  }
  check([true, false, undefined].includes(raw.checked))
  row.checked = raw.checked === true
  check(Array.isArray(raw.points) && raw.points.length <= 256, '单条记录最多可填 256 个坐标。')
  check(raw.layer !== 'note' || !raw.points.length)
  const inside = (r, [x, y, z]) => x >= r.x - 1e-8 && x <= r.x + r.width + 1e-8 &&
    z >= r.z - 1e-8 && z <= r.z + r.depth + 1e-8 && y >= 0 && y <= r.height + 1e-8
  row.points = raw.points.map((pt, i) => {
    check(Array.isArray(pt) && pt.length === 3 && pt.every(Number.isFinite) &&
      project.rooms.some(r => inside(r, pt)), '第 ' + (i + 1) + ' 个坐标超出房间范围，请检查米制坐标和高度。')
    check(!i || pt.some((n, j) => n !== raw.points[i - 1][j]), '相邻的坐标不能重合。')
    return pt.slice()
  })
  check(!row.points.length || row.points.some(p => inside(room, p)), '至少要有一个点在所属房间内。')
  check(Array.isArray(raw.files) && raw.files.length <= 8, '每条记录最多 8 个附件。')
  row.files = raw.files.map(attachment)
  return row
}

// Only compare endpoints explicitly identified as the same luminaire.
export function lampDifference(row, rows) {
  if (!row.lamp || !['light', 'control'].includes(row.layer)) return null
  const other = rows.filter(x => x.lamp === row.lamp && x.layer === (row.layer === 'light' ? 'control' : 'light'))
  if (!other.length) return '缺少对应记录'
  if (other.length > 1) return '多条对应记录，待核对'
  const a = row.points.at(-1), b = other[0].points.at(-1)
  if (!a || !b) return '待补灯端'
  const mm = Math.round(Math.hypot(...a.map((v, i) => v - b[i])) * 1000)
  return mm ? '灯端相差 ' + mm + ' mm' : ''
}

export function relatedRecords(row, rows) {
  return rows.filter(r => r.id !== row.id &&
    (['device', 'breaker', 'lamp'].some(k => row[k] && row[k] === r[k]) ||
      (row.rack && row.rack === r.rack && ['patch', 'port'].some(k => row[k] && row[k] === r[k]))))
}

// Whole, rectangular faces. Unmeasured openings are not subtracted.
export function tileLayout(room, config) {
  const { face, width, height, joint, align, stagger } = config
  check(Object.hasOwn(faces, face) && typeof face === 'string')
  check([width, height].every(n => Number.isInteger(n) && n >= 20 && n <= 4000),
    '单砖长宽请填 20–4000 mm 的整数。')
  check(Number.isFinite(joint) && joint >= 0 && joint <= 20 && Math.abs(joint * 10 - Math.round(joint * 10)) < 1e-7,
    '砖缝请填 0–20 mm，保留一位小数。')
  check(['start', 'center'].includes(align) && [0, 2, 3].includes(stagger))
  const w = Math.round((face === 'left' || face === 'right' ? room.depth : room.width) * 1000)
  const h = Math.round((face === 'floor' ? room.depth : room.height) * 1000)
  const dx = width + joint, dy = height + joint
  const columns = Math.ceil((w + joint) / dx - 1e-9), rows = Math.ceil((h + joint) / dy - 1e-9)
  check(columns * rows <= 8000, '砖块过多，请缩小铺贴范围或增加单砖尺寸。')
  const x0 = align === 'center' ? (w - (columns * dx - joint)) / 2 : 0
  const y0 = align === 'center' ? (h - (rows * dy - joint)) / 2 : 0
  const tiles = []
  for (let i = 0; i < rows; i++) {
    const y = y0 + i * dy
    const top = Math.max(0, y), bottom = Math.min(h, y + height)
    const offset = stagger ? (i % stagger) * dx / stagger : 0
    for (let j = 0; j <= columns; j++) {
      const x = x0 - offset + j * dx
      const left = Math.max(0, x), right = Math.min(w, x + width)
      if (right - left < 1e-7 || bottom - top < 1e-7) continue
      const cut = right - left < width - 1e-7 || bottom - top < height - 1e-7
      tiles.push({ x: left, y: top, width: right - left, height: bottom - top, cut })
    }
  }
  return { w, h, tiles }
}

export function emptyBook(project) {
  const plan = project.rooms.map(({ id, x, z, width, depth, height }) => [id, x, z, width, depth, height])
  plan.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  return { version: 1, plan, records: [], paving: [] }
}

export function readBook(raw, project) {
  const book = emptyBook(project)
  check(raw?.version === 1 && JSON.stringify(raw.plan) === JSON.stringify(book.plan),
    '档案版本或户型不一致，请选择相同户型的备份。')
  check(Array.isArray(raw.records) && raw.records.length <= 1024 && Array.isArray(raw.paving) &&
    raw.paving.length <= project.rooms.length * 5)
  const ids = new Set()
  for (const value of raw.records) {
    const row = validateRecord(value, project)
    check(!ids.has(row.id), '档案中有重复的记录编号。')
    ids.add(row.id)
    book.records.push(row)
  }
  for (const v of raw.paving) {
    const room = project.rooms.find(r => r.id === v?.room)
    check(room && !book.paving.some(p => p.room === room.id && p.face === v.face))
    tileLayout(room, v)
    const { face, width, height, joint, align, stagger } = v
    book.paving.push({ room: room.id, face, width, height, joint, align, stagger })
  }
  check(new Blob([JSON.stringify(book)]).size <= maxBook, '档案超过 48 MB，请先缩小照片或移除部分附件。')
  return book
}

function projectRecords(project, source) {
  const rows = project.routes.map(({ id, kind, ...entry }) => ({
    ...entry, id: 'route-' + id, layer: kind, files: [], ref: source === 'example' ? '公开示例' : '项目线路'
  }))
  if (source === 'example') {
    for (const r of rows) {
      if (r.id === 'route-network-demo') Object.assign(r, { rack: 'R1', port: '08', patch: 'C2' })
      if (r.id === 'route-power-demo') r.breaker = 'Q1'
    }
  }
  const light = rows.find(r => r.id === 'route-light-demo')
  if (source === 'example' && light && light.room === 'sleep') {
    light.lamp = 'L01'
    light.breaker = 'Q2'
    rows.push({ id: 'sample-control', layer: 'control', room: light.room, lamp: light.lamp, breaker: light.breaker, files: [],
      name: '开关控制示例', detail: '单点示意，未录入走向', ref: '公开示例', points: [[4.32, 2.69, 1.45]] })
  }
  return rows
}

function openStorage() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('room-canvas-records', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('books')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
}

// Compare revisions inside the same transaction to protect edits from other tabs.
function writeStorage(db, key, revision, book) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite')
    const store = tx.objectStore('books')
    const request = store.get(key)
    let conflict = false
    request.onsuccess = () => {
      if ((request.result?.revision ?? 0) !== revision) {
        conflict = true
        tx.abort()
      } else store.put({ book, revision: revision + 1 }, key)
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(new Error(conflict ? '其他标签页已更新档案，请刷新后重试。' : '保存失败，请检查浏览器可用空间。'))
  })
}

const element = (name, text, cls) => {
  const item = document.createElement(name)
  if (text !== undefined) item.textContent = text
  if (cls) item.className = cls
  return item
}
function action(text, run, cls) {
  const item = element('button', text, cls)
  item.type = 'button'
  item.onclick = run
  return item
}
function group(...nodes) {
  const box = element('div', undefined, 'rc-group')
  box.append(...nodes)
  return box
}
function selector(label, entries, value, change) {
  const node = element('select')
  node.setAttribute('aria-label', label)
  for (const [id, text] of Object.entries(entries)) node.add(new Option(text, id))
  node.value = String(value)
  if (change) node.onchange = () => change(node.value)
  return node
}
function input(type, label, value = '') {
  const control = element('input')
  control.setAttribute('aria-label', label)
  control.type = type
  control.value = value
  return control
}
function field(label, control) {
  const item = element('label', label)
  item.append(control)
  return item
}
const selected = (b, value) => { b.setAttribute('aria-pressed', String(value)); return b }
const formatPoint = point => point.join(', ')
const fmt = value => String(+value.toFixed(1))
const textOf = layer => layers[layer][0]
const entriesFor = keys => Object.fromEntries(keys.map(k => [k, textOf(k)]))
const lineKeys = Object.keys(layers).filter(k => k !== 'note')
const localDate = () => {
  const date = new Date()
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

// Pointer positions are design estimates. Heights must be explicitly supplied.
function planPicker(project, coordinates, zone, change) {
  const box = element('details', undefined, 'rc-plan-picker')
  const map = element('canvas')
  const planes = project.rooms
  const x0 = Math.min(...planes.map(r => r.x)), z0 = Math.min(...planes.map(r => r.z))
  const w = Math.max(...planes.map(r => r.x + r.width)) - x0
  const d = Math.max(...planes.map(r => r.z + r.depth)) - z0
  map.width = 810
  map.height = 550
  const ratio = Math.min(790 / w, 530 / d)
  const left = (map.width - w * ratio) / 2, top = (map.height - d * ratio) / 2
  const x = n => (n - x0) * ratio + left, z = n => (n - z0) * ratio + top
  const ctx = map.getContext('2d')
  map.setAttribute('aria-label', '按顺序点击添加点位，也可在坐标框按行填写')
  const altitude = input('number', '落点高度')
  Object.assign(altitude, { min: 0, max: 20, step: 'any', placeholder: '高度 m' })
  const message = element('output')
  const clear = action('退回一点', () => {
    coordinates.value = coordinates.value.trim().split('\n').slice(0, -1).join('\n')
    change()
    redraw()
  })
  box.append(element('summary', '在平面上落点'), group(altitude, clear), message, map)
  function redraw() {
    ctx.clearRect(0, 0, map.width, map.height)
    ctx.lineWidth = 2
    ctx.strokeStyle = '#b9c6bd'
    ctx.font = '28px system-ui'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    for (const r of planes) {
      const width = r.width * ratio, height = r.depth * ratio
      ctx.fillStyle = zone() === r ? '#d5e5d9' : '#f7f7f4'
      ctx.fillRect(x(r.x), z(r.z), width, height)
      ctx.strokeRect(x(r.x), z(r.z), width, height)
      if (height > 35 && width > ctx.measureText(r.name).width + 5) {
        ctx.fillStyle = '#607269'
        ctx.fillText(r.name, x(r.x) + width / 2, z(r.z) + height / 2)
      }
    }
    let points
    try { points = parsePoints(coordinates.value) }
    catch (error) { message.textContent = error.message; return }
    clear.disabled = !points.length
    message.textContent = points.length ? points.length + ' 点 · ' + formatPoint(points.at(-1)) + ' m' : '先填高度，点图估算位置。'
    ctx.strokeStyle = '#c16b2d'
    ctx.fillStyle = '#c16b2d'
    ctx.lineWidth = 5
    ctx.beginPath()
    for (const [a, , b] of points) ctx.lineTo(x(a), z(b))
    ctx.stroke()
    for (const [a, , b] of points) {
      ctx.beginPath()
      ctx.arc(x(a), z(b), 8, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  map.onclick = event => {
    const y = altitude.valueAsNumber
    if (!Number.isFinite(y) || !altitude.validity.valid) {
      message.textContent = '请先填写离地高度（m）。'
      altitude.focus()
      return
    }
    const rect = map.getBoundingClientRect()
    const a = x0 + ((event.clientX - rect.left) / rect.width * map.width - left) / ratio
    const b = z0 + ((event.clientY - rect.top) / rect.height * map.height - top) / ratio
    const r = planes.find(p => a >= p.x && b >= p.z && a <= p.x + p.width && b <= p.z + p.depth)
    if (!r || y > r.height) {
      message.textContent = r ? '超出此房间层高。' : '请选择房间内的位置。'
      return
    }
    const point = [+a.toFixed(3), y, +b.toFixed(3)]
    try {
      const points = parsePoints(coordinates.value)
      check(points.length < 256, '每条记录最多 256 个点。')
      check(!points.length || points.at(-1).some((n, i) => n !== point[i]), '点位与上一个重复。')
      coordinates.value = [coordinates.value.trim(), formatPoint(point)].filter(Boolean).join('\n')
      change(points.length ? null : r)
      redraw()
    } catch (error) { message.textContent = error.message }
  }
  box.ontoggle = redraw
  coordinates.oninput = redraw
  return { box, redraw }
}

export function mountRecords({ panel, project, source, signal, focusRoute, notify, close, key }) {
  const rooms = Object.fromEntries(project.rooms.map(r => [r.id, r.name]))
  const original = projectRecords(project, source)
  const tabs = { lines: '水电', files: '图纸与记录', paving: '铺贴' }
  const main = element('div', undefined, 'rc-record-main')
  const content = element('div', undefined, 'rc-record-content')
  const banner = element('p', '', 'rc-record-alert')
  banner.role = 'alert'
  panel.classList.add('rc-records')
  panel.setAttribute('aria-label', '施工档案')
  panel.setAttribute('role', 'region')
  panel.hidden = true
  let book = emptyBook(project), revision = 0, db
  let tab = 'lines', room = '', layer = '', query = '', status = '', chosen = ''
  let scopeBy = null
  let face = 'floor', busy = false, ready = false, disposed = false
  let editing = false, dirty = false, storageError = '', lastFocus
  const stack = () => {
    const added = new Set(book.records.map(row => row.id))
    return [...book.records, ...original.filter(r => !added.has(r.id))]
  }
  function report(text) {
    banner.textContent = text
    banner.hidden = !text
  }
  function highlight(row) {
    if (row && panel.hidden) return
    if (row?.points.length) {
      focusRoute({ id: row.id, room: row.room, points: row.points, name: row.name,
        detail: row.detail, kind: layers[row.layer][1] })
    } else focusRoute(null)
  }
  async function load() {
    try {
      db = await openStorage()
      if (disposed) { db.close(); return }
      const stored = await new Promise((resolve, reject) => {
        const req = db.transaction('books').objectStore('books').get(key)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      if (stored) {
        book = readBook(stored.book, project)
        revision = stored.revision
      }
    } catch {
      db?.close()
      db = undefined
      storageError = '本地档案不可用。本次更改只在当前页面保留，请导出备份。'
    }
    ready = true
    if (!disposed && !panel.hidden) render()
  }
  const wait = () => {
    if (busy) { report('正在保存，请稍候。'); return false }
    return !dirty || window.confirm('放弃未保存的编辑？')
  }
  function hide() {
    if (panel.hidden) return
    const restore = lastFocus?.isConnected && panel.contains(document.activeElement)
    panel.hidden = true
    highlight(null)
    if (restore) lastFocus.focus()
  }
  function leave() {
    if (!wait()) return
    dirty = editing = false
    hide()
    close()
  }
  function show(next, id = '') {
    // Preserve a pending form if an outer view temporarily hides the panel.
    if (panel.hidden) lastFocus = document.activeElement
    panel.hidden = false
    if (dirty || busy) { panel.querySelector('input')?.focus(); return }
    tab = Object.hasOwn(tabs, next) ? next : 'lines'
    panel.dataset.recordsTab = tab
    room = Object.hasOwn(rooms, id) ? id : ''
    if (tab === 'paving' && !room) room = project.rooms[0].id
    scopeBy = null
    layer = status = query = chosen = ''
    editing = false
    highlight(null)
    render()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    db?.close()
    panel.replaceChildren()
    delete panel.dataset.recordsTab
    panel.hidden = true
  }
  function task(operation) {
    if (busy) return
    busy = true
    panel.inert = true
    report('')
    Promise.resolve().then(operation).catch(error => report(error.message || '操作失败，请重试。')).finally(() => {
      busy = false
      panel.inert = false
    })
  }
  async function save(next, action, message) {
    const checked = readBook(next, project)
    if (db) {
      await writeStorage(db, key, revision, checked)
      revision++
    }
    if (disposed) return
    book = checked
    editing = dirty = false
    action?.()
    render()
    notify(db ? message : storageError)
  }
  function exportBook() {
    const blob = new Blob([JSON.stringify(book)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = element('a')
    anchor.download = 'room-records-' + localDate() + '.json'
    anchor.href = url
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 15000)
  }
  function backupRow() {
    const file = input('file', '导入档案')
    file.accept = '.json'
    file.hidden = true
    file.onchange = () => {
      const item = file.files[0]
      if (!item) return
      file.value = ''
      task(async () => {
        check(item.size <= maxBook, '仅支持 48 MB 内的档案。')
        let data
        try { data = JSON.parse(await item.text()) } catch { throw new Error('备份文件无法读取。') }
        const next = readBook(data, project)
        if ((book.records.length || book.paving.length) && !window.confirm(
          '用备份中的 ' + next.records.length + ' 条记录和 ' + next.paving.length + ' 份铺贴方案替换当前档案？')) return
        await save(next, () => {
          scopeBy = null
          query = layer = status = chosen = ''
          highlight(null)
        }, '档案已导入')
      })
    }
    const bar = group(action('导出档案', exportBook), action('导入档案', () => file.click()), file)
    bar.classList.add('rc-backup')
    return bar
  }

  function render() {
    panel.dataset.recordsTab = tab
    report('')
    const headline = group()
    headline.classList.add('rc-top')
    const dismiss = action('×', leave, 'square')
    dismiss.setAttribute('aria-label', '关闭档案')
    const mini = element('div', undefined, 'tabs')
    for (const [k, title] of Object.entries(tabs)) {
      mini.append(selected(action(title, () => { if (wait()) { dirty = false; show(k, room) } }), k === tab))
    }
    headline.append(mini, dismiss)
    panel.replaceChildren(headline, banner, main)
    main.replaceChildren()
    main.scrollTop = 0
    if (!ready) { main.append(element('p', '正在读取本地档案…')); return }
    if (storageError) main.append(element('p', storageError, 'rc-record-alert'))
    if (tab === 'paving') paving()
    else list()
    main.append(backupRow())
  }

  function list() {
    const scope = selector('筛选房间', { '': '全屋', ...rooms }, room, id => {
      room = id
      resetList()
    })
    const search = input('search', '查找记录', query)
    search.placeholder = tab === 'lines' ? '设备、空开、端口…' : '图纸、照片、施工记录…'
    search.oninput = () => { query = search.value; resetList() }
    const category = selector('筛选类别', tab === 'lines' ? { '': '全部系统', ...entriesFor(lineKeys) } :
      { '': '全部资料', plans: '项目图纸', note: '施工记录', files: '含附件' }, layer,
      next => {
        const selected = category.selectedOptions[0]
        scopeBy = selected?.dataset.field ? [selected.dataset.field, selected.dataset.code] : null
        layer = scopeBy ? '' : next
        resetList()
      })
    if (tab === 'lines') {
      // One menu groups user-defined equipment as well as systems.
      for (const name of ['breaker', 'rack', 'device']) {
        const ids = new Set(stack().filter(r => r.layer !== 'note').map(r => r[name]).filter(Boolean))
        if (!ids.size) continue
        const options = element('optgroup')
        options.label = fields[name]
        for (const code of ids) {
          const option = new Option(fields[name].replace('编号', '') + ' · ' + code, name + ':' + code)
          Object.assign(option.dataset, { field: name, code })
          options.append(option)
        }
        category.append(options)
      }
      if (scopeBy) category.value = scopeBy.join(':')
    }
    const add = action(tab === 'lines' ? '＋ 点位' : '＋ 记录', () => edit(), 'rc-ink')
    const bar = group(scope, category, add)
    const state = selector('核对状态', { '': '全部状态', unverified: '待核实', checked: '已核实',
      ...(tab === 'lines' ? { diff: '灯位差异' } : {}) }, status, s => { status = s; resetList() })
    main.append(bar, group(search, state), content)
    showRows()
  }
  function resetList() {
    chosen = ''
    highlight(null)
    showRows()
  }
  function searchable(values) {
    const combined = values.filter(Boolean).join(' ').normalize('NFKC').toLowerCase()
    return query.normalize('NFKC').toLowerCase().trim().split(/\s+/).every(token => combined.includes(token))
  }
  function focusRow(id) {
    const node = [...content.querySelectorAll('.rc-record-row')].find(entry => entry.dataset.route === id)
    if (!node) return
    node.focus({ preventScroll: true })
    node.scrollIntoView({ block: 'nearest' })
  }
  function showRows() {
    content.replaceChildren()
    const all = stack()
    const belongs = id => !room || room === id
    if (tab === 'files' && (!layer || layer === 'plans') && !status) {
      for (const r of project.rooms) {
        if (!belongs(r.id) || !r.drawing || !searchable([r.drawing, r.name, '项目图纸'])) continue
        const a = element('a', r.name + ' · ' + r.drawing, 'rc-plan-link')
        a.href = '/assets/' + encodeURIComponent(r.drawing)
        a.rel = 'noopener noreferrer'
        a.target = '_blank'
        content.append(a)
      }
    }
    const rows = all.filter(r => {
      if (!belongs(r.room) || (status === 'unverified' && r.checked) || (status === 'checked' && !r.checked)) return false
      if (status === 'diff' && !lampDifference(r, all)) return false
      if (tab === 'lines') {
        if (r.layer === 'note' || (layer && r.layer !== layer) || (scopeBy && r[scopeBy[0]] !== scopeBy[1])) return false
      } else {
        if (layer === 'plans' || (layer === 'files' && !r.files.length) || (layer === 'note' && r.layer !== 'note')) return false
        if (r.layer !== 'note' && !r.files.length && !r.ref && !r.date) return false
        if (r.layer !== 'note' && original.includes(r)) return false
      }
      return searchable([r.name, rooms[r.room], textOf(r.layer), r.ref, r.date, r.detail,
        ...Object.keys(fields).map(k => r[k]), ...r.files.map(f => f.name)])
    })
    for (const r of rows) {
      const opened = r.id === chosen
      const row = selected(action('', () => {
        chosen = opened ? '' : r.id
        showRows()
        if (tab === 'lines') highlight(opened ? null : r)
        focusRow(r.id)
      }, 'rc-record-row'), opened)
      row.dataset.kind = layers[r.layer][1] || 'note'
      row.dataset.route = r.id
      const title = element('span')
      title.append(element('strong', r.name), element('small', [rooms[r.room], textOf(r.layer), r.date].filter(Boolean).join(' · ')))
      const state = lampDifference(r, all) || (r.checked ? '已核实' : source === 'example' && original.includes(r) ? '示意' : '待核实')
      row.append(title, element('span', state))
      row.setAttribute('aria-expanded', String(opened))
      content.append(row)
      if (opened) content.append(details(r, all))
    }
    if (!content.childElementCount) content.append(element('p', '暂无匹配记录。', 'muted'))
  }

  function details(r, all) {
    const area = element('section', undefined, 'rc-info')
    if (r.detail) area.append(element('p', r.detail))
    const sourceRow = [r.ref, r.date].filter(Boolean).join(' · ')
    if (sourceRow && sourceRow !== '公开示例') area.append(element('p', sourceRow, 'muted'))
    const links = group()
    links.classList.add('rc-wrap')
    for (const [k, title] of Object.entries(fields)) {
      if (r[k]) links.append(element('span', title + ' ' + r[k]))
    }
    if (links.childElementCount) area.append(links)
    if (r.layer !== 'note') {
      if (!r.points.length) area.append(element('p', '未录入坐标', 'muted'))
      else {
        const geo = element('details')
        geo.append(element('summary', (r.points.length === 1 ? '单点 · 走向未知' : r.points.length + ' 个坐标') + '　X / 高度 / Z（m）'))
        for (const point of r.points) geo.append(element('p', point.join(' / ')))
        area.append(geo)
      }
    }
    const related = relatedRecords(r, all)
    if (related.length) {
      area.append(element('h3', '关联记录'))
      for (const linked of related) area.append(action(linked.name + ' →', () => {
        tab = linked.layer === 'note' ? 'files' : 'lines'
        scopeBy = null
        room = layer = status = query = ''
        chosen = linked.id
        render()
        highlight(linked)
        focusRow(linked.id)
      }))
    }
    if (r.files.length) area.append(attachments(r.files))
    const actions = group(action('编辑记录', () => edit(r)))
    if (tab === 'files' && r.points.length) actions.append(action('定位', () => {
      tab = 'lines'
      layer = ''
      render()
      highlight(r)
      focusRow(r.id)
    }))
    const existing = original.find(entry => entry.id === r.id)
    if (book.records.includes(r)) actions.append(action(existing ? '还原' : '删除', () => {
      if (!window.confirm(existing ? '移除此条补录，恢复项目原始记录？' : '删除这条记录和随附的副本？')) return
      task(() => save({ ...book, records: book.records.filter(item => item !== r) }, () => {
        chosen = ''
        scopeBy = null
        highlight(null)
      }, existing ? '已还原' : '已删除'))
    }, 'rc-remove'))
    area.append(actions)
    return area
  }

  function attachments(files, remove) {
    const group = element('div', undefined, 'rc-files')
    for (const file of files) {
      const card = element('div')
      if (file.data.startsWith('data:image/')) {
        const img = element('img')
        img.alt = file.name
        img.loading = 'lazy'
        img.src = file.data
        const preview = action('', () => {
          const modal = element('dialog')
          const done = action('关闭', () => modal.close())
          const image = img.cloneNode()
          image.loading = 'eager'
          modal.append(image, done)
          modal.onclose = () => modal.remove()
          document.body.append(modal)
          modal.showModal()
        })
        preview.append(img)
        card.append(preview)
      }
      const a = element('a', file.name)
      a.href = file.data
      // Force a download for PDFs and use a type-derived extension for all attachments.
      const suffix = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf' }
      a.download = 'attachment.' + suffix[file.data.split(';')[0].slice(5)]
      a.title = '保存附件'
      card.append(a)
      if (remove) card.append(action('移除', () => remove(file), 'rc-remove'))
      group.append(card)
    }
    return group
  }

  function edit(item) {
    editing = true
    dirty = false
    report('')
    const form = element('form')
    form.className = 'rc-edit'
    const preferred = scopeBy?.[0] === 'rack' ? 'network' : scopeBy?.[0] === 'breaker' ? 'power' : 'water'
    const data = { layer: tab === 'files' ? 'note' : layer || preferred,
      room: room || project.rooms[0].id, date: localDate(), points: [], files: [], ...item }
    if (!item && scopeBy) data[scopeBy[0]] = scopeBy[1]
    const inputs = {}
    const name = input('text', '记录名称', data.name)
    name.required = true
    name.maxLength = limits.name
    name.placeholder = data.layer === 'note' ? '如 封板前照片' : '如 洗碗机进水口'
    const system = selector('所属系统', entriesFor(data.layer === 'note' ? ['note'] : lineKeys), data.layer, updateFields)
    const owner = selector('所属房间', rooms, data.room, updateBounds)
    const reference = input('text', '来源', data.ref)
    reference.placeholder = '图号、页码或测量依据'
    reference.maxLength = limits.ref
    const date = input('date', '记录日期', data.date)
    const checked = input('checkbox', '已现场核实')
    checked.checked = !!data.checked
    const memo = element('textarea')
    memo.value = data.detail || ''
    memo.maxLength = limits.detail
    memo.rows = 3
    memo.placeholder = data.layer === 'note' ? '施工事项、用料、待办…' : '型号、规格、控制关系…'
    const coordinates = element('textarea')
    coordinates.value = data.points.map(formatPoint).join('\n')
    coordinates.placeholder = '每行 X, 高度, Z（m）'
    coordinates.rows = 3
    coordinates.maxLength = 24576
    const bounds = element('p', '', 'muted')
    const extra = element('div', undefined, 'rc-extra')
    const pointLabel = field('坐标（m）', coordinates)
    for (const [id, label] of Object.entries(fields)) {
      inputs[id] = input('text', label, data[id])
      inputs[id].maxLength = limits[id]
    }
    const zone = () => project.rooms.find(r => r.id === owner.value)
    const picker = data.layer === 'note' ? null : planPicker(project, coordinates, zone, first => {
      if (first && !item && !room) { owner.value = first.id; updateBounds() }
      checked.checked = false
      dirty = true
    })
    function updateBounds() {
      picker?.redraw()
      const r = zone()
      const dec = n => +n.toFixed(5)
      bounds.textContent = 'X ' + dec(r.x) + '–' + dec(r.x + r.width) + '　高度 0–' + dec(r.height) +
        '　Z ' + dec(r.z) + '–' + dec(r.z + r.depth)
    }
    function updateFields() {
      const kind = layers[system.value][1]
      const ids = { power: ['breaker'], light: ['breaker', 'lamp'], network: ['rack', 'port', 'patch'] }[kind] || []
      extra.replaceChildren()
      for (const id of ['device', ...ids]) extra.append(field(fields[id], inputs[id]))
      pointLabel.firstChild.textContent = kind === 'light' ? '坐标（m）· 最后一行为灯端' : '坐标（m）· 走向未知只填单点'
    }
    updateFields()
    updateBounds()
    const copies = [...data.files]
    const upload = input('file', '添加图纸或照片')
    upload.multiple = true
    upload.accept = Object.keys(mime).join(',')
    const tray = element('div')
    function drawFiles() {
      tray.replaceChildren(attachments(copies, file => {
        copies.splice(copies.indexOf(file), 1)
        dirty = true
        drawFiles()
      }))
    }
    drawFiles()
    upload.onchange = () => {
      const files = Array.from(upload.files)
      upload.value = ''
      if (!files.length) return
      task(async () => {
        check(files.length + copies.length <= 8, '每条记录最多 8 个附件。')
        check(files.every(f => f.size <= maxFile && Object.hasOwn(mime, f.type)),
          '仅支持 8 MB 内的 PNG、JPEG、WebP 和 PDF。')
        const added = []
        for (const file of files) {
          const data = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onerror = () => reject(new Error('附件读取失败，请重新选择。'))
            reader.onload = () => resolve(reader.result)
            reader.readAsDataURL(file)
          })
          added.push(attachment({ name: file.name, data }))
        }
        copies.push(...added)
        dirty = true
        drawFiles()
      })
    }
    form.append(group(field('房间', owner), field('类别', system)), field('名称', name), extra)
    if (picker) form.append(pointLabel, bounds, picker.box)
    form.append(field('记录', memo), field('来源', reference),
      group(field('日期', date), field('已现场核实', checked)),
      field('图纸与照片', upload), tray)
    const submit = element('button', '保存', 'rc-ink')
    submit.type = 'submit'
    form.append(group(action('取消', () => {
      if (!wait()) return
      editing = dirty = false
      render()
    }), submit))
    form.oninput = event => {
      dirty = true
      if ([coordinates, system, owner].includes(event.target)) checked.checked = false
    }
    form.onsubmit = event => {
      event.preventDefault()
      task(async () => {
        const row = { id: item?.id || 'local-' + crypto.randomUUID(), name: name.value, layer: system.value,
          room: owner.value, detail: memo.value, ref: reference.value, date: date.value, checked: checked.checked,
          points: parsePoints(coordinates.value), files: copies }
        for (const [id, node] of Object.entries(inputs)) if (extra.contains(node)) row[id] = node.value
        const records = [row, ...book.records.filter(r => r.id !== row.id)]
        await save({ ...book, records }, () => {
          if (room) room = row.room
          status = layer = query = ''
          scopeBy = null
          chosen = row.id
          if (tab === 'files' && row.layer !== 'note') tab = 'lines'
          panel.dataset.recordsTab = tab
          highlight(row)
        }, '记录已保存')
      })
    }
    main.replaceChildren(form)
    main.scrollTop = 0
    name.focus()
  }

  function paving() {
    const match = r => r.room === room && r.face === face
    const data = book.paving.find(match) || { width: 600, height: 600, joint: 2, stagger: 0, align: 'center' }
    const owner = project.rooms.find(r => r.id === room)
    const where = selector('铺贴房间', rooms, room, id => {
      if (!wait()) { where.value = room; return }
      room = id
      dirty = false
      render()
    })
    const side = selector('查看平面或立面', faces, face, id => {
      if (!wait()) { side.value = face; return }
      face = id
      dirty = false
      render()
    })
    function number(name, label, min, max, step) {
      const box = input('number', label, data[name])
      Object.assign(box, { min, max, step })
      box.required = true
      box.oninput = update
      return box
    }
    const width = number('width', '砖宽', 20, 4000, 1)
    const height = number('height', '砖高', 20, 4000, 1)
    const joint = number('joint', '缝宽', 0, 20, .1)
    const stagger = selector('错缝', { 0: '对缝', 2: '错缝 1/2', 3: '错缝 1/3' }, data.stagger, update)
    const align = selector('起铺', { start: '靠边', center: '居中' }, data.align, update)
    const rotate = action('转向', () => {
      const before = width.value
      width.value = height.value
      height.value = before
      update()
    })
    const canvas = element('canvas')
    canvas.width = 820
    canvas.height = 570
    canvas.tabIndex = 0
    const ctx = canvas.getContext('2d')
    const readout = element('output')
    const count = element('p', '', 'muted')
    const notice = element('p', '按矩形示意，未扣门窗或计损耗。', 'muted')
    const persist = action('保存铺贴', () => {
      task(() => save({ ...book, paving: [...book.paving.filter(r => !match(r)), config()] }, null, '铺贴已保存'))
    }, 'rc-ink')
    const config = () => ({ room, face, width: width.valueAsNumber, height: height.valueAsNumber,
      joint: joint.valueAsNumber, stagger: Number(stagger.value), align: align.value })
    let geometry, highlightIndex = -1, scale, ox, oy
    const label = tile => fmt(tile.width) + ' × ' + fmt(tile.height) + ' mm'
    function paint(i) {
      if (!geometry) return
      highlightIndex = i
      const { w, h, tiles } = geometry
      const tile = tiles[i]
      readout.textContent = tile ? (tile.cut ? '裁切 ' : '整砖 ') + label(tile) : w + ' × ' + h + ' mm'
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#fcfaf6'
      ctx.fillRect(ox, oy, w * scale, h * scale)
      for (const t of tiles) {
        ctx.fillStyle = t === tile ? '#386852' : t.cut ? '#dab48d' : '#d4ded4'
        const x = ox + t.x * scale, y = oy + t.y * scale
        ctx.fillRect(x, y, t.width * scale, t.height * scale)
        ctx.strokeStyle = '#fbfbf7'
        ctx.lineWidth = 1.45
        ctx.strokeRect(x, y, t.width * scale, t.height * scale)
      }
    }
    function hit(event) {
      if (!geometry) return
      const rect = canvas.getBoundingClientRect()
      const x = ((event.clientX - rect.left) * canvas.width / rect.width - ox) / scale
      const y = ((event.clientY - rect.top) * canvas.height / rect.height - oy) / scale
      const i = geometry.tiles.findIndex(t => x >= t.x && x <= t.x + t.width && y >= t.y && y <= t.y + t.height)
      if (highlightIndex !== i) paint(i)
    }
    canvas.onpointermove = hit
    canvas.onclick = hit
    canvas.onpointerleave = e => { if (e.pointerType === 'mouse') paint(-1) }
    canvas.onkeydown = e => {
      if (!geometry || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
      e.preventDefault()
      const size = geometry.tiles.length
      const step = ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1
      paint(highlightIndex === -1 ? 0 : (highlightIndex + step + size) % size)
    }
    function update() {
      dirty = true
      report('')
      try {
        geometry = tileLayout(owner, config())
        scale = Math.min(800 / geometry.w, 550 / geometry.h)
        ox = (canvas.width - geometry.w * scale) / 2
        oy = (canvas.height - geometry.h * scale) / 2
        const cut = geometry.tiles.filter(t => t.cut).length
        count.textContent = '整砖 ' + (geometry.tiles.length - cut) + ' 块　裁切 ' + cut + ' 块'
        canvas.setAttribute('aria-label', count.textContent + '，用方向键浏览每块砖的尺寸')
        paint(-1)
        persist.disabled = false
      } catch (error) {
        geometry = null
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        count.textContent = readout.textContent = ''
        report(error.message)
        persist.disabled = true
      }
    }
    const sheet = element('section', undefined, 'rc-tiles')
    sheet.append(group(where, side), canvas, group(count, readout),
      group(field('砖宽 mm', width), field('砖高 mm', height), field('缝宽 mm', joint)),
      group(align, stagger, rotate), notice, persist)
    main.append(sheet)
    update()
    dirty = false
  }

  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (editing) {
        if (!wait()) return
        editing = dirty = false
        render()
      } else leave()
    }
  }, { signal })
  signal?.addEventListener('abort', dispose, { once: true })
  load()
  return { show, hide, dispose }
}
