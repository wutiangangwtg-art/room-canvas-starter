import { cabinetParts, applyCabinet } from './cabinet.js'
import { paths, solar, walkInput } from './walk.js'
import { follow } from './workspace.js'
import { indoorOptics } from './optics.js'
import { captureFrame } from './frame.js'
import { adaptiveQuality, accumulation, pixelRatio, sampleOffset } from './progressive.js'
import { interior, fittedCeiling } from './interior.js'
import { roomLighting, contactPass, roomDaylight } from './lighting.js'
import * as THREE from 'three'
import { furnish } from './furnish.js'
import { addFixtures } from './fixtures.js'
import { edges, connectedAreas } from './openings.js'
import { addWindow, skyline, studyBlind } from './window.js'
import { createSurfaces } from './surfaces.js'

const { clamp, lerp, smoothstep } = THREE.MathUtils
const routeColors = { water: 0x2684b5, power: 0xc15f35, light: 0xaa7513, network: 0x7255a8 }
const axes = ['floor', 'wall', 'wood']
const up = new THREE.Vector3(0, 1, 0)
const plain = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.87 })

function buildRoom(data, surfaces, palette, contact, windows) {
  const { width: w, depth: d, height: h } = data
  const root = new THREE.Group()
  root.position.set(data.x, 0, data.z)
  const trim = plain(0xf7f3eb)
  const materials = Object.fromEntries(axes.map(key => [key, surfaces.create(key)]))

  const boards = {}
  for (const part of Object.keys(cabinetParts(data))) {
    const mat = surfaces.create('wood')
    mat.userData.part = part
    materials[part] = boards[part] = mat
  }
  const doors = []
  function place(parent, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  function box(parent, mat, x, y, z, width, height, depth) {
    return place(parent, new THREE.BoxGeometry(width, height, depth), mat, x, y, z)
  }

  box(root, plain(0xc0bcb6), w / 2, -0.07, d / 2, w, 0.13, d)
  const floor = place(root, new THREE.PlaneGeometry(w, d), materials.floor, w / 2, 0, d / 2)
  floor.rotation.x = -Math.PI / 2
  // Ground UVs stay on a common metre grid across room boundaries.
  const uv = floor.geometry.attributes.uv
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (data.x + uv.getX(i) * w) / 2, (data.z + (1 - uv.getY(i)) * d) / 2)
  }

  const ceiling = place(root, new THREE.PlaneGeometry(w, d), trim, w / 2, h, d / 2)
  ceiling.rotation.x = Math.PI / 2
  ceiling.visible = false
  const walls = new THREE.Group()
  const front = new THREE.Group()
  const details = new THREE.Group()
  root.add(walls, front, details)
  const t = Math.min(0.055, w / 12, d / 12)
  const frame = data.openings?.length ? plain(0x504a41) : null
  const panes = []
  let skies
  let shadeBalcony
  for (const { side, length, vertical, inward, gaps } of edges(data)) {
    const parent = side === 'bottom' ? front : walls
    const at = inward > 0 ? 0 : vertical ? w : d
    function strip(group, mat, start, end, y, height, thickness = t, offset = t / 2) {
      if (end - start < 1e-6) return
      const a = at + inward * offset, b = (start + end) / 2
      const mesh = vertical ? box(group, mat, a, y, b, thickness, height, end - start)
        : box(group, mat, b, y, a, end - start, height, thickness)
      mesh.userData.noCast = true
      if (mat === materials.wall) {
        if (side === 'left' && (group === details && height === h ||
            !data.openings?.length && fittedCeiling(data) && data.kind !== 'bath')) {
          mesh.userData.backing = true
        }
        // Continuous UVs across the lintel, jambs and sill, all in metres.
        const uv = mesh.geometry.attributes.uv
        const points = mesh.geometry.attributes.position
        const scaleY = group === details ? 1 : h
        for (let i = 0; i < uv.count; i++) {
          const along = b + (vertical ? points.getZ(i) : points.getX(i))
          uv.setXY(i, along / 1.8, (points.getY(i) + y) * scaleY / 1.8)
        }
      }
    }
    function solid(a, b) {
      strip(parent, materials.wall, a, b, .5, 1)
      if (data.kind !== 'bath') strip(root, trim, Math.max(t, a), Math.min(length - t, b), .038, .076, .012, t * 1.1)
    }
    let cursor = vertical ? 0 : t
    for (const { start, width, kind } of gaps) {
      solid(cursor, start)
      const end = start + width
      cursor = end
      if (kind === 'passage') continue
      if (kind === 'door') {
        const top = Math.min(2.16, h * .88)
        strip(details, materials.wall, start, end, (h + top) / 2, h - top)
        const leaf = new THREE.Group()
        const origin = vertical ? [at, 0, start] : [start, 0, at]
        details.add(leaf)
        doors.push({ leaf, vertical, x: origin[0] + data.x, z: origin[2] + data.z, width, inside: inward })
        strip(leaf, frame, start, end, top / 2, top)
        strip(leaf, materials.wood, start + .022, end - .022, top / 2, top - .04, .018, t)
        strip(leaf, frame, end - width * .24, end - width * .09, top * .45, .023, .045, t + .028)
        leaf.position.set(...origin)
        for (const child of leaf.children) child.position.sub(leaf.position)
      } else if (data.kind === 'balcony' && side === 'left') {
        strip(details, materials.wall, start, end, h / 2, h)
        shadeBalcony = addWindow(details, data, t)
      } else if (side === 'left' && fittedCeiling(data) && data.kind !== 'bath') {
        // The existing curtain and skyline assembly sits in front of this backing.
        strip(details, materials.wall, start, end, h / 2, h)
        strip(root, trim, start, end, .07, .14)
      } else {
        const low = Math.min(h * .44, data.kind === 'bath' ? 1.24 : .99)
        const high = h * .85
        strip(parent, materials.wall, start, end, low / (2 * h), low / h)
        strip(details, materials.wall, start, end, (h + high) / 2, h - high)
        // Reuse the same day/night skyline as the original floor-to-ceiling window.
        if (!skies) {
          const seed = Math.round(1000 * (d + w))
          skies = [skyline(true, seed, data.kind === 'bath'), skyline(false, seed, data.kind === 'bath')]
        }
        const night = new THREE.MeshBasicMaterial({ map: skies[0], toneMapped: false })
        const day = new THREE.MeshBasicMaterial({ map: skies[1], toneMapped: false, transparent: true, depthWrite: false })
        night.userData.sky = 'night'
        day.userData.sky = 'day'
        panes.push(day)
        strip(details, night, start, end, (low + high) / 2, high - low, .016)
        strip(details, day, start, end, (low + high) / 2, high - low, .018)
        for (const a of [start, start + width / 2 - .014, end - .028]) {
          strip(details, frame, a, a + .028, (low + high) / 2, high - low)
        }
        for (const y of [low, high]) strip(details, frame, start, end, y, .034, t + .01)
        strip(details, trim, start - .01, end + .01, low - .023, .026, t + .055, t)
        if (data.kind === 'work' && side === 'right' && width > .45) {
          studyBlind(details, w - t - .038, start + width / 2, width, low, high)
        }
      }
    }
    solid(cursor, vertical ? d : w - t)
  }
  const furniture = new THREE.Group()
  root.add(furniture)
  const setup = furnish(furniture, data, materials.wood, boards)
  const wallMounted = addFixtures(furniture, data, materials.wood, boards)
  const fittings = interior(data, t, materials.wood)
  root.add(fittings.group)
  const adjust = roomLighting(data, root, setup?.scale ?? 0, contact, windows)
  const meshes = [], soft = []
  root.traverse(obj => {
    if (obj.userData.soft) soft.push(obj)
    if (!obj.isMesh) return
    obj.castShadow = !obj.userData.noCast && obj !== ceiling && obj !== floor &&
      obj.material !== materials.wall && obj.material !== trim
    obj.receiveShadow = true
    meshes.push([obj, obj.material])
  })
  const marker = document.createElement('button')
  marker.type = 'button'
  marker.className = 'room-marker'
  marker.dataset.room = data.id
  marker.textContent = data.name
  Object.assign(marker.style, { position: 'absolute', transform: 'translate(-50%, -50%)' })
  const center = new THREE.Vector3(data.x + w / 2, 0.5, data.z + d / 2)

  function section(progress, day, real, softVisible, lamps) {
    adjust(day, smoothstep(progress, 0.6, 1), softVisible, lamps)
    setup?.light(day, lamps)
    if (setup?.detail) setup.detail.visible = progress > .94
    fittings.group.visible = real && progress > 0.94
    if (fittings.group.visible) fittings.update(day, lamps)
    details.visible = progress > .94
    if (wallMounted) wallMounted.visible = details.visible
    if (details.visible) {
      shadeBalcony?.(day)
      for (const pane of panes) pane.opacity = day
    }
    const sill = Math.min(0.68, h * 0.38)
    walls.scale.y = lerp(sill, h, smoothstep(progress, 0.6, 0.94))
    front.scale.y = lerp(sill, h, smoothstep(progress, 0.94, 1))
    ceiling.visible = progress > 0.97
  }
  function shade(grey) {
    for (const [mesh, material] of meshes) {
      mesh.material = grey ? (mesh === floor ? palette.slab : palette.clay) : material
    }
  }
  return { data, key: windows.key, keyBase: windows.key.clone(), furniture, doors, soft, root, materials, meshes, marker, center, section, shade, scale: setup?.scale }
}

