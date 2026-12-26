import { autoPicture, mountPhotos } from './photos.js'

const studies = { kitchen: '厨房', vanity: '盥洗台', lounge: '客厅' }
const surfaces = { wall: '墙面', wood: '木饰面', floor: '地面' }
const notices = {
  400: '当前画面数据不完整，请返回房间重新取景。',
  403: '请从本机服务给出的地址打开查看器，再试一次。',
  409: '本机正在出另一张图，请稍后重试。',
  413: '场景过大，请减少贴图或模型后重试。',
  503: '没有找到本机渲染器，请检查 Blender 的安装。',
  504: '渲染超过五分钟，任务已停止。请稍后重试。'
}

// Switching studies or closing the viewer cancels any in-flight local render.
export function mountStudio({ rooms, plans, materials, signal, current, key: projectKey,
  host, getState, captureVariant, restore, notify }) {
  const dialog = document.querySelector('#picture')
  const get = selector => dialog.querySelector(selector)
  const listen = (element, type, fn) => element.addEventListener(type, fn, { signal })
  const toolbar = get('.picture-head .tabs')
  function addTab(id, text) {
    const button = document.createElement('button')
    button.dataset.picture = id
    button.textContent = text
    toolbar.append(button)
    return button
  }
  const pairTab = addTab('pair', '对比')
  get('[data-picture="quick"]').after(pairTab)
  const historyTab = addTab('history', '记录')
  const grid = get('.picture-grid')
  const remember = document.createElement('button')
  remember.textContent = '存入记录'
  get('.capture-actions').prepend(remember)
  const autoLabel = document.createElement('label')
  autoLabel.className = 'photo-auto'
  const automatic = document.createElement('input')
  automatic.type = 'checkbox'
  autoLabel.append(automatic, '停稳后精渲')
  get('figcaption').prepend(autoLabel)
  const auto = autoPicture({ host, current, signal, dialog, requestImage, notify })
  const photos = mountPhotos({ dialog, rooms, key: projectKey, signal, restore, captureVariant, requestImage, notices })
  const image = get('img'), save = get('#save'), quick = get('[data-picture="quick"]')
  const room = get('#studio-room'), scheme = get('#studio-scheme'), light = get('#studio-light')
  const run = get('#studio-render'), compare = get('#studio-compare'), status = get('#studio-status')
  const refine = get('#frame-render'), flip = get('#frame-compare'), message = get('#frame-status')
  const modes = dialog.querySelectorAll('[data-picture]')
  const choices = dialog.querySelectorAll('[data-study]')
  let frozen, liveRow, renderedRow
  const byId = id => materials.find(m => m.id === id)
  const frames = new Map()
  room.replaceChildren(...rooms.map(r => new Option(r.name, r.id)))
  let capture, view, study, showOriginal, probe, job
  let frame, resultUrl, showLive, available, engineNote

  const key = () => [study, room.value, scheme.value, light.value].join('/')
  function values() {
    const finishes = plans[scheme.value][room.value]
    return Object.fromEntries(Object.keys(surfaces).map(k => [k, byId(finishes[k])?.color || '#ded8cd']))
  }

  function display(url, name, label) {
    image.alt = label
    get('#picture-caption').textContent = label
    get('#picture-fallback').hidden = true
    image.hidden = false
    save.hidden = false
    save.href = url
    save.download = name
    save.textContent = name.endsWith('.jpg') ? '保存 JPG' : '保存 PNG'
    if (image.getAttribute('src') !== url || (image.complete && !image.naturalWidth)) {
      image.classList.remove('loaded')
      image.src = url
    }
  }

  function preview() {
    for (const b of modes) b.setAttribute('aria-pressed', String(b.dataset.picture === view))
    get('#studio').hidden = view !== 'studio'
    dialog.dataset.view = view
    const inAlbum = view === 'history' || view === 'pair'
    grid.hidden = inAlbum
    if (inAlbum) {
      if (photos.active() !== view) {
        if (view === 'history') photos.history()
        else photos.compare('light', false, !!(available && frame))
      }
      return
    }
    photos.clear()
    const canRender = view === 'quick' && !!frame
    autoLabel.hidden = !canRender || !frozen?.room || !available
    automatic.disabled = !automatic.checked && !auto.capable()
    autoLabel.title = !auto.capable() ? '低配置设备或流畅档保留实时画面' : ''
    automatic.setAttribute('aria-description', autoLabel.title)
    remember.hidden = view !== 'quick'
    if (view === 'quick') {
      const row = resultUrl && !showLive ? renderedRow : liveRow
      remember.disabled = !!(row?.saved || row?.saving)
      remember.textContent = row?.saving ? '保存中…' : row?.saved ? '已存入记录' : '存入记录'
    }
    refine.hidden = !canRender || !available || !!resultUrl
    flip.hidden = !canRender || !resultUrl
    message.hidden = view !== 'quick'
    if (view === 'quick') {
      const final = resultUrl && !showLive
      flip.textContent = final ? '看实时画面' : '看精渲图'
      return final ? display(resultUrl, 'room-cycles.png', '当前机位 · Cycles 精渲')
        : display(capture, 'room-view.png', '当前机位 · 实时画面')
    }
    for (const b of choices) b.setAttribute('aria-pressed', String(b.dataset.study === study))
    const result = frames.get(key())
    compare.hidden = !result
    compare.textContent = showOriginal ? '查看方案图' : '查看内置样片'
    if (result && !showOriginal) {
      const label = [studies[study], room.selectedOptions[0].text, '方案 ' + scheme.value,
        light.value === 'day' ? '日景' : '夜景'].join(' · ')
      display(result, study + '-' + scheme.value + '-' + light.value + '.png', label)
    } else {
      display('/samples/' + study + '.jpg', study + '-sample.jpg', studies[study] + ' · 内置日景 · 固定示例配色')
    }
    const colors = values()
    get('#studio-palette').replaceChildren(...Object.entries(surfaces).map(([id, name]) => {
      const chip = document.createElement('span')
      const dot = document.createElement('i')
      dot.style.backgroundColor = colors[id]
      chip.append(dot, name)
      chip.title = name + ' ' + colors[id]
      chip.setAttribute('aria-label', chip.title)
      return chip
    }))
  }

  function pending(active, message = '') {
    run.textContent = active ? '取消渲染' : '用此配色渲染'
    run.classList.toggle('running', active)
    status.textContent = message
  }
  function stop(message) {
    job?.abort()
    job = null
    pending(false, message)
    framePending(false)
  }
  function change() {
    stop(job ? '选项已更改，上一张渲染已取消。' : '')
    showOriginal = false
    preview()
  }

  async function checkEngine() {
    const request = probe = new AbortController()
    const info = get('#studio-info')
    get('#studio-config').hidden = true
    info.textContent = '正在检查本机渲染器…'
    try {
      const response = await fetch('/api/studio', { signal: request.signal })
      if (!response.ok) throw Error()
      const { enabled } = await response.json()
      if (request.signal.aborted) return
      available = enabled
      get('#studio-config').hidden = !enabled
      engineNote = enabled ? '' : '本机精渲需安装 Blender 4.5，并用 npm run studio 启动。'
      info.textContent = enabled ? '' :
        '可直接保存内置样片。想换成自己的配色，请先导出方案，安装 Blender 4.5 后用 npm run studio 重启本机服务。'
    } catch {
      if (request.signal.aborted) return
      engineNote = info.textContent = '无法连接本机渲染器，请重新打开取景。'
    }
    if (frame) message.textContent = engineNote
    photos.setEngine(!!(available && frame))
    preview()
  }

  function framePending(active, text = '') {
    refine.textContent = active ? '取消精渲' : '精渲当前机位'
    refine.classList.toggle('running', active)
    message.textContent = text || (frame && engineNote) || ''
  }

  async function requestImage(url, payload, request) {
    const response = await fetch(url, {
      method: 'POST', signal: request.signal,
      headers: { 'Content-Type': 'application/json', 'X-Room-Render': '1' },
      body: JSON.stringify(payload)
    })
    if (!response.ok || response.headers.get('content-type') !== 'image/png') throw response.status
    return response.blob()
  }

  async function renderFrame() {
    if (job) return stop()
    if (!available || !frame) return
    const request = job = new AbortController()
    framePending(true, '正在准备场景…')
    try {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      if (request.signal.aborted) return
      let payload
      try { payload = await frame() }
      catch (error) {
        return framePending(false, error.message || '请返回房间重新取景。')
      }
      if (request.signal.aborted) return
      framePending(true, '本机精渲中，关闭窗口将取消。')
      const blob = await requestImage('/api/frame', payload, request)
      if (request.signal.aborted || !dialog.open) return
      resultUrl = URL.createObjectURL(blob)
      renderedRow = { state: frozen, image: blob, label: '当前机位 · 精渲' }
      showLive = false
      framePending(false)
      preview()
      flip.focus({ preventScroll: true })
      storeCurrent(renderedRow)
    } catch (error) {
      if (!request.signal.aborted) framePending(false, notices[error] || '精渲未完成，请检查本机 Blender 后重试。')
    } finally {
      if (job === request) job = null
    }
  }

  async function render() {
    if (job) return stop('已取消渲染。')
    const request = job = new AbortController()
    pending(true, '正在本机渲染，可能需要几分钟。切换设置或关闭窗口会取消任务。')
    try {
      const blob = await requestImage('/api/studio', { scene: study, light: light.value, ...values() }, request)
      if (request.signal.aborted || !dialog.open) return
      const id = key()
      if (frames.has(id)) {
        URL.revokeObjectURL(frames.get(id))
        frames.delete(id)
      }
      // Retain a pair so switching A/B or day/night can reuse the last render.
      if (frames.size >= 2) {
        const oldest = frames.keys().next().value
        URL.revokeObjectURL(frames.get(oldest))
        frames.delete(oldest)
      }
      frames.set(id, URL.createObjectURL(blob))
      showOriginal = false
      preview()
      pending(false, '渲染完成。仅暂存最近两张，关闭前请保存 PNG。')
    } catch (error) {
      if (!request.signal.aborted) pending(false, notices[error] || '本次渲染未完成，请检查本机渲染器后重试。')
    } finally {
      if (job === request) job = null
    }
  }

  async function storeCurrent(row) {
    if (!row || row.saved || row.saving) return
    row.saving = true
    remember.disabled = true
    remember.textContent = '保存中…'
    const issue = await photos.remember([row])
    row.saving = false
    row.saved = !issue
    if (dialog.open && view === 'quick' && row === (resultUrl && !showLive ? renderedRow : liveRow)) {
      remember.disabled = row.saved
      remember.textContent = row.saved ? '已存入记录' : '存入记录'
      if (!row.saved) message.textContent = issue
    }
  }
  function reset() {
    photos.clear()
    engineNote = ''
    available = false
    stop()
    probe?.abort()
    if (resultUrl) URL.revokeObjectURL(resultUrl)
    resultUrl = frame = null
    for (const url of frames.values()) URL.revokeObjectURL(url)
    frames.clear()
    image.removeAttribute('src')
    save.removeAttribute('href')
    capture = frozen = liveRow = renderedRow = null
    showLive = false
  }

  function open(initial) {
    if (dialog.open || signal.aborted) return
    reset()
    const completed = auto.result()
    auto.cancel()
    const state = current()
    room.value = state.room || rooms[0].id
    scheme.value = state.scheme
    light.value = state.lighting
    try {
      capture = state.snapshot?.()
      frame = state.frame?.()
      if (capture) {
        frozen = getState()
        liveRow = { state: frozen, image: capture, label: '当前机位 · 实时' }
        if (completed && frame) {
          resultUrl = URL.createObjectURL(completed)
          renderedRow = { state: frozen, image: completed, label: '当前机位 · 精渲' }
        }
      }
    } catch { capture = frame = null }
    quick.disabled = !capture
    quick.title = capture ? '' : '请先进入三维视图'
    pairTab.disabled = !capture || !captureVariant || (!frame && frozen?.mode !== 'real')
    pairTab.title = pairTab.disabled ? '请先进入 3D 实景' : ''
    view = initial || (capture ? 'quick' : 'studio')
    study = 'kitchen'
    change()
    dialog.showModal()
    dialog.scrollTop = 0
    checkEngine()
  }
  listen(document.querySelector('#snapshot'), 'click', () => open())
  listen(automatic, 'change', () => {
    auto.set(automatic.checked)
    message.textContent = automatic.checked ? '返回房间后，停稳约 3 秒开始精渲。' : ''
  })
  listen(remember, 'click', () => storeCurrent(resultUrl && !showLive ? renderedRow : liveRow))
  for (const b of modes) listen(b, 'click', () => {
    if (view === b.dataset.picture) return
    view = b.dataset.picture
    change()
  })
  for (const b of choices) listen(b, 'click', () => {
    if (study === b.dataset.study) return
    study = b.dataset.study
    change()
  })
  for (const input of [room, scheme, light]) listen(input, 'change', change)
  listen(run, 'click', render)
  listen(refine, 'click', renderFrame)
  listen(flip, 'click', () => { showLive = !showLive; preview() })
  listen(compare, 'click', () => {
    showOriginal = !showOriginal
    if (!job) status.textContent = ''
    preview()
  })
  listen(image, 'load', () => image.classList.add('loaded'))
  listen(image, 'error', () => {
    if (!dialog.open || !image.hasAttribute('src')) return
    get('#picture-fallback').hidden = false
    image.hidden = save.hidden = true
  })
  listen(get('#cancel'), 'click', () => dialog.close())
  listen(dialog, 'close', () => {
    if (!dialog.open) { reset(); auto.activity() }
  })
  listen(window, 'pagehide', () => { if (dialog.open) dialog.close() })
  function dispose() {
    reset()
    auto.dispose()
    photos.dispose()
    for (const control of [pairTab, historyTab, remember, autoLabel]) control.remove()
  }
  signal.addEventListener('abort', dispose, { once: true })
  return { activity: auto.activity, history: () => open('history'), dispose }
}
