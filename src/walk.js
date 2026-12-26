import { apertures } from './openings.js'

const clamp = (n, a, b) => Math.max(a, Math.min(n, b))
const radians = Math.PI / 180
// Declination for a representative year. Hour is local solar time, without timezone or geolocation.
export function solar({ date, hour, latitude, north }) {
  const ordinal = 1 + (Date.parse(date + 'T12:00:00Z') - Date.parse(date.slice(0, 4) + '-01-01T12:00:00Z')) / 86400000
  const dec = radians * 23.44 * Math.sin(2 * Math.PI * (ordinal - 80) / 365.25)
  const lat = latitude * radians, h = (hour - 12) * 15 * radians, angle = north * radians
  const east = -Math.cos(dec) * Math.sin(h)
  const south = Math.sin(lat) * Math.cos(dec) * Math.cos(h) - Math.cos(lat) * Math.sin(dec)
  const up = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(h)
  return { day: clamp((up + .065) / .32, 0, 1), altitude: Math.asin(clamp(up, -1, 1)) / radians,
    vector: [east * Math.cos(angle) - south * Math.sin(angle), Math.max(.06, up), south * Math.cos(angle) + east * Math.sin(angle)] }
}

export function paths(rooms) {
  const doors = apertures(rooms).filter(p => p.to && p.kind !== 'window')
  const near = (p, x, z, reach, pad) => {
    const across = p.vertical ? z - p.z : x - p.x
    return Math.abs(p.vertical ? x - p.x : z - p.z) <= reach && across >= pad && across <= p.width - pad
  }
  // Only aligned gaps on both rooms allow a crossing. Slide along the other axis on contact.
  function move(start, dx, dz, blocked = () => false) {
    const point = { ...start }
    const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .035))
    for (let i = 0; i < count; i++) for (const axis of ['x', 'z']) {
      const x = point.x + (axis === 'x' ? dx / count : 0), z = point.z + (axis === 'z' ? dz / count : 0)
      const r = rooms.find(a => x >= a.x && x < a.x + a.width && z >= a.z && z < a.z + a.depth)
      if (!r) continue
      const edge = Math.min(x - r.x, r.x + r.width - x, z - r.z, r.z + r.depth - z)
      if (edge < .092 || point.id !== r.id) {
        const opening = doors.some(p => [p.from, p.to].includes(r.id) && [p.from, p.to].includes(point.id) && near(p, x, z, .095, .09))
        if (!opening) continue
      }
      if (!blocked(r.id, x, z, point)) Object.assign(point, { id: r.id, x, z })
    }
    return point
  }
  return { move, doors, nearby: (p, x, z) => near(p, x, z, .96, -.28) }
}

export function walkInput(listen, step, enabled) {
  const keys = new Set()
  let sx = 0, sy = 0, frame = 0, last = 0, tapped = false
  const active = () => keys.size || sx || sy
  function clear() {
    keys.clear()
    sx = sy = 0
    cancelAnimationFrame(frame)
    frame = 0
  }
  const editing = () => document.hidden || document.querySelector('dialog[open]') ||
    document.activeElement?.matches('input,select,textarea,[contenteditable=true]')
  function advance(dt) {
    const x = sx + keys.has('KeyD') - keys.has('KeyA'), z = sy + keys.has('KeyS') - keys.has('KeyW')
    const distance = dt * 1.52 / Math.max(1, Math.hypot(x, z))
    step(x * distance, z * distance)
    tapped = false
  }
  function tick(now) {
    frame = 0
    if (editing() || !enabled()) return clear()
    advance(clamp((now - last) / 1000, .001, .075))
    last = now
    if (active()) frame = requestAnimationFrame(tick)
  }
  function run() {
    if (!frame && active()) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  listen(window, 'keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || editing() || !enabled() ||
        !/^Key[WASD]$/.test(e.code) || e.defaultPrevented) return
    e.preventDefault()
    if (e.repeat) return
    keys.add(e.code)
    tapped = true
    run()
  })
  listen(window, 'keyup', e => {
    if (keys.has(e.code) && tapped && !editing() && enabled()) advance(1 / 60)
    keys.delete(e.code)
    if (!active()) clear()
  })
  listen(window, 'blur', clear)
  listen(document, 'visibilitychange', clear)
  return { clear, joystick(x, y) { sx = x; sy = y; run() } }
}