function makeRoute(route, radius) {
  const group = new THREE.Group()
  const points = route.points.map(p => new THREE.Vector3(...p))
  const sphere = new THREE.SphereGeometry(1, 16, 10)
  const tube = new THREE.CylinderGeometry(1, 1, 1, 12)
  // Two depth-independent passes keep the run legible behind furniture.
  for (const outline of [true, false]) {
    const width = radius * (outline ? 1.65 : 1)
    const material = new THREE.MeshBasicMaterial({
      color: outline ? 0xffffff : routeColors[route.kind], depthTest: false, depthWrite: false,
      transparent: true, toneMapped: false
    })
    function put(shape, point) {
      const mesh = new THREE.Mesh(shape, material)
      mesh.renderOrder = outline ? 100 : 101
      mesh.position.copy(point)
      group.add(mesh)
      return mesh
    }
    points.forEach((point, i) => {
      const end = i === 0 || i === points.length - 1
      put(sphere, point).scale.setScalar(end ? radius * 2 + width : width)
      if (!i) return
      const diff = point.clone().sub(points[i - 1])
      const length = diff.length()
      if (length === 0) return
      const run = put(tube, point.clone().lerp(points[i - 1], 0.5))
      run.scale.set(width, length, width)
      run.quaternion.setFromUnitVectors(up, diff.normalize())
    })
  }
  return group
}

