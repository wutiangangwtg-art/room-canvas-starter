// Browser-local images and camera state. The key is supplied by the project,
// never inferred from a room name or a user's file path.
const limit = 24
const storeName = 'photos'

export function pictureBlob(value) {
  if (value instanceof Blob && value.type === 'image/png') return value
  const prefix = 'data:image/png;base64,'
  if (typeof value !== 'string' || !value.startsWith(prefix)) throw Error('无法保存此画面。')
  const data = value.slice(prefix.length)
  if (!data) throw Error('画面为空。')
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(data) : Uint8Array.from(atob(data), c => c.charCodeAt(0))
  return new Blob([bytes], { type: 'image/png' })
}

export function archive(project) {
  let opening
  function open() {
    if (!opening) opening = new Promise((resolve, reject) => {
      if (!project) throw Error('当前项目无法存入记录。')
      const request = indexedDB.open('room-canvas-shots', 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(storeName, { keyPath: 'id', autoIncrement: true })
        store.createIndex('project', 'project')
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); opening = null }
        resolve(db)
      }
    }).catch(error => { opening = null; throw error })
    return opening
  }
  async function transaction(mode, work) {
    const database = await open()
    return new Promise((resolve, reject) => {
      const tx = database.transaction(storeName, mode)
      const store = tx.objectStore(storeName)
      const keys = store.index('project')
      let result
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(tx.error || Error('记录未保存。'))
      work(store, keys, data => { result = data }, reject)
    })
  }
  return {
    list: () => transaction('readonly', (_, index, done) => {
      const rows = index.getAll(project)
      rows.onsuccess = () => done(rows.result.reverse())
    }),
    add: entries => {
      const time = Date.now()
      const pair = entries.length === 2 ? crypto.randomUUID() : null
      const rows = entries.map(({ image, label, state, short }, side) =>
        ({ project, label, pair, side, short, state: structuredClone(state), time, image: pictureBlob(image) }))
      return transaction('readwrite', (store, index, done, reject) => {
        const count = index.count(project)
        count.onsuccess = () => {
          if (count.result + rows.length > limit) return reject(Error('已达 24 张上限，请先清理旧记录。'))
          for (const row of rows) store.add(row)
          done(true)
        }
      })
    },
    remove: id => transaction('readwrite', (store, _, done) => {
      const record = store.get(id)
      record.onsuccess = () => {
        if (record.result?.project !== project) return done(false)
        store.delete(id)
        done(true)
      }
    }),
    close() {
      opening?.then(db => db.close(), () => {})
      opening = null
    }
  }
}

export function canRefine({ hardwareConcurrency: cores, deviceMemory: memory }, tier) {
  return tier !== 'eco' && !(cores <= 4 || memory <= 4)
}

// Every change invalidates both the pending timer and any decoded frame.
// Aborting fetch also notifies the local server to stop its renderer.
export function afterRest({ eligible, render, present, clear, delay = 3300, failed }) {
  let timer, request
  function cancel() {
    clearTimeout(timer)
    request?.abort()
    request = null
    clear()
  }
  function activity() {
    cancel()
    if (!eligible(false)) return
    timer = setTimeout(async () => {
      if (!eligible()) return
      const job = request = new AbortController()
      try {
        const result = await render(job)
        if (result && !job.signal.aborted && eligible()) present(result)
      } catch {
        if (!job.signal.aborted) failed?.()
      } finally {
        if (job === request) request = null
      }
    }, delay)
  }
  return { cancel, activity }
}

