import { library } from './library.js'

// Only these public image names are served. Private textures keep their own namespace.
export const scans = new Map(library.filter(m => m.pattern.startsWith('scan-'))
  .map(m => [m.pattern, '/textures/' + m.pattern.slice(5) + '.jpg']))
export const patterns = ['plain', 'oak', 'stone', 'veneer', 'travertine', 'marble',
  'terrazzo', 'ribbed', 'kitkat', 'slab', 'mosaic', ...scans.keys()]

export function imageUrl(item) {
  if (item.swatch) return item.swatch
  return item.texture ? '/assets/' + encodeURIComponent(item.texture) : scans.get(item.pattern)
}

const fold = value => value.normalize('NFKC').toLowerCase().replace(/[\s._/#-]/gu, '')
const aliases = { 'Sherwin-Williams': '宣伟 sw', 'Benjamin Moore': '本杰明摩尔 本杰明摩尔漆 bm',
  '佐敦': 'jotun', '可丽芙 CLEAF': '可丽夫', '菲德莱 PFLEIDERER': '菲德勒' }

export function matches(item, query) {
  const values = [item.name, item.english, item.code, item.brand, aliases[item.brand],
    item.basis, item.color, item.group, item.method, item.id]
  const haystack = fold(values.filter(Boolean).join(' '))
  return query.trim().split(/\s+/).every(word => haystack.includes(fold(word)))
}

export function buildCatalog(project) {
  const original = new Map(project.materials.map(m => [m.id, m]))
  const palette = new Map(original)
  const entries = []
  const linked = new Set()
  for (const data of library) {
    for (const surface of data.surfaces) {
      const prefix = 'lib-' + data.id + '-' + surface
      let id = prefix, suffix = 0
      const { name, color, pattern } = data
      const fullName = [name, data.brand, data.code !== name && data.code].filter(Boolean).join(' · ')
      // An existing private ID must never be silently rebound to a public swatch.
      while (palette.has(id)) {
        const old = palette.get(id)
        if (!old.texture && !old.swatch && !old.repeat && !old.roughness && old.surface === surface && old.pattern === pattern &&
            old.color === color && old.name === fullName) break
        id = prefix + '-' + ++suffix
      }
      if (!palette.has(id)) palette.set(id, { id, name: fullName, color, surface, pattern })
      linked.add(id)
      entries.push({ ...data, id, surface })
    }
  }
  for (const m of original.values()) {
    if (!linked.has(m.id)) entries.push({ ...m, group: '项目材质' })
  }
  const materialsList = [...palette.values()]
  function register(item) {
    if (palette.has(item.id)) throw Error('样板 ID 重复。')
    palette.set(item.id, item)
    materialsList.push(item)
    entries.unshift({ ...item, group: '我的样板' })
  }
  function exportProject(finishes) {
    const rooms = project.rooms.map(r => ({ ...r, finishes: { ...finishes[r.id] } }))
    const active = new Set(rooms.flatMap(r => Object.values(r.finishes)))
    const materials = [...palette.values()].filter(m => original.has(m.id) || active.has(m.id))
    if (materials.length > 256) throw Error('项目材质超过 256 款，请先整理未用的材质再导出。')
    return { ...project, rooms, materials }
  }
  return { entries, materials: materialsList, register, exportProject }
}