function fit(rooms) {
  const bounds = new THREE.Box3()
  for (const { x, z, width, depth, height } of rooms) {
    bounds.expandByPoint(new THREE.Vector3(x, 0, z))
    bounds.expandByPoint(new THREE.Vector3(x + width, height, z + depth))
  }
  const center = bounds.getCenter(new THREE.Vector3())
  center.y = 0.58
  const size = bounds.getSize(new THREE.Vector3())
  return { center, size, extent: Math.max(size.length(), 2) }
}

export function createScene(host, project, { onRoom = () => {}, onError = () => {}, onPick = () => {}, onWalk = () => {}, onActivity = () => {} } = {}) {
  const scene = new THREE.Scene()
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  const canvas = renderer.domElement
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' })
  canvas.tabIndex = 0
  canvas.setAttribute('aria-label', '三维空间，拖动旋转，滚轮缩放，方向键调整视角')
  host.append(canvas)
  const handlers = new AbortController()
  const listen = (element, type, fn) => element.addEventListener(type, fn, { signal: handlers.signal, passive: false })

  let disposed = false
  let frame = 0
  let timer = 0, refinement = 0, settle = 0
  let lastMotion = 0, fastUntil = 0, paused = false
  const quality = adaptiveQuality(navigator, renderer.extensions.has('EXT_color_buffer_float'))
  const history = accumulation(renderer)
  function interrupt() {
    clearTimeout(timer)
    cancelAnimationFrame(refinement)
    history.reset()
  }
  function redraw() {
    interrupt()
    if (!disposed && !paused && !frame) frame = requestAnimationFrame(tick)
  }
  const map = paths(project.rooms)
  const surfaces = createSurfaces(project.materials, redraw, onError)
  const palette = { slab: plain(0xd0d5da), clay: plain(0xe4e7e8) }
  const { center, size, extent } = fit(project.rooms)
  const contact = contactPass(renderer)
  const areas = connectedAreas(project.rooms)
  const opening = roomDaylight(project.rooms, areas)
  const rooms = project.rooms.map(room => buildRoom(room, surfaces, palette, contact.uniforms, opening(room)))
  // Translucent glass, decorative washes and sheers must not occlude the depth pass.
  const transparent = rooms.flatMap(r => r.meshes.filter(([, mat]) => mat.transparent).map(([mesh]) => mesh))
  const optics = indoorOptics(renderer, rooms, contact.uniforms)
  for (const room of rooms) {
    for (const d of room.doors) {
      d.opening = map.doors.find(p => p.kind === 'door' && p.vertical === d.vertical &&
        Math.abs(p.x - d.x) < 1e-6 && Math.abs(p.z - d.z) < 1e-6 && Math.abs(p.width - d.width) < 1e-6)
      if (d.opening) d.opening.amount = 0
    }
  }
  const lookup = new Map(rooms.map(room => [room.data.id, room]))
  const hits = new Map()
  for (const room of rooms) {
    scene.add(room.root)
    for (const [mesh] of room.meshes) hits.set(mesh, room.data.id)
    host.append(room.marker)
    listen(room.marker, 'click', () => onRoom(room.data.id))
  }
  const routes = new Map()
  const receiver = new THREE.Mesh(new THREE.PlaneGeometry(extent * 4, extent * 4), new THREE.ShadowMaterial({ opacity: 0.16 }))
  receiver.position.set(center.x, -0.14, center.z)
  receiver.rotation.x = -Math.PI / 2
  receiver.receiveShadow = true
  scene.add(receiver)

  const sky = new THREE.HemisphereLight(0xfffdfb, 0xe9ddd0)
  const sun = new THREE.DirectionalLight()
  sun.target.position.copy(center)
  const overhead = new THREE.Vector3(-1, .60, .61)
  const direction = new THREE.Vector3()
  sun.position.copy(center).addScaledVector(overhead, extent)
  sun.castShadow = true
  const s = extent * 0.63
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.1, far: extent * 3 })
  sun.shadow.camera.updateProjectionMatrix()
  const shadowSize = quality.get().name === 'eco' ? 1024 : 1536
  sun.shadow.mapSize.set(shadowSize, shadowSize)
  sun.shadow.bias = -0.00018
  sun.shadow.normalBias = 0.009
  sun.shadow.radius = 3.8
  const lamp = new THREE.PointLight(0xffdfb8, 0)
  const reading = new THREE.PointLight(0xffc48a, 0, 3.8, 1.6)
  scene.add(sky, sun, sun.target, lamp, reading)
  const day = new THREE.Color(0xf3f2ef)
  const night = new THREE.Color(0x343b48)
  const warm = new THREE.Color(0xffd5a1)
  const neutral = new THREE.Color(0xffeed3)
  scene.background = day.clone()

  let state = { mode: 'real', lighting: 'day', finishes: {}, reduced: false, route: null, room: null, quality: 'auto' }
  let initialized = false
  let active = null
  let target = null
  let travel = 0
  let light = 1
  let movement = null
  let relight = null
  const orbit = project.rooms.some(r => r.openings?.length)
    ? { yaw: .3, tilt: .99, zoom: 1.07 }
    : { yaw: .5, tilt: .83, zoom: 1 }
  const interior = { yaw: 0, tilt: 0, zoom: .96 }
  const ortho = new THREE.OrthographicCamera()
  const lens = new THREE.PerspectiveCamera()
  let camera = ortho
  let width = 1
  let height = 1
  let walked = null
  let lastPaint = 0
  let layoutMotion = false
  let customSun = null
  const taking = () => document.querySelector('dialog[open]')
  const allowed = () => !!active && !movement && !paused && !disposed && !taking()
  function passage(p) {
    if (p.kind !== 'door') return false
    return state.doors?.[p.from + '/' + p.to] || (walked && map.nearby(p, walked.x, walked.z))
  }
  function doorName(p) { return p.from + '/' + p.to }
  function openAreas() {
    const group = new Set(areas.get(active.data.id))
    for (const id of group) for (const p of map.doors) {
      if (!p.amount || (id !== p.from && id !== p.to)) continue
      for (const linked of areas.get(id === p.from ? p.to : p.from)) group.add(linked)
    }
    return group
  }
  function defaultEye(r) {
    if (r.kind === 'entry') return { id: r.id, x:r.x+r.width/2, y:Math.min(1.14,r.height*.46), z:r.z+Math.min(.30,r.depth*.18) }
    const offset = { work: .12, lounge: .10, bath: .105 }[r.kind] ?? .23
    const level = { lounge: 1.04, work: 1.23, bath: 1.115 }[r.kind] ?? 1.17
    return { id: r.id, x: r.x + r.width / 2, y: Math.min(level, r.height * .46),
      z: r.z + r.depth - Math.min(offset, r.depth * .18) }
  }
  function collides(id, x, z, initial) {
    const room = lookup.get(id)
    return room.blocks?.some(box => {
      const inside = (px, pz) => px >= box.min.x && px <= box.max.x && pz >= box.min.z && pz <= box.max.z
      return inside(x, z) && !inside(initial.x, initial.z)
    })
  }
  function obstacles(room) {
    room.furniture.updateWorldMatrix(true, true)
    room.blocks = []
    room.furniture.traverseVisible(m => {
      if (!m.isMesh || m.isInstancedMesh || m.material.transparent) return
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
      const box = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)
      if (box.max.y < .28 || box.min.y > 1.20 || box.max.y - box.min.y < .025 ||
          Math.max(box.max.x - box.min.x, box.max.z - box.min.z) < .19) return
      room.blocks.push(box.expandByScalar(.065))
    })
  }
  const walk = walkInput(listen, (dx, dz) => {
    if (!allowed()) return
    const s = Math.sin(interior.yaw), c = Math.cos(interior.yaw)
    const from = walked || defaultEye(active.data)
    if (!active.blocks) obstacles(active)
    const point = map.move(from, dx * c + dz * s, dz * c - dx * s, collides)
    const changed = point.id !== active.data.id
    const next = lookup.get(point.id)
    point.y = Math.min(point.y, next.data.height * .78)
    walked = point
    if (changed) {
      active = target = next
      state.room = point.id
      onWalk(point.id)
    }
    interactive()
  }, allowed)
  function view() {
    return { room: target?.data.id ?? null, walked: walked && { ...walked }, interior: { ...interior }, orbit: { ...orbit } }
  }
  function restoreView(saved) {
    const room = lookup.get(saved?.room) ?? null
    if (!saved || room !== target) return
    aim(room, true)
    for (const [obj, src, lo, hi, z0, z1] of [[interior, saved.interior, -1.32, 1.32, .83, 2.35], [orbit, saved.orbit, .31, 1.49, .52, 3.2]]) {
      if (src && [src.yaw, src.tilt, src.zoom].every(Number.isFinite))
        Object.assign(obj, { yaw: src.yaw % (Math.PI * 2), tilt: clamp(src.tilt, lo, hi), zoom: clamp(src.zoom, z0, z1) })
    }
    const eye = saved.walked, r = room?.data
    if (r && eye && [eye.x, eye.y, eye.z].every(Number.isFinite) && eye.x >= r.x && eye.x <= r.x+r.width &&
        eye.z >= r.z && eye.z <= r.z + r.depth) walked = { id: r.id, x: eye.x, z: eye.z, y: clamp(eye.y,.15, r.height - .12) }
    redraw()
  }
  function focus(part) {
    if (!active || movement) return
    const r = active.data
    const eye = defaultEye(r)
    const bounds = new THREE.Box3()
    active.root.updateWorldMatrix(true, true)
    for (const [mesh, mat] of active.meshes) {
      if (mat.userData.part === part) bounds.expandByObject(mesh)
    }
    if (bounds.isEmpty()) return
    const at = bounds.getCenter(new THREE.Vector3())
    const vector = at.clone().sub(new THREE.Vector3(eye.x, eye.y, eye.z))
    walked = null
    Object.assign(interior, { yaw: Math.atan2(-vector.x, -vector.z),
      tilt: clamp(-Math.atan2(vector.y, Math.hypot(vector.z, vector.x)) - .13, -.9, .9), zoom: 1.25 })
    interactive()
  }
  function animateLayout(dt, snap) {
    let more = false
    function reach(current, target, rate) {
      const step = rate * dt
      if (snap || Math.abs(target - current) <= step) return target
      more = true
      return current + Math.sign(target - current) * step
    }
    for (const p of map.doors) if (p.kind === 'door') p.amount = reach(p.amount, passage(p) ? 1 : 0, 2.65)
    for (const room of rooms) {
      for (const { leaf, opening, vertical } of room.doors) if (opening) {
        const angle = smoothstep(opening.amount, 0, 1) * Math.PI / 2
        leaf.rotation.y = (vertical ? 1 : -1) * opening.inward * angle
      }
      if (!room.dirty) continue
      const dest = state.layout?.[room.data.id] || {}
      const now = room.pose ??= {}
      let pending = false
      for (const key of new Set([...Object.keys(now), ...Object.keys(dest)])) {
        if (['width', 'height', 'depth'].includes(key)) {
          if (key in dest) now[key] = dest[key]
          else delete now[key]
        } else {
          now[key] = reach(now[key] || 0, dest[key] || 0, key === 'move' ? .38 : 1.52)
          pending ||= now[key] !== (dest[key] || 0)
        }
      }
      room.dirty = pending
      applyCabinet(room.root, room.data, now)
      room.blocks = null
    }
    return more
  }

  function aim(next, instant) {
    walk.clear()
    if (next || instant) walked = null
    target = next
    if (instant) {
      active = next
      travel = next ? 1 : 0
      movement = null
    } else {
      if (!active || travel === 0) active = next
      const to = active && active === next ? 1 : 0
      movement = travel === to ? null : {
        from: travel, to, start: performance.now(), duration: 850 * Math.abs(travel - to)
      }
    }
    if (active === next && next) Object.assign(interior, { yaw: next.data.kind === 'entry' ? Math.PI : 0, tilt: 0, zoom: .96 })
  }

  function update(patch) {
    if (disposed) return
    const before = state
    state = { ...before, ...patch }
    const instant = !initialized || state.reduced || !!patch.instant
    customSun = state.sun?.enabled ? solar(state.sun) : null
    for (const room of rooms) {
      if (!initialized || state.mode !== before.mode) room.shade(state.mode === 'model')
      const data = room.data
      if (customSun) room.key.fromArray(customSun.vector)
      else room.key.copy(room.keyBase)
      if (!initialized || before.layout?.[data.id] !== state.layout?.[data.id]) room.dirty = true
      if (!initialized || before.soft !== state.soft) {
        for (const node of room.soft) node.visible = state.soft !== false
        room.blocks = null
      }
      const selection = state.finishes?.[data.id] || data.finishes
      for (const key of Object.keys(room.materials)) {
        const id = follow(selection, key, state.defaults?.[key] ?? selection.wood)
        surfaces.select(room.materials[key], id, !instant)
      }
    }
    const route = state.record || project.routes.find(r => r.id === state.route)
    for (const [id, layer] of routes) if (layer.userData.record !== route) {
      scene.remove(layer)
      layer.traverse(m => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose() } })
      routes.delete(id)
    }
    if (route && !routes.has(route.id)) {
      const layer = makeRoute(route, extent * 0.0026)
      layer.userData.record = route
      scene.add(layer)
      routes.set(route.id, layer)
    }
    for (const [id, layer] of routes) layer.visible = id === route?.id
    const next = route ? null : lookup.get(state.room) || null
    if (!initialized || next !== target || (movement && instant)) aim(next, instant)
    const sunlight = customSun?.day ?? (state.lighting === 'day' ? 1 : 0)
    if (instant) {
      light = sunlight
      relight = null
    } else if (before.lighting !== state.lighting || before.sun !== state.sun) {
      relight = { from: light, to: sunlight, start: performance.now(), duration: 420 }
    }
    if (instant) animateLayout(0, true)
    initialized = true
    redraw()
  }

  function placeCamera() {
    const aspect = width / height
    const c = Math.abs(Math.cos(orbit.yaw))
    const s = Math.abs(Math.sin(orbit.yaw))
    const across = (size.x * c + size.z * s) / aspect
    const depth = (size.x * s + size.z * c) * Math.sin(orbit.tilt) + Math.min(size.y, 1.8) * Math.cos(orbit.tilt)
    const half = Math.max(across, depth) * 0.59 / orbit.zoom
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(-orbit.tilt, orbit.yaw, 0, 'YXZ'))
    if (!active || travel < 0.002) {
      camera = ortho
      Object.assign(camera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half, near: 0.01, far: extent * 5 })
      camera.quaternion.copy(rotation)
      camera.position.set(0, 0, extent * 2).applyQuaternion(rotation).add(center)
    } else {
      camera = lens
      const r = active.data
      const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(-interior.tilt, interior.yaw, 0, 'YXZ'))
      const distance = r.depth * 0.59
      const offset = { work: .12, lounge: .10, bath: .105 }[r.kind] ?? .23
      const point = walked || defaultEye(r)
      const eye = new THREE.Vector3(point.x, point.y, point.z)
      const focus = new THREE.Vector3(0, 0, -distance).applyQuaternion(look).add(eye)
      // Keep the top of the shower and high books visible in wide viewports.
      const showerDistance = Math.max(.5, r.depth - offset - .63)
      const minimum = r.kind === 'bath' ? clamp(1.92 * Math.atan(1 / showerDistance), 1.535, 1.67)
        : { work: 1.12, lounge: 1.18 }[r.kind] ?? 1.08
      const field = clamp(2 * Math.atan(.62 * r.width / (aspect * distance)), minimum, 1.67) / interior.zoom
      const span = half * Math.pow(distance * Math.tan(field / 2) / half, travel)
      // A dolly zoom joins the parallel projection to the eye-level lens.
      const angle = field * travel
      const range = span / Math.tan(angle / 2)
      camera.quaternion.slerpQuaternions(rotation, look, travel)
      camera.position.set(0, 0, range).applyQuaternion(camera.quaternion)
      camera.position.add(center.clone().lerp(focus, smoothstep(travel, 0, 0.88)))
      camera.fov = THREE.MathUtils.radToDeg(angle)
      camera.aspect = aspect
      camera.near = Math.max(0.022, range - extent * 2)
      camera.far = range + extent * 3
    }
    camera.updateProjectionMatrix()
    if (camera === lens) {
      // Keep verticals straight on entry. Shift the lens rather than tipping it.
      const shift = { work: -.08, bath: -.075, lounge: -.24 }[active.data.kind] ?? -.235
      lens.projectionMatrix.elements[9] = shift * travel
      lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert()
    }
    camera.updateMatrixWorld()
  }

  function illuminate(sample, tier, moving) {
    scene.background.copy(night).lerp(day, light)
    const blend = smoothstep(travel, 0.55, 1)
    const spot = active && state.mode === 'real' ? smoothstep(travel, .70, 1) : 0
    const ambient = lerp(.38, 1.06, light)
    sky.intensity = lerp(lerp(.60, 1.44, light), lerp(ambient, lerp(.43, .73, light), spot), blend)
    sun.color.copy(warm).lerp(neutral, light)
    sun.intensity = lerp(.24 * (1 - spot), lerp(1.85, 4.95, blend) + 1.45 * spot, light)
    sun.shadow.autoUpdate = sun.intensity > 0 || !sun.shadow.map
    const span = lerp(s, active ? Math.min(s, Math.max(active.data.width, active.data.depth) * 1.05) : s, spot)
    sun.target.position.copy(center)
    if (active) sun.target.position.lerp(active.center, spot)
    direction.copy(overhead).lerp(active?.key ?? overhead, spot)
    if (customSun) direction.fromArray(customSun.vector)
    direction.x += sample.u
    direction.z += sample.v
    sun.position.copy(sun.target.position).addScaledVector(direction, extent)
    sun.shadow.radius = lerp(5, 3.6, spot)
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span })
    sun.shadow.camera.updateProjectionMatrix()
    optics.update(active, light, spot, tier.name, moving)
    lamp.intensity = 0
    reading.intensity = 0
    if (state.sun?.lamps === false && state.mode === 'real') {
      sky.intensity *= .32 + .68 * light
    } else if (active) {
      const room = active.data
      lamp.position.copy(active.center)
      lamp.position.y = room.height - .91
      lamp.intensity = lerp(1.14 + .13 * spot, .105 * (1 - spot), light) * blend
      if (state.soft !== false && room.kind === 'lounge' && active.scale && state.mode === 'real') {
        const k = active.scale
        reading.position.set(room.x + room.width / 2 + 1.58 * k, 1.395 * k, room.z + .12 + .53 * k)
        reading.intensity = 1.46 * (1 - light) * blend
      }
    }
  }

  function paint(now, capture = false) {
    const value = t => lerp(t.from, t.to, smoothstep(now, t.start, t.start + t.duration))
    if (movement) {
      travel = value(movement)
      if (travel === movement.to) {
        movement = null
        if (!travel) {
          active = null
          if (target) aim(target, false)
        }
      }
    }
    if (relight) {
      light = value(relight)
      if (light === relight.to) relight = null
    }
    const blending = surfaces.advance(now, state.reduced || capture)
    layoutMotion = animateLayout(clamp((now-lastPaint)/1000, .001, .1), state.reduced || capture)
    lastPaint = now
    const moving = !capture && !!(layoutMotion || blending || movement || relight || pointers.size || now < fastUntil)
    const tier = quality.get(state.mode === 'real' && active ? state.quality : 'auto')
    const indoors = state.mode === 'real' && active && travel === 1
    const ratio = pixelRatio(width, height, window.devicePixelRatio,
      moving ? tier.motion : tier.still, renderer.capabilities.maxTextureSize)
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setDrawingBufferSize(width, height, ratio)
    }
    if (!indoors) history.release()
    canvas.dataset.quality = tier.name
    canvas.dataset.samples = '0'
    placeCamera()
    const occupied = []
    const inside = active && openAreas()
    for (const room of rooms) {
      const linked = inside?.has(room.data.id)
      room.root.visible = linked || travel < 0.98
      room.section(room === active ? travel : linked ? smoothstep(travel, .92, .99) : 0, light, state.mode === 'real', state.soft !== false, state.sun?.lamps !== false)
      let hidden = !!active || routes.has(state.route)
      if (!hidden) {
        const pos = room.center.clone().project(camera)
        const x = (pos.x + 1) * width / 2, y = (1 - pos.y) * height / 2
        const half = Math.min(width * .2, 13 + room.data.name.length * 7)
        room.marker.style.left = x + 'px'
        room.marker.style.top = y + 'px'
        hidden = x < half || x > width - half || y < 16 || y > height - 16 ||
          occupied.some(p => Math.abs(p.x - x) < p.half + half + 4 && Math.abs(p.y - y) < 34)
        if (!hidden) occupied.push({ x, y, half })
      }
      room.marker.hidden = hidden
      room.marker.style.display = hidden ? 'none' : ''
    }
    // Always return the camera to its exact, unjittered projection for export.
    function draw(index) {
      const sample = sampleOffset(index)
      if (index) {
        camera.projectionMatrix.elements[8] += 2 * sample.x / canvas.width
        camera.projectionMatrix.elements[9] += 2 * sample.y / canvas.height
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      }
      try {
        illuminate(sample, tier, moving)
        contact.uniforms.rcSample.value.set(sample.u, sample.v, sample.phase)
        contact.prepare(scene, camera, indoors && !moving, transparent, tier.depth)
        renderer.render(scene, camera)
      } finally {
        if (index) placeCamera()
      }
    }
    draw(0)
    if (indoors && !moving && !paused) {
      let count = history.add()
      canvas.dataset.samples = String(count)
      let previous = 0
      function refine(time) {
        if (disposed || paused || document.hidden || pointers.size) return
        // A slow GPU can miss the motion measurements when animations are off.
        // Shorten this batch at a complete pair and resize on the next input.
        if (previous && state.quality === 'auto') quality.observe(time - previous, false)
        previous = time
        if (count % 2 && count >= quality.get(state.quality).passes) return
        draw(count)
        count = history.add()
        canvas.dataset.samples = String(count)
        if (count < tier.passes) refinement = requestAnimationFrame(refine)
      }
      timer = setTimeout(() => { refinement = requestAnimationFrame(refine) }, 180)
    }
    if (moving && lastMotion && state.quality === 'auto') quality.observe(now - lastMotion)
    lastMotion = moving ? now : 0
    if (layoutMotion || blending || movement || relight) redraw()
  }

  function tick(now) {
    frame = 0
    if (!disposed && !paused && !document.hidden) paint(now)
  }

  function resize() {
    width = Math.max(1, host.clientWidth)
    height = Math.max(1, host.clientHeight)
    redraw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()

  const ray = new THREE.Raycaster()
  const buildings = rooms.map(room => room.root)
  function pick(event) {
    if (movement) return
    const b = canvas.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(
      2 * (event.clientX - b.left) / b.width - 1,
      1 - 2 * (event.clientY - b.top) / b.height
    ), camera)
    // Raycaster ignores parent visibility. A hidden ceiling must not intercept a floor pick.
    const candidates = []
    for (const root of buildings) root.traverseVisible(obj => {
      if (obj.isMesh && hits.has(obj)) candidates.push(obj)
    })
    const hit = ray.intersectObjects(candidates, false)[0]
    if (!hit) return
    const id = hits.get(hit.object)
    if (!active) { onRoom(id); return }
    const r = lookup.get(id)
    let action
    for (let obj = hit.object; obj; obj = obj.parent) {
      const door = r.doors.find(d => d.leaf === obj)?.opening
      if (door) return onPick({ id, door: doorName(door) })
      action ||= obj.userData.cabinetAction
    }
    const original = r.meshes.find(([m]) => m === hit.object)?.[1]
    const surface = original?.userData.part || original?.userData.surface
    if (action || surface) onPick({ id, action, surface })
  }

  function interactive() {
    onActivity()
    fastUntil = performance.now() + 120
    clearTimeout(settle)
    settle = setTimeout(redraw, 145)
    redraw()
  }
  function rotate(dx, dy) {
    const view = active ? interior : orbit
    view.yaw -= dx
    view.tilt = active ? clamp(view.tilt - dy, -1.32, 1.32) : clamp(view.tilt + dy, 0.31, 1.49)
    interactive()
  }
  function zoom(factor) {
    const view = active ? interior : orbit
    view.zoom = clamp(view.zoom * factor, active ? 0.83 : 0.52, active ? 2.35 : 3.2)
    interactive()
  }
  const pointers = new Map()
  const spacing = () => {
    const [a, b] = pointers.values()
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  listen(canvas, 'pointerdown', e => {
    if (e.button !== 0 || movement) return
    onActivity()
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    interrupt()
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, movement: 0 })
    if (pointers.size > 1) for (const p of pointers.values()) p.movement = Infinity
    canvas.style.cursor = 'grabbing'
  })
  listen(canvas, 'pointermove', e => {
    const p = pointers.get(e.pointerId)
    if (!p || movement) return
    const gap = pointers.size === 2 ? spacing() : 0
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    p.x = e.clientX
    p.y = e.clientY
    p.movement += Math.hypot(dx, dy)
    if (gap > 1) zoom(spacing() / gap)
    else if (pointers.size === 1 && p.movement > 4) rotate(dx * 0.006, dy * 0.006)
  })
  function release(e) {
    const p = pointers.get(e.pointerId)
    pointers.delete(e.pointerId)
    if (!pointers.size) redraw()
    if (!pointers.size) canvas.style.cursor = 'grab'
    if (e.type === 'pointerup' && p?.movement <= 4) pick(e)
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(canvas, type, release)
  listen(canvas, 'wheel', e => {
    e.preventDefault()
    if (movement) return
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1
    zoom(Math.exp(-clamp(e.deltaY * scale, -170, 170) * 0.0016))
  })
  listen(canvas, 'keydown', e => {
    if (movement || e.altKey || e.ctrlKey || e.metaKey) return
    const keys = {
      ArrowLeft: () => rotate(-0.09, 0), ArrowRight: () => rotate(0.09, 0),
      ArrowUp: () => rotate(0, -0.07), ArrowDown: () => rotate(0, 0.07),
      '+': () => zoom(1.12), '=': () => zoom(1.12), '-': () => zoom(1 / 1.12)
    }
    if (Object.hasOwn(keys, e.key)) {
      e.preventDefault()
      keys[e.key]()
    }
  })
  listen(canvas, 'webglcontextlost', e => {
    e.preventDefault()
    interrupt()
    history.release()
    onError('图形渲染暂时中断，请稍后重试。')
  })
  listen(canvas, 'webglcontextrestored', () => { onError(''); redraw() })
  listen(document, 'visibilitychange', redraw)

  function pause(value) {
    if (paused === value) return
    paused = value
    lastMotion = 0
    if (paused) {
      walk.clear()
      interrupt()
      history.release()
    } else redraw()
  }

  function snapshot() {
    if (disposed) throw new Error('场景已关闭。')
    if (!history.present()) {
      cancelAnimationFrame(frame)
      frame = 0
      clearTimeout(settle)
      fastUntil = 0
      interrupt()
      // A picture taken mid-transition uses the chosen room, finish and light.
      if (movement) aim(target, true)
      if (relight) {
        light = relight.to
        relight = null
      }
      paint(performance.now(), true)
    }
    return canvas.toDataURL('image/png')
  }

  // Snapshot the lens now. Encode the visible meshes only on an explicit render.
  function frameSource() {
    if (state.mode !== 'real' || paused || movement) return null
    const source = { rooms, active: active ?? rooms[0], camera: camera.clone(), light: +(light >= .42),
      lamps: state.sun?.lamps !== false, overview: !active, key: customSun?.vector,
      width, height, quality: quality.get(state.quality).name }
    const waiting = rooms.some(r => r.root.visible && Object.values(r.materials).some(surfaces.loading))
    return () => {
      if (waiting) throw Error('取景时贴图仍在加载，请返回房间重新取景。')
      if (disposed || paused || (source.overview ? active : source.active !== active)) throw Error('请重新取景。')
      return captureFrame(source)
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(frame)
    clearTimeout(settle)
    interrupt()
    history.dispose()
    walk.clear()
    handlers.abort()
    observer.disconnect()
    for (const room of rooms) {
      room.shade(false)
      room.marker.remove()
    }
    optics.dispose()
    const geometries = new Set()
    const materials = new Set(Object.values(palette))
    const shared = new Set(rooms.flatMap(room => Object.values(room.materials)))
    scene.traverse(obj => {
      if (obj.isInstancedMesh) obj.dispose()
      if (obj.geometry) geometries.add(obj.geometry)
      if (obj.material) for (const mat of [obj.material].flat()) if (!shared.has(mat)) materials.add(mat)
    })
    for (const geo of geometries) geo.dispose()
    const textures = new Set()
    for (const mat of materials) {
      for (const value of Object.values(mat)) if (value?.isTexture) textures.add(value)
      mat.dispose()
    }
    for (const texture of textures) texture.dispose()
    surfaces.dispose()
    contact.dispose()
    sun.shadow.dispose()
    renderer.dispose()
    canvas.remove()
  }

  return { update, snapshot, frameSource, pause, dispose, view, restoreView, focus,
    register: surfaces.register, ready: surfaces.ready, joystick: walk.joystick,
    reset() {
      if (target) aim(target, true)
      else Object.assign(orbit, { yaw: .3, tilt: .99, zoom: 1.07 })
      interactive()
    } }
}