export function autoPicture({ host, current, signal, dialog, requestImage, notify }) {
  let image, url, result, enabled = false
  const status = document.createElement('span')
  status.className = 'photo-computing'
  status.setAttribute('role', 'status')
  status.hidden = true
  host.append(status)
  const capable = () => canRefine(navigator, host.querySelector('canvas')?.dataset.quality)
  const pointers = new Set()
  function eligible(checkTier = true) {
    if (!enabled || signal.aborted || document.hidden || dialog.open || pointers.size ||
      document.querySelector('dialog[open]') || !host.clientWidth || !host.clientHeight || (checkTier && !capable())) return false
    const state = current()
    return !!state.room && !!state.frame
  }
  const idle = afterRest({
    eligible,
    render: async job => {
      const frame = current().frame?.()
      if (!frame) return
      status.textContent = '正在精渲'
      status.hidden = false
      const payload = await frame()
      if (job.signal.aborted || !payload || payload.quality === 'eco') {
        status.hidden = true
        return
      }
      const blob = await requestImage('/api/frame', payload, job)
      if (job.signal.aborted) return
      const src = URL.createObjectURL(blob)
      const photo = new Image()
      photo.alt = ''
      photo.className = 'photo-refined'
      photo.src = src
      try { await photo.decode() } catch (error) { URL.revokeObjectURL(src); throw error }
      if (job.signal.aborted || !eligible()) {
        URL.revokeObjectURL(src)
        status.hidden = true
        return
      }
      return { blob, src, photo }
    },
    present(data) {
      status.hidden = true
      result = data.blob
      image = data.photo
      url = data.src
      host.append(image)
      requestAnimationFrame(() => data.photo.classList.add('visible'))
    },
    clear() {
      status.hidden = true
      if (url) URL.revokeObjectURL(url)
      image?.remove()
      image = url = result = null
    },
    failed() {
      status.hidden = true
      notify('停稳精渲未完成，已保留实时画面。')
    }
  })
  host.addEventListener('pointerdown', event => {
    pointers.add(event.pointerId)
    idle.cancel()
  }, { signal, capture: true })
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, event => {
      if (pointers.delete(event.pointerId)) idle.activity()
    }, { signal, capture: true })
  }
  host.addEventListener('wheel', idle.activity, { signal, capture: true, passive: true })
  document.addEventListener('visibilitychange', () => { pointers.clear(); idle.activity() }, { signal })
  window.addEventListener('blur', () => { pointers.clear(); idle.cancel() }, { signal })
  window.addEventListener('focus', idle.activity, { signal })
  window.addEventListener('pagehide', idle.cancel, { signal })
  const size = new ResizeObserver(idle.activity)
  size.observe(host)
  return {
    ...idle,
    capable,
    result: () => result,
    set(value) { enabled = value; idle.activity() },
    dispose() {
      enabled = false
      idle.cancel()
      size.disconnect()
      status.remove()
    }
  }
}

export function variants(mode) {
  return mode === 'light'
    ? [{ lighting: 'day', label: '白天' }, { lighting: 'night', label: '夜晚' }]
    : [{ scheme: 'A', label: '方案 A' }, { scheme: 'B', label: '方案 B' }]
}

// Resolve both images serially, keeping at most one Cycles payload in memory.
// A cancelled pair never reaches the gallery as an incomplete comparison.
export async function createPair({ mode, render, captureVariant, requestImage, request, progress }) {
  const pair = []
  for (const { label, ...variant } of variants(mode)) {
    request.signal.throwIfAborted()
    progress?.(label, pair.length + 1)
    const { state, src, payload } = await captureVariant({ ...variant, render, signal: request.signal })
    request.signal.throwIfAborted()
    if (render && !payload) throw Error('当前视角不支持双图精渲。')
    const image = render ? await requestImage('/api/frame', payload, request) : pictureBlob(src)
    request.signal.throwIfAborted()
    pair.push({ image, state: structuredClone(state), label })
  }
  return pair
}

function element(tag, text, cls) {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (text) el.textContent = text
  return el
}

function button(text, action) {
  const el = element('button', text)
  el.type = 'button'
  el.onclick = action
  return el
}

function download(text, src, name) {
  const link = element('a', text)
  link.href = src
  link.download = name + '.png'
  return link
}

function splitView(pair, urls) {
  const stage = element('div', '', 'photo-split')
  const input = element('input')
  input.setAttribute('aria-label', '拖动对比两张图')
  input.type = 'range'
  input.min = 0
  input.max = 100
  input.value = 50
  const update = () => {
    stage.style.setProperty('--split', input.value + '%')
    input.setAttribute('aria-valuetext', pair[0].label + ' ' + input.value + '%，' +
      pair[1].label + ' ' + (100 - Number(input.value)) + '%')
  }
  input.oninput = update
  pair.forEach(({ label }, i) => {
    const image = new Image()
    image.src = urls[i]
    image.alt = label
    stage.append(image, element('span', label))
  })
  const divider = element('i')
  divider.setAttribute('aria-hidden', 'true')
  stage.append(divider, input)
  update()
  return stage
}

