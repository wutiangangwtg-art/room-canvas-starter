import { board, drawers, slider } from './cabinet.js'
import { furnishLounge } from './lounge.js'
import { addAccents } from './accents.js'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// Layout envelopes in metres, measured from the back of each arrangement.
const envelopes = {
  lounge: [4.15, 2.64, 2.12],
  sleep: [3.65, 2.34, 1.62],
  work: [2.27, 1.43, 2.36],
  dining: [3.58, 2.76, 1.92]
}

// Generated locally, including headless exports without DOM or network access.
function sampledMap(width, height, sample) {
  const bytes = new Uint8ClampedArray(width * height * 4)
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      bytes.set(sample(x / width, y / height), 4 * (y * width + x))
    }
  }
  const map = new THREE.DataTexture(new Uint8Array(bytes.buffer), width, height)
  map.colorSpace = THREE.SRGBColorSpace
  map.magFilter = map.minFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

function shelfLight() {
  return sampledMap(64, 64, (u, v) => {
    const edge = Math.min(1, 13 * u, 13 * (1 - u))
    return [255, 193, 119, 255 * edge * v ** 2.1]
  })
}

// Indexed cushion rings share normals through the turn of the upholstery.
function studyCushion() {
  const shell = new THREE.BufferGeometry()
  const xyz = [], uv = [], faces = [], seam = []
  const sides = 88, rings = 26
  for (let j = 0; j <= rings; j++) {
    const a = Math.PI * (j / rings - .5)
    const r = j === 0 || j === rings ? 0 : Math.cos(a) ** .31
    for (let i = 0; i < sides; i++) {
      const t = 2 * Math.PI * i / sides
      const c = Math.cos(t), s = Math.sin(t)
      const radius = r / Math.pow(c ** 6 + s ** 6, 1 / 6)
      const y = .205 * radius * s
      const x = .277 * radius * c * (1 + .083 * y)
      const z = .049 * Math.sin(a) - 1.39 * x * x + .115 * y * y
      xyz.push(x, y, z)
      uv.push(.5 + x, .5 + y)
      if (j === 17) seam.push(new THREE.Vector3(x, y, z))
      if (!j) continue
      const u = (j - 1) * sides + i, v = (j - 1) * sides + (i + 1) % sides
      faces.push(u, v, u + sides, v, v + sides, u + sides)
    }
  }
  shell.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3))
  shell.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  shell.setIndex(faces)
  shell.computeVertexNormals()
  const piping = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seam, true), sides, .002, 5, true)
  return { shell, piping }
}

function weave() {
  let seed = 12431
  const map = sampledMap(128, 128, (u, v) => {
    seed = Math.imul(48271, seed) >>> 0
    const thread = Math.sin(u * 64 * Math.PI) * Math.cos(v * 64 * Math.PI)
    const tint = 198 + 18 * thread + 44 * seed / 4294967296
    return [tint, tint, tint, 255]
  })
  map.repeat.set(9, 9)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  return map
}

function studyDisplay() {
  const tones = [[164, 163, 140], [119, 135, 126], [80, 101, 96], [45, 68, 68], [28, 42, 44]]
  let seed = 163
  const ridges = []
  return sampledMap(384, 216, (u, v) => {
    seed = Math.imul(48271, seed) >>> 0
    const grain = (seed / 4294967296 - .5) * 12
    if (v === 0) {
      tones.forEach((_, i) => {
        const a = 8 * u + 1.97 * i
        ridges[i] = .577 - i * .104 + .093 * Math.cos(a) + .027 * Math.sin(a * 3)
          + .012 * Math.sin(7.3 * a) + .001 * grain
      })
    }
    for (let i = tones.length - 1; i >= 0; i--) {
      if (v < ridges[i]) {
        const haze = (ridges[i] - v) * 108 + grain
        const [r, g, b] = tones[i]
        return [r + haze, g + haze, b + haze, 255]
      }
    }
    if (((u - .684) * 1.78) ** 2 + (v - .715) ** 2 < .005) return [255, 228, 184, 255]
    return [294 - v * 136 + grain, 253 - v * 88 + grain, 211 - v * 42 + grain, 255]
  })
}

