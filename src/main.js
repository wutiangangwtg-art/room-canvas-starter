import { buildCatalog, imageUrl, matches } from './catalog.js'
import { drawPattern } from './pattern.js'
import { mountGuide } from './start.js'
import { mountStudio } from './studio.js'
import { validateProject } from './validate.js'
import { drawPlan } from './plan.js'
import { createScene } from './scene.js'

const $ = selector => document.querySelector(selector)
const all = selector => document.querySelectorAll(selector)
const surfaces = { floor: '地面', wall: '墙面', wood: '木饰面' }
const kinds = { water: '给水', power: '强电', light: '照明', network: '弱电' }
const motion = matchMedia('(prefers-reduced-motion: reduce)')

function el(tag, text = '', cls = '') {
  const item = document.createElement(tag)
  item.textContent = text
  if (cls) item.className = cls
  return item
}
function button(text, fn, cls) {
  const b = el('button', text, cls)
  b.addEventListener('click', fn)
  return b
}
function pressed(item, value) {
  item.setAttribute('aria-pressed', String(value))
}
function notify(text) {
  $('#status').textContent = text
  $('#status').hidden = !text
}
function download(project) {
  const a = el('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }))
  a.download = 'project.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

function start({ project, source }) {
  const panel = $('#panel')
  const lifetime = new AbortController()
  const catalog = buildCatalog(project)
  const thumbnails = new Map()
  let group = '', query = ''
  $('#rooms').replaceChildren()
  $('#plan').replaceChildren()
  panel.scrollTop = 0
  const rooms = project.rooms
  const getRoom = id => rooms.find(r => r.id === id)
  const base = Object.fromEntries(rooms.map(r => [r.id, r.finishes]))
  const plans = { A: structuredClone(base), B: structuredClone(base) }
  let mode = 'real', room = null, route = null, tool = '', scheme = 'A'
  let lighting = 'day', surface = 'wood', scope = '', reduced = false
  let scene, canRender = true

  function enter(id) {
    route = null
    room = id || null
    scope = room || ''
    if (mode === 'plan') tool = room ? 'sheet' : ''
    else if (tool !== 'finish') tool = ''
    render()
  }
  function home() {
    mode = 'real'
    tool = ''
    enter(null)
  }
  function switchMode(next) {
    tool = ''
    route = null
    mode = next
    if (mode === 'plan') room = null
    render()
  }
  function show(next) {
    tool = tool === next ? '' : next
    route = null
    panel.scrollTop = 0
    if (tool === 'finish') {
      mode = 'real'
      scope = room || ''
    } else if (tool === 'lines') {
      mode = 'model'
      room = null
    } else if (mode === 'plan') room = null
    render()
  }

  function finishes() {
    const target = el('select')
    target.setAttribute('aria-label', '应用范围')
    target.add(new Option('全屋同步', ''))
    for (const r of rooms) target.add(new Option('仅' + r.name, r.id))
    target.value = scope
    target.onchange = () => { scope = target.value; render() }

    const tabs = el('div', '', 'tabs categories')
    for (const [id, label] of Object.entries(surfaces)) {
      const b = button(label, () => {
        if (surface === id) return
        surface = id
        query = group = ''
        panel.scrollTop = 0
        render()
      })
      b.dataset.surface = id
      pressed(b, surface === id)
      tabs.append(b)
    }
    const selected = rooms.filter(r => !scope || scope === r.id)
    const current = catalog.entries.find(m => m.surface === surface &&
      selected.every(r => plans[scheme][r.id][surface] === m.id))
    const pool = catalog.entries.filter(m => m.surface === surface)
    const search = el('input')
    search.type = 'search'
    search.autocomplete = 'off'
    search.placeholder = '品牌、色号或名称'
    search.setAttribute('aria-label', '搜索材质')
    search.value = query
    const filter = el('select')
    filter.setAttribute('aria-label', '筛选材质')
    filter.add(new Option('全部', ''))
    for (const tag of new Set(pool.map(m => m.group))) filter.add(new Option(tag, tag))
    if (surface === 'wall') {
      filter.add(new Option('热门漆色', '品牌热门色'))
      filter.add(new Option('年度趋势', '2026'))
    }
    filter.value = group
    const tools = el('div', '', 'filter-bar')
    tools.append(search, filter)
    const summary = el('div', '', 'swatch-info')
    const badge = el('span', '', 'sample-dot')
    if (current) badge.style.backgroundColor = current.color
    else badge.classList.add('mixed')
    const label = el('div')
    label.append(el('strong', current ? current.name + ' · ' + current.color.toUpperCase() : '各房间搭配不同'))
    label.append(el('small', current ? [current.basis, current.method || '项目材质'].filter(Boolean).join(' · ') :
      '选择色样可统一当前范围'))
    summary.append(badge, label)
    const count = el('span', '', 'result-count')
    count.setAttribute('role', 'status')
    summary.append(count)
    const grid = el('div', '', 'samples')
    const hints = el('div', '', 'more-matches')
    function populate() {
      const options = pool.filter(m => matches(m, query) && (!group || m.group === group || m.basis?.startsWith(group)))
      grid.replaceChildren()
      hints.replaceChildren()
      count.textContent = options.length + ' 款'
      if (!options.length) {
        hints.append(el('p', '这一类没有匹配的材质。'))
        if (group || query) hints.append(button('清空筛选', () => {
          search.value = query = filter.value = group = ''
          populate()
          search.focus()
        }))
      }
      if (query.trim()) {
        for (const [key, title] of Object.entries(surfaces)) {
          if (key === surface) continue
          const n = catalog.entries.filter(m => m.surface === key && matches(m, query)).length
          if (n) hints.append(button(title + '有 ' + n + ' 款 →', () => {
            surface = key
            group = ''
            panel.scrollTop = 0
            render()
          }))
        }
      }
      for (const m of options) {
        const b = button('', () => {
          for (const r of selected) plans[scheme][r.id][surface] = m.id
          render()
        })
        b.dataset.material = m.id
        const swatch = el('i')
        swatch.style.backgroundColor = m.color
        const image = imageUrl(m)
        if (image) swatch.style.backgroundImage = 'url("' + image + '")'
        else if (m.pattern && m.pattern !== 'plain') {
          if (!thumbnails.has(m.id)) thumbnails.set(m.id, drawPattern(m, 128).toDataURL())
          swatch.style.backgroundImage = 'url("' + thumbnails.get(m.id) + '")'
        }
        const brand = { 'Benjamin Moore': '本杰明摩尔', 'Sherwin-Williams': '宣伟' }[m.brand] || m.brand?.split(' ')[0]
        const ref = [brand, m.code !== m.name && m.code].filter(Boolean).join(' ')
        const detail = [m.name, m.english, m.brand, m.code, m.method, m.color.toUpperCase()].filter(Boolean).join(' · ')
        b.title = detail
        b.setAttribute('aria-label', detail)
        b.append(swatch, el('strong', m.name), el('small', ref || m.color.toUpperCase()))
        pressed(b, current?.id === m.id)
        grid.append(b)
      }
    }
    search.oninput = () => { query = search.value; populate(); panel.scrollTop = 0 }
    search.onkeydown = event => {
      if (event.key === 'Escape' && query) {
        event.preventDefault()
        event.stopPropagation()
        search.value = query = ''
        populate()
      }
    }
    filter.onchange = () => { group = filter.value; populate(); panel.scrollTop = 0 }
    populate()
    const head = el('div', '', 'finish-head')
    head.append(target, tabs, tools, summary)
    const actions = el('div', '', 'finish-actions')
    const save = button('导出方案 ' + scheme, () => {
      try {
        const output = catalog.exportProject(plans[scheme])
        if (source === 'preview') output.title = '单间试配'
        download(output)
      }
      catch (error) { notify(error.message) }
    }, 'primary')
    save.title = '导出含尺寸、线路和素材文件名的个人项目，请妥善保管。'
    actions.append(button('还原' + surfaces[surface], () => {
      for (const r of selected) plans[scheme][r.id][surface] = base[r.id][surface]
      render()
    }, 'muted'), save)
    panel.append(head, hints, grid, el('p', '屏幕试色仅供比较，请以实物为准。导出会包含户型、线路和素材文件名。'), actions)
  }

  function lines() {
    for (const [key, title] of Object.entries(kinds)) {
      const list = project.routes.filter(r => r.kind === key)
      if (!list.length) continue
      panel.append(el('h3', title))
      for (const line of list) {
        const b = button(line.name, () => { route = line.id === route ? null : line.id; render() }, 'line')
        b.dataset.route = line.id
        b.dataset.kind = key
        pressed(b, line.id === route)
        panel.append(b)
        if (route === line.id) {
          const info = el('section', '', 'detail')
          info.append(el('strong', getRoom(line.room).name), el('p', line.detail))
          for (const [i, point] of line.points.entries()) {
            const name = i === 0 ? '起点' : i === line.points.length - 1 ? '终点' : '转折'
            info.append(el('p', name + '　' + point.map(v => +v.toFixed(3)).join(' / ') + ' m'))
          }
          panel.append(info)
        }
      }
    }
    panel.append(el('p', project.routes.length ? '坐标按 X / 高度 / Z 排列。路径仅供查看。' : '当前项目没有录入线路。'))
  }

  function sheet() {
    const data = getRoom(room)
    panel.append(el('h3', '房间尺寸'), el('p', '宽 ' + data.width + ' m　进深 ' + data.depth + ' m'),
      el('p', '层高 ' + data.height + ' m　面积 ' + (data.width * data.depth).toFixed(2) + ' m²'))
    if (data.drawing) {
      const a = el('a', '打开本地图纸')
      a.href = '/assets/' + encodeURIComponent(data.drawing)
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      if (!/\.pdf$/i.test(data.drawing)) {
        const img = el('img')
        img.src = a.href
        img.alt = data.name + '图纸'
        a.prepend(img)
      }
      panel.append(a)
    }
    panel.append(button('进入 3D 实景', () => switchMode('real'), 'primary'))
  }

  function render() {
    const planar = mode === 'plan'
    const less = motion.matches || reduced
    const focused = document.activeElement?.dataset
    const scroll = panel.scrollTop
    document.body.classList.toggle('reduce', less)
    $('#title').textContent = room ? getRoom(room).name : '空间画布'
    $('#source').textContent = room ? '返回全屋 · Esc' : project.title
    $('#back').hidden = !room
    $('#rooms').value = room || ''
    $('#view').hidden = planar
    $('#plan').hidden = !planar
    $('#time').hidden = mode !== 'real'
    $('#schemes').hidden = mode !== 'real'
    $('#reduce').disabled = motion.matches
    pressed($('#reduce'), less)
    pressed($('#materials'), tool === 'finish')
    pressed($('#lines'), tool === 'lines')
    for (const b of all('[data-mode]')) pressed(b, b.dataset.mode === mode)
    for (const b of all('[data-light]')) pressed(b, b.dataset.light === lighting)
    for (const b of all('[data-scheme]')) pressed(b, b.dataset.scheme === scheme)
    $('.work').classList.toggle('open', !!tool)
    $('aside').inert = !tool
    const interior = mode === 'real' && !!room
    $('#quality').hidden = !interior
    $('#guide').hidden = source !== 'example' || interior
    $('#camera-detail').hidden = !interior
    $('#hint').textContent = interior ? '' : planar ? '点房间查看尺寸和图纸' : room ? '拖动环视 · 滚轮变焦 · Esc 返回' :
      route ? '拖动查看走向 · Esc 收起线路' : '点房间进入 · 拖动旋转 · 滚轮缩放'
    $('#heading').textContent = tool === 'finish' ? '材质搭配' : tool === 'lines' ? '水电追踪' : getRoom(room)?.name || ''
    panel.classList.toggle('finishing', tool === 'finish')
    panel.replaceChildren()
    if (tool === 'finish') finishes()
    if (tool === 'lines') lines()
    if (tool === 'sheet') sheet()
    panel.scrollTop = scroll
    for (const key of ['material', 'surface', 'route']) {
      if (focused?.[key]) panel.querySelector('[data-' + key + '="' + focused[key] + '"]')?.focus({ preventScroll: true })
    }
    if (planar) {
      scene?.pause(true)
      drawPlan($('#plan'), project, enter, room)
      return
    }
    if (!canRender) return switchMode('plan')
    if (!scene) {
      try {
        scene = createScene($('#view'), { ...project, materials: catalog.materials }, { onRoom: enter, onError: notify })
      } catch {
        canRender = false
        notify('当前浏览器无法启动三维视图，请检查 WebGL 2。平面仍可用。')
        return switchMode('plan')
      }
    }
    scene.pause(false)
    scene.update({ mode, room, lighting, finishes: plans[scheme], route, reduced: less, quality: $('#quality').value })
  }

  $('#rooms').add(new Option('全屋视角', ''))
  for (const r of rooms) $('#rooms').add(new Option(r.name, r.id))
  $('#rooms').onchange = e => enter(e.target.value)
  $('#quality').onchange = render
  $('#back').onclick = home
  $('#materials').onclick = () => show('finish')
  $('#lines').onclick = () => show('lines')
  $('#close').onclick = () => show('')
  $('#reduce').onclick = () => { reduced = !reduced; render() }
  for (const b of all('[data-mode]')) b.onclick = () => switchMode(b.dataset.mode)
  for (const b of all('[data-light]')) b.onclick = () => { lighting = b.dataset.light; render() }
  for (const b of all('[data-scheme]')) b.onclick = () => { scheme = b.dataset.scheme; render() }
  const picture = $('#picture')
  mountStudio({
    rooms, plans, materials: catalog.materials, signal: lifetime.signal,
    current: () => ({ room: room || scope, scheme, lighting, snapshot: mode === 'plan' ? null : () => scene.snapshot(),
      frame: mode === 'real' && room ? () => scene.frameSource() : null })
  })
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.repeat || e.isComposing || picture.open) return
    if (room) home()
    else if (tool) show('')
  }, { signal: lifetime.signal })
  motion.addEventListener('change', render, { signal: lifetime.signal })
  window.addEventListener('pagehide', e => { if (!e.persisted) scene?.dispose() }, { signal: lifetime.signal })
  $('#guide').hidden = source !== 'example'
  if (source === 'example') mountGuide(data => {
    const preset = rooms.find(r => r.kind === data.kind) || rooms[0]
    const preview = validateProject({
      version: 1, title: '单间预览 · 刷新前请导出',
      rooms: [{ ...data, id: 'room-1', x: 0, z: 0, finishes: { ...preset.finishes } }],
      materials: project.materials, routes: []
    })
    lifetime.abort()
    scene?.dispose()
    $('#start-guide')?.remove()
    $('#guide').onclick = null
    start({ project: preview, source: 'preview' })
  })
  document.body.dataset.source = source
  notify('')
  if (source === 'example') {
    const requested = new URLSearchParams(location.search).get('room')
    if (getRoom(requested)) return enter(requested)
  }
  render()
}

fetch('/api/project').then(r => {
  if (!r.ok) throw Error()
  return r.json()
}).then(start).catch(() => notify('空间加载失败，请运行 npm run check 检查本地数据。'))