const storageIssue = error => error.message?.startsWith('已达') ? error.message :
  '未写入记录，请检查浏览器存储空间或直接下载图片。'

export function mountPhotos({ dialog, key, rooms, captureVariant, restore, requestImage, notices, signal }) {
  const records = archive(key)
  const page = element('section', '', 'photo-page')
  page.hidden = true
  dialog.append(page)
  const urls = []
  let engine = false
  const src = blob => {
    const url = URL.createObjectURL(blob)
    urls.push(url)
    return url
  }
  let task, active, lastPair, epoch = 0, pending = Promise.resolve()
  const labelFor = item => {
    const room = rooms.find(r => r.id === item.state.room)
    const { lighting, scheme } = item.state
    return [room?.name || '全屋', scheme && '方案 ' + scheme, lighting === 'night' ? '夜晚' : '白天',
      item.label.split(' · ').pop()].filter(Boolean).join(' · ')
  }
  async function remember(items, feedback, action) {
    if (action) action.disabled = true
    try {
      await records.add(items.map(item => ({ ...item, label: labelFor(item) })))
      if (feedback) feedback.textContent = items.length === 2 ? '两张图已存入记录' : '已存入记录'
      if (action) action.textContent = '已存入记录'
    } catch (error) {
      if (feedback) feedback.textContent = storageIssue(error)
      if (action) action.disabled = false
      return storageIssue(error)
    }
  }
  function clear() {
    epoch++
    task?.abort()
    task = null
    active = lastPair = null
    for (const url of urls) URL.revokeObjectURL(url)
    urls.length = 0
    page.replaceChildren()
    page.hidden = true
  }
  function compare(mode, render, available = engine) {
    engine = available
    const previous = lastPair?.mode === mode ? lastPair : null
    clear()
    lastPair = previous
    active = 'pair'
    const generation = epoch
    const request = task = new AbortController()
    const controls = element('div', '', 'photo-nav')
    const tabs = element('div', '', 'tabs')
    for (const [id, label] of [['light', '昼夜'], ['plans', 'A / B']]) {
      const choose = button(label, () => { if (mode !== id) compare(id, false) })
      choose.setAttribute('aria-pressed', String(id === mode))
      tabs.append(choose)
    }
    const message = element('p')
    message.setAttribute('role', 'status')
    const footer = element('div', '', 'photo-actions')
    const images = element('section', '', 'photo-preview')
    if (previous) {
      images.append(splitView(previous.pair, previous.pair.map(item => src(item.image))))
    } else {
      const placeholder = new Image()
      placeholder.src = dialog.querySelector('.picture-image img').src
      placeholder.alt = ''
      images.append(placeholder)
    }
    const enhance = button('精渲两张', () => compare(mode, true))
    enhance.className = 'photo-enhance'
    enhance.hidden = !available || render
    const cancel = button('取消精渲', () => compare(mode, false))
    cancel.hidden = !render
    controls.append(tabs, message, enhance, cancel)
    page.append(controls, images, footer)
    page.hidden = false
    const progress = (label, n) => { message.textContent = (render ? '精渲' : '取景') + ' · ' + label + ' ' + n + ' / 2' }
    message.textContent = '准备画面…'
    const capture = () => createPair({ mode, render, captureVariant, requestImage, request, progress })
    const job = pending.then(capture)
    pending = job.then(() => {}, () => {})
    job.then(async pair => {
      if (generation !== epoch || signal.aborted) return
      task = null
      cancel.hidden = true
      message.textContent = ''
      for (const url of urls) URL.revokeObjectURL(url)
      urls.length = 0
      const imagesSrc = pair.map(p => src(p.image))
      images.replaceChildren(splitView(pair, imagesSrc))
      lastPair = { mode, pair }
      const items = pair.map(p => ({ ...p, short: p.label, label: p.label + (render ? ' · 精渲' : ' · 实时') }))
      const save = button('存入记录', () => remember(items, message, save))
      footer.append(download('保存' + pair[0].label, imagesSrc[0], 'room-' + mode + '-1'), save,
        download('保存' + pair[1].label, imagesSrc[1], 'room-' + mode + '-2'))
      if (render) await remember(items, message, save)
    }).catch(error => {
      if (generation !== epoch || signal.aborted) return
      task = null
      message.textContent = notices[error] || error.message || '对比未完成。'
      cancel.hidden = true
      footer.append(button('重试', () => compare(mode, render)))
      if (render) footer.append(button('返回实时对比', () => compare(mode, false)))
    })
  }
  async function history() {
    clear()
    active = 'history'
    const generation = epoch
    const status = element('p', '读取中…', 'photo-count')
    status.setAttribute('role', 'status')
    const grid = element('section', '', 'photo-history')
    page.hidden = false
    page.append(status, grid)
    let list
    try { list = await records.list() } catch {
      status.textContent = '无法读取记录，请检查浏览器是否允许本地存储。'
      return
    }
    if (generation !== epoch || signal.aborted) return
    if (!list.length) {
      status.textContent = '还没有出图记录。取景时点「存入记录」即可保留机位和搭配。'
      return
    }
    status.textContent = '本机浏览器 · ' + list.length + ' / ' + limit
    const entries = list.filter(item => item.image instanceof Blob && item.image.type === 'image/png')
    const links = new Map(entries.map(item => [item.id, src(item.image)]))
    for (const item of entries) {
      const url = links.get(item.id)
      const card = element('article')
      const thumb = new Image()
      thumb.loading = 'lazy'
      thumb.src = url
      thumb.alt = item.label
      const open = button('', () => {
        grid.hidden = true
        status.hidden = true
        const preview = element('section', '', 'photo-detail')
        const actions = element('div', '', 'photo-actions')
        const notice = element('p')
        notice.setAttribute('role', 'status')
        const image = new Image()
        image.src = url
        image.alt = item.label
        function back() {
          preview.remove()
          grid.hidden = status.hidden = false
          open.focus()
        }
        const recover = button('恢复机位与方案', async () => {
          if (recover.dataset.confirm !== 'yes') {
            recover.dataset.confirm = 'yes'
            recover.textContent = '确认恢复'
            notice.textContent = '将替换当前机位和搭配。'
            return
          }
          recover.disabled = true
          try {
            await restore(structuredClone(item.state))
            if (generation === epoch) dialog.close()
          } catch (error) {
            recover.disabled = false
            notice.textContent = error.message || '无法恢复，项目可能已变更。'
          }
        })
        const remove = button('删除', async () => {
          if (remove.dataset.confirm !== 'yes') {
            remove.dataset.confirm = 'yes'
            remove.textContent = '确认删除'
            return
          }
          try {
            await records.remove(item.id)
            if (generation === epoch) history()
          } catch { notice.textContent = '删除失败，请重试。' }
        })
        actions.append(button('返回列表', back))
        const pair = item.pair && entries.filter(row => row.pair === item.pair).sort((a,b) => a.side - b.side)
        if (pair?.length === 2) {
          const toggle = button('同组对比', () => {
            const active = !image.hidden
            image.hidden = active
            toggle.textContent = active ? '看单张' : '同组对比'
            if (active) {
              image.after(splitView(pair.map(item => ({ label: item.short })), pair.map(item => links.get(item.id))))
            } else preview.querySelector('.photo-split')?.remove()
            recover.hidden = remove.hidden = single.hidden = active
          })
          actions.append(toggle)
        }
        const single = download('保存 PNG', url, 'room-view')
        actions.append(single, recover, remove)
        preview.append(image, actions, notice)
        page.append(preview)
        recover.focus({ preventScroll: true })
      })
      open.append(thumb)
      card.append(open, element('strong', item.label), element('time', new Date(item.time).toLocaleString('zh-CN')))
      grid.append(card)
    }
  }
  return {
    clear, compare, history, remember,
    setEngine(value) {
      engine = value
      const button = page.querySelector('.photo-enhance')
      if (button) button.hidden = !engine
    },
    active: () => active,
    dispose() { clear(); page.remove(); records.close() }
  }
}
