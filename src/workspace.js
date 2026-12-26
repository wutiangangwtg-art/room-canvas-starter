export const parts = ['desk', 'drawer', 'back', 'base', 'upper', 'counter', 'fabric']
export const defaults = { date: '2026-09-22', latitude: 35, hour: 11, north: 0, lamps: true, enabled: false }
export function validSun(data) {
  return data && typeof data.lamps === 'boolean' && typeof data.enabled === 'boolean' &&
    /^20\d\d-\d\d-\d\d$/.test(data.date) && Number.isFinite(Date.parse(data.date)) &&
    new Date(data.date).toISOString().slice(0,10) === data.date &&
    [['latitude',-90,90],['north',0,360],['hour',0,24]].every(([k,min,max]) =>
      Number.isFinite(data[k]) && data[k] >= min && data[k] <= max)
}
export function follow(finishes, key, fallback) {
  if (finishes[key]) return finishes[key]
  if (key === 'drawer') return finishes.desk || finishes.wood
  if (key === 'back') return finishes.wall
  if (key === 'fabric' || key === 'counter') return fallback
  return finishes.wood
}
export function nextLayout(previous, id) {
  const s = { ...previous, [id]: previous[id] ? 0 : 1 }
  if (['slide','door','fold'].includes(id)) s.hide = 0
  if (s[id]) {
    if (['rack','pet','empty'].includes(id)) {
      for (const k of ['rack','pet','empty','move','filter','shelf']) s[k] = +(k === id)
      s.fold = +!s.rack
      s.door = +!s.pet
    }
    if (id === 'move') Object.assign(s, { pet: 0, empty: 0, fold: 1 })
    if (id === 'filter' || id === 'shelf') Object.assign(s, { rack: 1, pet: 0, empty: 0, door: 1 })
  } else {
    if (id === 'rack' || id === 'door') s.filter = s.shelf = 0
    if (id === 'fold') s.move = s.pet = 0
  }
  return s
}

export async function workspaceKey(source, project) {
  const bytes = new TextEncoder().encode(JSON.stringify(project))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return 'room-canvas:2:' + source + ':' + Array.from(digest, n => n.toString(16).padStart(2, '0')).join('')
}

// Browser-local only. The project file is never overwritten.
export function storage(key) {
  const db = new Promise((resolve, reject) => {
    const request = indexedDB.open('room-canvas-plans-v2', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('projects')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
  async function transaction(method, value) {
    const database = await db
    return new Promise((resolve, reject) => {
      const tx = database.transaction('projects', method === 'get' ? 'readonly' : 'readwrite')
      const store = tx.objectStore('projects')
      const request = method === 'get' ? store.get(key) : store.put(value, key)
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = tx.onerror = () => reject(tx.error)
    })
  }
  return { load: () => transaction('get'), save: data => transaction('put', data),
    close: () => db.then(conn => conn.close(), () => {}) }
}

export function validatePlans(rooms, items, plans) {
  const map = new Map(items.map(m => [m.id, m.surface]))
  for (const plan of [plans?.A, plans?.B]) for (const r of rooms) {
    const row = plan?.[r.id]
    if (!row || !['floor', 'wall', 'wood'].every(k => map.get(row[k]) === k) ||
      !Object.keys(row).every(k => ['floor', 'wall', 'wood'].includes(k) || (parts.includes(k) && map.has(row[k])))) {
      throw Error('该方案引用了缺失的房间或样板，已保留当前搭配。')
    }
  }
}

export async function textureFile(file) {
  if (!file?.size) return
  if (file.size > 16 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error('请选择 16 MB 以内的 JPG、PNG 或 WebP。')
  const bitmap = await createImageBitmap(file)
  try {
    const cvs = document.createElement('canvas')
    for (const edge of [768, 512, 384]) {
      const size = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
      cvs.width = Math.max(1, Math.round(size * bitmap.width))
      cvs.height = Math.max(1, Math.round(size * bitmap.height))
      cvs.getContext('2d').drawImage(bitmap, 0, 0, cvs.width, cvs.height)
      const url = cvs.toDataURL('image/jpeg', .86)
      if (url.length <= 320000) return url
    }
    throw Error('贴图过大，请缩小后再试。')
  } finally { bitmap.close() }
}