/**
 * Add a freestanding furniture arrangement in the room's local coordinate space.
 * Keep the supplied wood material live so finish changes affect every timber part.
 */
export function furnish(group, room, wood, parts = {}) {
  if (!Object.hasOwn(envelopes, room.kind)) return
  const [width, depth, height] = envelopes[room.kind]
  const study = room.kind === 'work'
  const scale = Math.min(
    study ? 1 : Infinity,
    (room.width - (study ? .19 : .24)) / width,
    (room.depth * 0.75 - 0.12) / depth,
    (room.height - 0.1) / height
  )
  if (!(scale > 0) || !Number.isFinite(scale)) return

  const layout = new THREE.Group()
  layout.position.set(room.width / 2, 0, study ? .062 : .12)
  layout.scale.setScalar(scale)
  if (!study) layout.userData.soft = true
  group.add(layout)
  if (room.kind === 'lounge') {
    furnishLounge(layout, wood, parts.fabric)
    return { scale, light: addAccents(layout) }
  }

  const pi = Math.PI
  const vector = (a) => new THREE.Vector3(...a)
  const finish = (color, roughness = 0.78, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness })

  const sand = finish(0xdac6a9, 0.95)
  const ecru = finish(0xf1eadb, 0.91)
  const fjord = finish(0x908679, 0.93)
  const denim = finish(0x394f5b, 0.87)
  const clay = finish(0x93694f, 0.89)
  const ochre = finish(0xc6b395)
  const iron = finish(0x303739, 0.46, 0.38)
  const brass = finish(0xb49565, 0.35, 0.62)
  const glaze = finish(0xf4eee1, 0.25)
  const sage = finish(0x7b916a)
  const olive = finish(0x496849)

  // Batch repeated parts by geometry and material, within this room only.
  const shapes = new Map()
  const batches = new Map()
  const frame = new THREE.Matrix4()
  const unit = new THREE.Vector3(1, 1, 1)
  const axis = new THREE.Vector3(0, 1, 0)
  const rotation = (x = 0, y = 0, z = 0) =>
    new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'))

  function shape(key, make) {
    if (!shapes.has(key)) shapes.set(key, make())
    return shapes.get(key)
  }

  function place(material, geometry, center, orientation = rotation(), size = unit) {
    if (!batches.has(material)) batches.set(material, new Map())
    const byShape = batches.get(material)
    if (!byShape.has(geometry)) byShape.set(geometry, [])
    const transform = new THREE.Matrix4().compose(vector(center), orientation, size)
    byShape.get(geometry).push(transform.premultiply(frame))
  }

  function turn(x, z, yaw, build) {
    const saved = frame.clone()
    frame.multiply(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, z))
    build()
    frame.copy(saved)
  }

  function box(mat, x, y, z, w, h, d, radius = 0, angles = []) {
    if (mat.userData.part && mat.userData.part !== 'fabric') {
      const g = shape('board/' + [w, h, d, radius].join('/'), () => board(w, h, d, radius))
      place(mat, g, [x, y, z], rotation(...angles))
      return
    }
    if (!radius) {
      const g = shape('block', () => new THREE.BoxGeometry())
      place(mat, g, [x, y, z], rotation(...angles), new THREE.Vector3(w, h, d))
      return
    }
    const key = [w, h, d, radius].join('/')
    const g = shape(key, () => new RoundedBoxGeometry(w, h, d, radius > 0.035 ? 2 : 1, radius))
    place(mat, g, [x, y, z], rotation(...angles))
  }

  function round(mat, x, y, z, top, bottom, h, ratio = 1) {
    const taper = top / bottom
    const g = shape('round/' + taper, () => new THREE.CylinderGeometry(taper, 1, 1, 32))
    place(mat, g, [x, y, z], rotation(), new THREE.Vector3(bottom, h, bottom * ratio))
  }

  function strut(mat, start, end, radius, endRadius = radius) {
    const a = vector(start)
    const b = vector(end)
    const delta = b.clone().sub(a)
    const length = delta.length()
    const taper = endRadius / radius
    const geometry = shape('rod/' + taper, () => new THREE.CylinderGeometry(taper, 1, 1, 12))
    place(mat, geometry, a.lerp(b, 0.5).toArray(),
      new THREE.Quaternion().setFromUnitVectors(axis, delta.normalize()),
      new THREE.Vector3(radius, length, radius))
  }

  function legs(x, z, halfWidth, halfDepth, top, radius, splay = 0.04, mat = wood) {
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      strut(mat,
        [x + i * (halfWidth + splay), 0, z + j * (halfDepth + splay)],
        [x + i * halfWidth, top, z + j * halfDepth],
        radius * 0.68, radius)
    }
  }

  function plant(x, y, z, size) {
    const pot = size * 0.28
    round(clay, x, y + pot / 2, z, size * 0.142, size * 0.11, pot)
    round(clay, x, y + pot * 0.94, z, size * 0.149, size * 0.149, size * 0.025)
    round(iron, x, y + pot, z, size * 0.127, size * 0.127, size * 0.006)
    const leaf = shape('leaf', () => new THREE.SphereGeometry(1, 9, 6))
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4
      const spread = size * (0.08 + 0.022 * i)
      const offX = Math.cos(a) * spread
      const offZ = Math.sin(a) * spread
      const tip = y + size * (0.91 - 0.064 * i)
      strut(olive, [x, y + pot, z], [x + offX, tip, z + offZ], size * 0.005)
      place(i % 3 ? olive : sage, leaf, [x + offX, tip, z + offZ],
        rotation(0, -a, 0.78 - i * 0.085),
        new THREE.Vector3(size * 0.137, size * 0.016, size * 0.056))
    }
  }

  function vessel(x, y, z, h, mat = glaze) {
    const profile = [[0, 0], [0.26, 0], [0.34, 0.09], [0.36, 0.44],
      [0.31, 0.6], [0.15, 0.76], [0.14, 1], [0.106, 1], [0.105, 0.75], [0, 0.7]]
    const g = shape('vessel', () => new THREE.LatheGeometry(
      profile.map(([r, t]) => new THREE.Vector2(r, t)), 28
    ))
    place(mat, g, [x, y, z], rotation(), new THREE.Vector3(h, h, h))
  }

  function books(x, y, z) {
    for (let i = 0; i < 3; i++) {
      const yaw = [-0.08, 0.12, 0.035][i]
      const w = 0.27 - 0.02 * i
      const d = 0.19 - 0.012 * i
      box([denim, clay, sand][i], x, y + 0.016, z, w, 0.032, d, 0.003, [0, yaw, 0])
      box(ecru, x + 0.005, y + 0.016, z, w - 0.018, 0.022, d + 0.002, 0, [0, yaw, 0])
      y += 0.032
    }
  }

  function cabinet(x, z, w, h, d, count) {
    const foot = 0.145
    legs(x, z, w / 2 - 0.067, d / 2 - 0.065, foot, 0.023, 0.021)
    box(wood, x, (h + foot) / 2, z, w, h - foot, d, 0.009)
    box(iron, x, (h + foot) / 2, z + d / 2, w - 0.031, h - foot - 0.028, 0.005)
    const pitch = (w - 0.034) / count
    for (let i = 0; i < count; i++) {
      const u = x + (i + 0.5 - count / 2) * pitch
      box(wood, u, (h + foot) / 2, z + d / 2 + 0.012,
        pitch - 0.005, h - foot - 0.036, 0.018, 0.003)
      strut(brass, [u, h - 0.079, z + d / 2 + 0.021],
        [u, h - 0.079, z + d / 2 + 0.047], 0.011, 0.016)
    }
  }

  function chair(x, z, yaw, mat) {
    turn(x, z, yaw, () => {
      legs(0, 0, 0.162, 0.144, 0.414, 0.024)
      box(wood, 0, 0.418, 0, 0.465, 0.047, 0.43, 0.022)
      box(parts.fabric ?? mat, 0, 0.459, -0.01, 0.446, 0.065, 0.408, 0.03)
      for (const sign of [-1, 1]) {
        strut(wood, [sign * 0.177, 0.404, 0.142], [sign * 0.194, 0.797, 0.215], 0.017)
      }
      const back = shape('chair-back', () => {
        const path = new THREE.Shape()
        const a = -pi / 2
        path.absarc(0, 0, 0.38, a - 0.74, a + 0.74, false)
        path.absarc(0, 0, 0.35, a + 0.74, a - 0.74, true)
        path.closePath()
        return new THREE.ExtrudeGeometry(path, {
          depth: 0.151, bevelThickness: 0.005, bevelSize: 0.004,
          bevelSegments: 2, curveSegments: 12
        }).rotateX(-pi / 2)
      })
      place(wood, back, [0, 0.684, -0.092])
    })
  }

  if (room.kind === 'sleep') {
    box(wood, 0, 0.681, 0.111, 2.002, 1.237, 0.083, 0.028)
    for (const s of [-1, 1]) {
      box(sand, s * 0.47, 0.81, 0.171, 0.925, 0.803, 0.118, 0.044)
      cabinet(1.334 * s, 0.364, 0.551, 0.511, 0.462, 1)
    }
    books(-1.325, 0.511, 0.374)
    plant(1.336, 0.511, 0.386, 0.48)
    legs(0, 1.177, 0.803, 0.865, 0.224, 0.047, 0.012)
    box(wood, 0, 0.247, 1.177, 1.91, 0.148, 2.054, 0.042)
    box(ecru, 0, 0.433, 1.183, 1.842, 0.261, 1.985, 0.086)
    box(ecru, 0, 0.552, 1.523, 1.924, 0.185, 1.442, 0.082)
    box(sand, 0, 0.634, 0.896, 1.917, 0.088, 0.233, 0.042)
    for (const s of [-1, 1]) {
      box(ecru, s * 0.442, 0.67, 0.439, 0.825, 0.239, 0.463, 0.105,
        [-0.36, s * 0.05, 0])
      box(fjord, s * 0.386, 0.696, 0.661, 0.598, 0.243, 0.226, 0.095,
        [-0.26, -s * 0.1, s * 0.027])
      box(parts.fabric ?? clay, s * 0.959, 0.469, 1.785, 0.052, 0.378, 0.497, 0.024)
    }
    box(parts.fabric ?? clay, 0, 0.641, 1.785, 1.957, 0.065, 0.498, 0.031)
    for (const s of [-1, 1]) {
      box(ochre, 0, 0.674, 1.785 + s * 0.176, 1.911, 0.003, 0.013)
    }
  }

  if (study) {
    const dark = finish(0x232323, .42, .21)
    const silver = finish(0xaba99e, .32, .55)
    const linen = parts.fabric ?? finish(0xd7c6ad, .94)
    const thread = weave()
    if (!parts.fabric) {
      linen.map = linen.bumpMap = thread
      linen.bumpScale = .0007
    }

    const top = parts.desk ?? wood
    box(top, 0, .73, .363, 2.27, .04, .72, .006)
    box(parts.back ?? wood, -.32, .604, .047, 1.55, .22, .024, .004)
    box(top, -1.084, .36, .362, .048, .708, .652, .004)
    box(dark, -1.084, .009, .362, .038, .018, .62)
    box(dark, .796, .043, .344, .56, .086, .54)
    drawers(layout, parts.drawer ?? top, .796, .68, .61, .61, [.191, .397, .603], .197)
    mount(layout)

    // A muted, grainy mountain landscape on a slim desktop display.
    const screen = new THREE.MeshBasicMaterial({ map: studyDisplay(), toneMapped: false })
    const cx = -.264
    box(silver, cx, .756, .238, .212, .012, .173, .005)
    box(silver, cx, .921, .184, .088, .33, .021, .003, [.14])
    box(dark, cx, 1.102, .224, .738, .428, .031, .012)
    box(screen, cx, 1.105, .24, .721, .406, .002)
    box(silver, cx, .897, .24, .707, .005, .002)
    box(fjord, cx + .046, .753, .496, .778, .006, .289, .003)
    box(silver, cx, .764, .487, .34, .016, .13, .006)
    box(dark, cx, .772, .487, .325, .003, .114)
    const keycap = new RoundedBoxGeometry(.019, .0075, .0185, 1, .002)
    const rows = [[1, 13, 2], [1.5, 13, 1.5], [1.75, 12, 2.25], [2.25, 11, 2.75],
      [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25, 1]]
    for (const [i, row] of rows.entries()) {
      let left = cx - .16
      const widths = i === 4 ? row : [row[0], ...Array(row[1]).fill(1), row[2]]
      for (const pitch of widths) {
        place(pitch > 1 && pitch < 3 ? sand : ecru, keycap,
          [left + pitch * .01, .777, .487 + (i - 2) * .022],
          rotation(.055), new THREE.Vector3(pitch - .038, 1, 1))
        left += pitch * .02
      }
    }
    const mouse = new THREE.SphereGeometry(1, 22, 12, 0, 2 * pi, 0, pi / 2)
    place(glaze, mouse, [cx + .273, .759, .496], rotation(), new THREE.Vector3(.034, .034, .059))
    round(silver, cx + .273, .758, .496, .034, .032, .004, 1.69)
    box(fjord, cx + .273, .791, .476, .004, .004, .014, .002)
    // Recessed paper blocks and overhanging cloth covers share the block mesh.
    const pages = finish(0xece4d6)
    pages.map = sampledMap(2, 64, (_u, v) => {
      const value = 232 + 14 * Math.cos(256 * v) + 9 * Math.sin(41 * v)
      return [value, value, value, 255]
    })
    function folios(x, y, z) {
      for (const [cover, w, d, h, yaw] of [[denim, .279, .198, .034, -.08],
        [clay, .251, .175, .025, .13], [sand, .213, .16, .023, .026]]) {
        turn(x, z, yaw, () => {
          box(pages, 0, y + h / 2, 0, w - .009, h - .005, d - .01)
          for (const sign of [-1, 1]) {
            box(cover, 0, y + h / 2 + sign * (h / 2 - .00125), 0, w, .0025, d)
          }
          box(cover, -w / 2 + .003, y + h / 2, 0, .006, h, d)
          box(fjord, -w / 2 + .012, y + h + .0001, 0, .0014, .0003, d)
        })
        y += h
      }
    }
    folios(-.909, .75, .457)
    // Tapered branches, with paired leaves folded along their midribs.
    const stoneware = finish(0xb2a191, .78)
    stoneware.bumpMap = thread
    stoneware.bumpScale = .0009
    const pot = new THREE.LatheGeometry([
      [0, 0], [.05, 0], [.058, .004], [.067, .016], [.077, .047],
      [.078, .087], [.076, .124], [.072, .127], [.068, .124], [.067, .096]
    ].map(([r, h]) => new THREE.Vector2(r, h)), 48)
    place(stoneware, pot, [.881, .75, .283])
    round(dark, .881, .86, .283, .068, .068, .014)
    const leaf = new THREE.PlaneGeometry(1, 1, 2, 7)
    const pts = leaf.getAttribute('position')
    for (let i = 0; i < pts.count; i++) {
      const v = pts.getY(i) + .5
      const x = pts.getX(i) * Math.pow(Math.sin(pi * v), .69)
      pts.setXYZ(i, x, v, .138 * Math.sin(pi * v) - .128 * Math.abs(x))
    }
    leaf.computeVertexNormals()
    sage.side = olive.side = THREE.DoubleSide
    const stem = finish(0x63573a)
    for (const [dx, dy, dz] of [[-.137, .258, .039], [.013, .393, -.027],
      [-.076, .349, -.049], [.117, .292, .06], [.065, .203, -.11], [-.041, .176, .084]]) {
      let prev = [.881, .864, .283]
      for (let j = 1; j <= 9; j++) {
        const t = j / 9
        const node = [.881 + dx * t ** 1.52, .864 + dy * t, .283 + dz * t]
        const radius = .0026 - t * .0015
        strut(stem, prev, node, radius, radius * .875)
        prev = node
        if (j <= 2) continue
        for (const side of [-1, 1]) {
          const angle = dx * 33 + j * 1.124
          const size = .048 + .014 * Math.sin(j * 3 + dy * 22)
          place(j % 3 ? olive : sage, leaf, node,
            rotation(.24 * side, angle, side * (1.62 - .91 * t)),
            new THREE.Vector3(size * .59, size, size))
        }
      }
    }
    round(glaze, .4, .809, .24, .051, .048, .118)
    round(fjord, .4, .865, .24, .047, .047, .007)
    for (const s of [-1, 1]) {
      strut(s < 0 ? brass : dark, [.4, .864, .234], [.4 + s * .043, .97 + .012 * s, .234], .0045)
    }
    // Upholstered swivel chair with a gently curved shell.
    turn(-.329, 1.063, -.24, () => {
      round(dark, 0, .223, 0, .027, .033, .293)
      round(silver, 0, .317, 0, .018, .018, .16)
      for (let i = 0; i < 5; i++) {
        const a = 2 * pi * i / 5
        const x = .265 * Math.sin(a), z = .265 * Math.cos(a)
        strut(dark, [0, .114, 0], [x, .058, z], .023, .013)
        round(dark, x, .032, z, .025, .025, .063)
      }
      box(dark, 0, .4, 0, .423, .038, .392, .018)
      box(linen, 0, .456, 0, .526, .103, .463, .05)
      for (const s of [-1, 1]) {
        strut(dark, [s * .191, .402, .134], [s * .21, .63, .159], .015)
        box(linen, .248 * s, .543, .032, .062, .193, .316, .03, [-.127, 0, -.042 * s])
      }
      const { shell, piping } = studyCushion()
      place(linen, shell, [0, .692, .233], rotation(.133))
      place(finish(0xb49f82), piping, [0, .692, .233], rotation(.133))
    })
    const loose = new THREE.Group()
    loose.userData.soft = true
    layout.add(loose)
    mount(loose)

    const detail = new THREE.Group()
    detail.visible = false
    layout.add(detail)
    const glow = new THREE.MeshBasicMaterial({ color: 0xffddae, toneMapped: false })
    if (!room.openings?.some(o => o.side === 'top')) {
      // A single soft wash behind the shelves keeps the number of lights constant.
      const wash = new THREE.MeshBasicMaterial({
        map: shelfLight(), transparent: true, depthWrite: false, toneMapped: false,
        blending: THREE.AdditiveBlending
      })
      const upper = parts.upper ?? wood
      if (parts.back) box(parts.back, 0, 1.543, .006, 2.27, 1.59, .012)
      for (const y of [1.597, 2.031]) {
        // The upper shelf carries both tracks all the way to the outer leaf.
        const depth = y < 2 ? .27 : .36
        box(upper, 0, y, depth / 2, 2.27, .034, depth, .004)
        box(glow, 0, y - .019, depth - .078, 2.175, .005, .019)
        const height = y < 2 ? .806 : .395
        const beam = new THREE.Mesh(new THREE.PlaneGeometry(2.27, height), wash)
        beam.position.set(0, y - .017 - height / 2, .014)
        beam.userData.noCast = true
        detail.add(beam)
      }
      for (const x of [-1.126, 1.126]) box(upper, x, 2.193, .154, .018, .29, .304)
      box(upper, 0, 2.347, .18, 2.27, .018, .36)
      slider(detail, upper, 0, 2.193, .333, 2.254, .28)
      mount(detail)
      folios(.21, 1.614, .135)
      vessel(.831, 1.614, .145, .278, glaze)
      vessel(.638, 1.614, .135, .186, fjord)
      vessel(-.695, 2.048, .13, .236, clay)
      folios(-.382, 2.048, .137)
      for (const [x, y, count] of [[-.973, 1.614, 10], [.418, 2.048, 7]]) {
        let cursor = x
        for (let i = 0; i < count; i++) {
          const h = .205 + ((i * 7) % 5) * .019
          const w = .021 + (i * 3 % 7) * .004
          const d = .156 + (i % 4) * .011
          const mat = [sand, ecru, fjord, clay, dark, ecru][i % 6]
          const lean = i === count - 1 ? .164 : 0
          const u = cursor + w / 2 + h * Math.sin(lean) / 2
          const mid = y + (h * Math.cos(lean) + w * Math.sin(lean)) / 2
          box(pages, u, mid, .13, w - .004, h - .007, d - .006, 0, [0, 0, lean])
          for (const sign of [-1, 1]) {
            box(mat, u + sign * (w - .002) / 2, mid, .13, .002, h, d, 0, [0, 0, lean])
          }
          const face = .13 + d / 2
          box(mat, u, mid, face, w, h, .005, 0, [0, 0, lean])
          for (const offset of [h * .31, h * .255, h * -.38]) {
            if (i % 3 === 1 && offset > 0) continue
            box(i % 3 ? brass : fjord, u - Math.sin(lean) * offset, mid + offset,
              face + .003, w * .58, i % 2 ? .004 : .002, .001, 0, [0, 0, lean])
          }
          cursor += w + .003
        }
      }
      const decor = new THREE.Group()
      decor.userData.soft = true
      detail.add(decor)
      mount(decor)
      return { scale, detail, light(day, lamps = true) {
        wash.opacity = lamps ? .425 - .275 * day : 0
        glow.color.setRGB(.89 + .11 * day, .59 + .21 * day, .305 + .235 * day).multiplyScalar(lamps ? 1 : .027)
      } }
    }
    return { scale, detail, light() {} }
  }

  if (room.kind === 'dining') {
    turn(0, 1.504, 0, () => {
      legs(0, 0, 0.82, 0.311, 0.731, 0.043, 0.048)
      box(parts.desk ?? wood, 0, 0.736, 0, 1.971, 0.069, 0.964, 0.031)
      for (const s of [-1, 1]) {
        box(wood, 0, 0.673, s * 0.323, 1.647, 0.095, 0.037, 0.01)
        for (const x of [-0.468, 0.468]) chair(x, s * 0.796, s > 0 ? 0 : pi, s > 0 ? fjord : sand)
      }
      vessel(0.09, 0.771, -0.041, 0.261, glaze)
      round(clay, -0.28, 0.799, 0.023, 0.127, 0.091, 0.056)
      round(ochre, -0.28, 0.828, 0.023, 0.103, 0.103, 0.003)
    })
    plant(1.399, 0, 0.51, 1.055)
  }

  mount(layout)

  function mount(parent) {
    for (const [material, byShape] of batches) {
      for (const [geometry, transforms] of byShape) {
        const repeated = transforms.length > 1
        const mesh = repeated
          ? new THREE.InstancedMesh(geometry, material, transforms.length)
          : new THREE.Mesh(geometry, material)
        if (repeated) {
          transforms.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
          mesh.instanceMatrix.needsUpdate = true
        } else {
          transforms[0].decompose(mesh.position, mesh.quaternion, mesh.scale)
        }
        mesh.castShadow = true
        mesh.receiveShadow = true
        parent.add(mesh)
      }
    }
    batches.clear()
  }
}
