import { buildCatalog, imageUrl, matches } from './catalog.js'
import { drawPattern } from './pattern.js'
import { mountGuide } from './start.js'
import { mountStudio } from './studio.js'
import { validateProject } from './validate.js'
import { drawPlan } from './plan.js'
import { cabinetControls, cabinetFit, cabinetParts } from './cabinet.js'
import { defaults, follow, nextLayout, storage, validSun, validatePlans, workspaceKey } from './workspace.js'
import { drawCabinet, drawSun, stick, addSample } from './controls.js'
import { mountRecords } from './records.js'
import { solar } from './walk.js'
import { createScene } from './scene.js'

const $ = selector => document.querySelector(selector)
const all = selector => document.querySelectorAll(selector)
const surfaces = { floor: '地面', wall: '墙面', wood: '木饰面' }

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
let toast
function notify(text) {
  clearTimeout(toast)
  if (text) toast = setTimeout(() => { $('#status').textContent = '' }, 5600)
  $('#status').textContent = text
  $('#status').hidden = !text
}
function download(project) {
  const content = JSON.stringify(project, null, 2)
  if (new Blob([content]).size > 4 * 1024 * 1024) throw Error('导出超过 4 MB，请减少贴图。')
  validateProject(project)
  const a = el('a')
  a.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
  a.download = 'project.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

async function start({ project, source }) {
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
  let scene, canRender = true, studio, records, record
  let layout = {}, doors = {}, part = '', soft = true, walk = false, sun = { ...defaults }
  const signal = lifetime.signal
  const key = await workspaceKey(source, project)
  const db = storage(key)
  const personal = []
  const preset = {
    fabric: source === 'example' ? 'almond' : catalog.entries.find(m => m.code === '1001' && m.surface === 'wall')?.id,
    counter: catalog.entries.find(m => m.code === 'Sand Storm' && m.surface === 'wall')?.id
  }
  let issue, saveTimer, adHoc = false
  try {
    const saved = await db.load()
    if (saved) {
      const list = saved.samples
      validateProject({ ...project, materials: [...project.materials, ...list] })
      validatePlans(rooms, [...catalog.materials, ...list], saved.plans)
      for (const item of list) { catalog.register(item); personal.push(item) }
      Object.assign(plans, saved.plans)
      if (validSun(saved.sun)) sun = saved.sun
      if (saved.scheme === 'B') scheme = 'B'
      if (saved.lighting === 'night') lighting = 'night'
      layout = saved.layout ?? {}
      doors = saved.doors ?? {}
      soft = saved.soft !== false
    }
  } catch {
    adHoc = true
    issue = '本地方案暂不可用。旧记录未覆盖，请手动导出方案。'
  }
  function persist() {
    clearTimeout(saveTimer)
    if (adHoc) { notify(issue); return }
    db.save({ samples: personal, plans, scheme, lighting, sun, layout, doors, soft })
      .catch(() => notify('保存失败，请手动导出方案。'))
  }
  function choose(id, selected) {
    for (const r of selected) plans[scheme][r.id][part || surface] = id
    persist()
    render()
  }
  function toggle(id, action) {
    const data = getRoom(id)
    if (!cabinetControls(data).some(item => item.id === action)) return
    if (action === 'move' && !cabinetFit(data,layout[id])?.fits) return
    layout = { ...layout, [id]: nextLayout(layout[id] || {},action) }
    persist()
    render()
  }
  function pick({id, action, surface: key, door}) {
    if (door) {
      doors = { ...doors, [door]: !doors[door] }
      persist()
      render()
    } else if (action && tool !== 'finish') toggle(id, action)
    else if (key && mode === 'real') {
      records.hide()
      tool = 'finish'
      scope = id
      part = Object.hasOwn(cabinetParts(getRoom(id)), key) ? key : ''
      surface = part ? (['counter','fabric','back'].includes(part) ? 'wall' : 'wood') : key
      if (!Object.hasOwn(surfaces, surface)) surface = 'wood'
      group = query = ''
      panel.scrollTop = 0
      render()
    }
  }
  const getState = () => structuredClone({ mode, room, lighting, sun, plans, scheme, layout, doors, soft, view:scene?.view() })
  function state() {
    return { mode, room, lighting, sun, finishes:plans[scheme], layout, soft, doors, defaults:preset,
      record, route:record?.id, reduced: motion.matches || reduced, quality: $('#quality').value }
  }
  async function restore(data) {
    if (!data || (data.room && !getRoom(data.room)) || !['real','model'].includes(data.mode) ||
        !['A','B'].includes(data.scheme) || !validSun(data.sun) || !data.view) throw Error('无法恢复此机位。')
    validatePlans(rooms,catalog.materials,data.plans)
    records.hide()
    Object.assign(plans,data.plans)
    ;({mode, room, lighting, sun, scheme, layout, doors, soft} = data)
    scope = room || ''
    record = null
    tool = part = ''
    walk = false
    persist()
    render()
    scene.restoreView(data.view)
    await scene.ready()
  }
  let taking = Promise.resolve()
  function captureVariant({lighting: light, scheme: option, render: offline, signal: request}) {
    const run = async () => {
      request?.throwIfAborted()
      const original = getState()
      const pair = { ...original, scheme:option || scheme, lighting:light || lighting }
      if (light) pair.sun = { ...sun, enabled:false }
      try {
        scene.update({ ...state(), lighting:pair.lighting, sun:pair.sun, finishes:plans[pair.scheme], instant:true })
        await scene.ready()
        request?.throwIfAborted()
        const src = scene.snapshot()
        const payload = offline ? scene.frameSource()?.() : null
        return {src, state:pair, payload}
      } finally {
        if (!signal.aborted) scene.update({ ...state(), instant:true })
      }
    }
    const result = taking.then(run)
    taking = result.then(() => {}, () => {})
    return result
  }
  function forgetRoute() { record = route = null }
  function hideExtras() {
    $('#extras').hidden = true
    $('#more').setAttribute('aria-expanded', 'false')
  }
  function archive(tab) {
    hideExtras()
    tool = ''
    const owner = room
    if (tab === 'lines') { mode = 'model'; room = null; walk = false }
    records.show(tab, owner)
    render()
  }

  function enter(id) {
    records?.hide()
    forgetRoute()
    walk = false
    part = ''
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
    records.hide()
    forgetRoute()
    tool = part = ''
    mode = next
    if (mode === 'plan') room = null
    render()
  }
  function show(next) {
    records.hide()
    forgetRoute()
    tool = tool === next ? '' : next
    part = ''
    panel.scrollTop = 0
    if (tool === 'finish') {
      mode = 'real'
      scope = room || ''
    } else if (mode === 'plan') room = null
    render()
  }

  function finishes() {
    const target = el('select')
    target.setAttribute('aria-label', '应用范围')
    target.add(new Option('全屋同步', ''))
    for (const r of rooms) target.add(new Option('仅' + r.name, r.id))
    target.value = scope
    target.onchange = () => { scope = target.value; part = ''; render() }
    const parts = scope ? cabinetParts(getRoom(scope)) : {}
    if (!Object.hasOwn(parts, part)) part = ''
    const picker = el('select', '', 'part-picker')
    picker.setAttribute('aria-label','换材部位')
    picker.add(new Option('房间整体', ''))
    for (const [id, title] of Object.entries(parts)) picker.add(new Option(title, id))
    picker.value = part
    picker.onchange = () => {
      part = picker.value
      if (part) {
        surface = ['counter','fabric','back'].includes(part) ? 'wall' : 'wood'
        if (room === scope) scene.focus(part)
      }
      query = group = ''
      render()
    }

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
    const current = catalog.entries.find(m => selected.every(r =>
      follow(plans[scheme][r.id], part || surface, preset[part]) === m.id))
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
          choose(m.id, selected)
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
    head.append(target, tabs)
    if (Object.keys(parts).length) head.append(picker)
    head.append(tools, summary)
    const add = button('＋ 添加样板', () => addSample(surface, item => {
      validateProject({ ...project, materials:[...project.materials,...personal,item] })
      catalog.register(item)
      personal.push(item)
      scene?.register(item)
      query = group = ''
      choose(item.id, selected)
    }), 'add-sample')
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
    actions.append(button(part ? '恢复联动' : '还原' + surfaces[surface], () => {
      for (const r of selected) {
        if (part) delete plans[scheme][r.id][part]
        else plans[scheme][r.id][surface] = base[r.id][surface]
      }
      persist()
      render()
    }, 'muted part-reset'), save)
    panel.append(head, add, hints, grid, el('p', '导出含户型、选用的样板和项目线路，请妥善保管。'), actions)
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
    panel.append(button('图纸与记录', () => archive('files')), button('查看铺贴', () => archive('paving')))
    panel.append(button('进入 3D 实景', () => switchMode('real'), 'primary'))
  }

  function render() {
    studio?.activity()
    const planar = mode === 'plan'
    const hasCabinet = !!room && !!cabinetControls(getRoom(room)).length
    if (tool === 'cabinet' && !hasCabinet) tool = ''
    $('#local-tools').hidden = planar || !room
    $('#cabinet').hidden = !hasCabinet
    $('#stick').hidden = !walk || planar || !room
    $('#sun').hidden = mode !== 'real'
    $('#soft').hidden = $('#reset-view').hidden = planar
    $('#soft').textContent = soft ? '隐藏软装' : '显示软装'
    pressed($('#cabinet'), tool === 'cabinet')
    pressed($('#walk'), walk)
    pressed($('#sun'), tool === 'sun' || sun.enabled)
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
    pressed($('#lines'), !$('#records').hidden && $('#records').dataset.recordsTab === 'lines')
    for (const b of all('[data-mode]')) pressed(b, b.dataset.mode === mode)
    for (const b of all('[data-light]')) pressed(b, !sun.enabled && b.dataset.light === lighting)
    for (const b of all('[data-scheme]')) pressed(b, b.dataset.scheme === scheme)
    $('.work').classList.toggle('open', !!tool)
    $('aside').inert = !tool
    const interior = mode === 'real' && !!room
    $('#quality').hidden = !interior
    $('#guide').hidden = source !== 'example' || interior
    $('#camera-detail').hidden = !interior
    $('#hint').textContent = room && !planar ? 'WASD 移动　拖动环视' : planar ? '点房间查看尺寸和图纸' :
      route ? '拖动查看走向 · Esc 收起线路' : '点房间进入 · 拖动旋转 · 滚轮缩放'
    $('#heading').textContent = tool === 'finish' ? '材质搭配' : tool === 'cabinet' ? '门柜与收纳' : tool === 'sun' ? '日照与灯光' : getRoom(room)?.name || ''
    panel.classList.toggle('finishing', tool === 'finish')
    panel.replaceChildren()
    if (tool === 'finish') finishes()
    if (tool === 'cabinet') {
      const data = getRoom(room)
      drawCabinet(panel,data,layout[room] || {}, id => toggle(room,id), dims => {
        layout = { ...layout, [room]:{...layout[room],...dims, move:0,pet:0,empty:0,fold:1} }
        persist()
        render()
      }, () => scene.focus(Object.keys(cabinetParts(data))[0]))
    }
    if (tool === 'sun') drawSun(panel,sun,next => {
      sun = next
      lighting = !sun.enabled || solar(sun).day > .42 ? 'day' : 'night'
      pressed($('#sun'), true)
      for (const b of all('[data-light]')) pressed(b, !sun.enabled && b.dataset.light === lighting)
      scene?.update(state())
      studio?.activity()
      clearTimeout(saveTimer)
      saveTimer = setTimeout(persist,180)
    })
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
        scene = createScene($('#view'), { ...project, materials: catalog.materials }, { onRoom: enter, onError: notify,
          onPick:pick, onActivity:() => studio?.activity(),
          onWalk:id => { room = scope = id; part = ''; render() } })
      } catch {
        canRender = false
        notify('当前浏览器无法启动三维视图，请检查 WebGL 2。平面仍可用。')
        return switchMode('plan')
      }
    }
    scene.pause(false)
    scene.update(state())
  }

  $('#rooms').add(new Option('全屋视角', ''))
  for (const r of rooms) $('#rooms').add(new Option(r.name, r.id))
  $('#rooms').onchange = e => enter(e.target.value)
  $('#quality').onchange = render
  $('#back').onclick = home
  $('#materials').onclick = () => show('finish')
  $('#lines').onclick = () => archive('lines')
  $('#sun').onclick = () => show('sun')
  $('#cabinet').onclick = () => show('cabinet')
  $('#walk').onclick = () => { walk = !walk; render(); $('#view canvas')?.focus() }
  $('#more').onclick = () => {
    $('#extras').hidden = !$('#extras').hidden
    $('#more').setAttribute('aria-expanded', !$('#extras').hidden)
  }
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#extras,#more')) hideExtras() },{signal})
  $('#extras').onclick = hideExtras
  $('#files').onclick = () => archive('files')
  $('#paving').onclick = () => archive('paving')
  $('#history').onclick = () => { records.hide(); studio.history() }
  $('#soft').onclick = () => { soft = !soft; persist(); render() }
  $('#reset-view').onclick = () => scene?.reset()
  stick($('#stick'),(x,y) => scene?.joystick(x,y),signal)
  $('#close').onclick = () => show('')
  $('#reduce').onclick = () => { reduced = !reduced; render() }
  for (const b of all('[data-mode]')) b.onclick = () => switchMode(b.dataset.mode)
  for (const b of all('[data-light]')) b.onclick = () => { lighting = b.dataset.light; sun = {...sun,enabled:false}; persist(); render() }
  for (const b of all('[data-scheme]')) b.onclick = () => { scheme = b.dataset.scheme; persist(); render() }
  const picture = $('#picture')
  records = mountRecords({panel:$('#records'),project,source,key,signal,notify,close:render,
    focusRoute: selection => {
      record = selection
      route = selection?.id || null
      if (record) { room = null; mode = 'model'; tool = ''; walk = false }
      render()
    } })
  studio = mountStudio({
    rooms, plans, materials:catalog.materials, signal, key, notify, getState, restore, captureVariant, host:$('#view'),
    current: () => ({ room, scheme, lighting, snapshot: mode === 'plan' ? null : () => scene.snapshot(),
      frame: mode === 'real' ? () => scene.frameSource() : null })
  })
  signal.addEventListener('abort', () => {
    clearTimeout(saveTimer)
    records.dispose()
    db.close()
  },{once:true})
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.repeat || e.isComposing || picture.open) return
    if (document.querySelector('dialog[open]')) return
    if (!$('#extras').hidden) return hideExtras()
    if (!$('#records').hidden) { records.hide(); return }
    if (tool && tool !== 'sheet') show('')
    else if (room) home()
  }, { signal: lifetime.signal })
  motion.addEventListener('change', render, { signal: lifetime.signal })
  window.addEventListener('pagehide', e => { if (!e.persisted) scene?.dispose() }, { signal: lifetime.signal })
  $('#guide').hidden = source !== 'example'
  if (source === 'example') mountGuide(async data => {
    const preset = rooms.find(r => r.kind === data.kind) || rooms[0]
    const preview = validateProject({
      version: 1, title: '单间预览',
      rooms: [{ ...data, id: 'room-1', x: 0, z: 0, finishes: { ...preset.finishes } }],
      materials: project.materials, routes: []
    })
    lifetime.abort()
    scene?.dispose()
    $('#start-guide')?.remove()
    $('#guide').onclick = null
    await start({ project: preview, source: 'preview' })
  })
  document.body.dataset.source = source
  notify(issue || '')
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
