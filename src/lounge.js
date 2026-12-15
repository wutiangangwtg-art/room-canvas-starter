import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const { abs, sin, cos, exp, PI } = Math
const { clamp } = THREE.MathUtils

// A small repeating weave and a porous limestone. The RGB data is linear.
function microSurface(stone = false) {
  const size = 384
  const pixels = new Uint8Array(size * size * 4)
  let seed = 5381
  const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296
  const bands = Array.from({ length: size }, () => random())
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < size; x++, i += 4) {
      const weave = sin(PI * x / 2) * sin(PI * y / 2)
      const band = sin(y * PI / 24 + 1.7 * sin(x * PI / 96))
      const pore = random() < 0.035 ? 68 * random() : 0
      const value = stone ? 239 + 6 * band + 8 * random() - pore :
        194 + 19 * weave + 16 * (bands[x] + bands[y]) + 52 * (random() - 0.5)
      const tone = clamp(value, 0, 255)
      pixels[i] = pixels[i + 1] = pixels[i + 2] = tone
      pixels[i + 3] = 255
    }
  }
  const map = new THREE.DataTexture(pixels, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

// Inflate each rounded panel from its seams. Friction creases are concentrated
// at the two ends of the cloth, and the exposed centres remain gently convex.
function cushion(w, h, d, radius, loft, phase, vertical) {
  const count = n => Math.min(42, Math.max(10, Math.ceil(n / 0.026)))
  const geo = new THREE.BoxGeometry(w, h, d, count(w), count(h), count(d))
  const { position: p, normal, uv } = geo.attributes
  const color = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3)
  const r = Math.min(radius, w * 0.48, h * 0.48, d * 0.48)
  const a = w / 2, b = h / 2, c = d / 2
  const centre = new THREE.Vector3()
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const x = v.x / a, y = v.y / b, z = v.z / c
    const u = vertical ? y : z
    const depth = vertical ? z : y
    const across = 1 - x * x, along = 1 - u * u
    const fade = exp(-8 * (1 - abs(u)))
    const wave = x * (w * 47) + u * 4 + phase
    const fold = sin(wave + 1.6 * sin(wave * 0.32)) * fade +
      0.65 * cos(u * 24 + 5 * x + phase) * exp(-6 * (1 - abs(x)))
    const pressure = 0.83 + 0.11 * sin(7 * x + phase) * cos(4 * u) + 0.06 * cos(9 * u)
    const bulge = loft * (across * along * pressure + 0.14 * fold)
    centre.set(clamp(v.x, r - a, a - r), clamp(v.y, r - b, b - r), clamp(v.z, r - c, c - r))
    v.sub(centre).normalize().multiplyScalar(r).add(centre)
    if (vertical) v.z += depth * bulge
    else v.y += depth * bulge
    // Relax the outline slightly on soft edges.
    v.x += loft * 0.16 * x * along * sin(4 * u + phase)
    v.y += loft * 0.14 * y * across * (sin(6 * x + phase) - 0.35)
    p.setXYZ(i, v.x, v.y, v.z)
    const shade = 0.99 - 0.16 * (1 - across) ** 4 - 0.13 * (1 - along) ** 4 -
      0.21 * Math.max(0, -y) ** 6 + 0.035 * fold
    color.setXYZ(i, shade, shade, shade)
    const side = abs(normal.getX(i)) > 0.5
    uv.setXY(i, uv.getX(i) * (side ? d : w) * 2.8,
      uv.getY(i) * (abs(normal.getY(i)) > 0.5 ? d : h) * 2.8)
  }
  geo.setAttribute('color', color)
  geo.computeVertexNormals()
  return geo
}

function piping(width, height, radius) {
  const path = new THREE.Shape()
  const x = width / 2, y = height / 2, r = radius
  path.moveTo(x, 0)
  for (let i = 0; i < 4; i++) {
    const sx = i === 0 || i === 3 ? 1 : -1
    const sy = i < 2 ? 1 : -1
    path.absarc(sx * (x - r), sy * (y - r), r, i * PI / 2, (i + 1) * PI / 2, false)
  }
  path.lineTo(x, 0)
  const points = path.getPoints(6).slice(0, -1).map(p => new THREE.Vector3(p.x, p.y, 0))
  const line = new THREE.CatmullRomCurve3(points, true)
  return new THREE.TubeGeometry(line, 144, 0.0026, 5, true)
}

export function furnishLounge(layout, wood) {
  const fabric = microSurface()
  const mineral = microSurface(true)
  const fabricMat = color => new THREE.MeshStandardMaterial({
    color, map: fabric, bumpMap: fabric, bumpScale: 0.0014, roughness: 0.94, vertexColors: true
  })
  const plain = (color, roughness = 0.67, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness })
  const linen = fabricMat(0xdacdbb)
  const taupe = fabricMat(0xb7a692)
  const coffee = fabricMat(0x705543)
  const charcoal = fabricMat(0x544d46)
  const cord = plain(0xa79681, 0.94)
  const bronze = plain(0x483a31, 0.48, 0.34)
  const onyx = plain(0x322f2c, 0.36)
  const stone = new THREE.MeshStandardMaterial({
    color: 0xd8c6af, map: mineral, bumpMap: mineral, bumpScale: 0.002, roughness: 0.72
  })
  function add(parent, geo, mat, x, y, z, [rx = 0, ry = 0, rz = 0] = []) {
    const item = new THREE.Mesh(geo, mat)
    item.position.set(x, y, z)
    item.rotation.set(rx, ry, rz, 'YXZ')
    item.castShadow = item.receiveShadow = true
    parent.add(item)
    return item
  }
  function block(parent, mat, x, y, z, w, h, d, r) {
    return add(parent, new RoundedBoxGeometry(w, h, d, 2, r), mat, x, y, z)
  }
  function turned(parent, mat, x, y, z, profile) {
    const geo = new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(...p)), 64)
    return add(parent, geo, mat, x, y, z)
  }

  const sofa = new THREE.Group()
  layout.add(sofa)
  sofa.position.set(-0.08, 0, 0.65)
  const soft = (mat, pos, size, radius, loft, phase, angles, upright = true) =>
    add(sofa, cushion(...size, radius, loft, phase, upright), mat, ...pos, angles)

  block(sofa, bronze, 0, 0.037, 0, 2.72, 0.074, 0.86, 0.012)
  block(sofa, wood, 0, 0.082, 0, 2.88, 0.03, 0.99, 0.01)
  soft(linen, [0, 0.169, 0], [2.945, 0.155, 1.032], 0.045, 0.003, 1)
  soft(taupe, [0, 0.45, -0.417], [2.89, 0.6, 0.21], 0.059, 0.018, 2)
  const seatCord = piping(1.197, 0.842, 0.071)
  const backCord = piping(1.201, 0.52, 0.091)
  const armCord = piping(0.263, 0.822, 0.079)
  for (const sign of [-1, 1]) {
    const arm = soft(linen, [1.341 * sign, 0.39, 0.104], [0.268, 0.406, 0.826],
      0.076, 0.013, 3 * sign, [], false)
    add(arm, armCord, cord, 0, 0.14, 0, [PI / 2])
    const seat = soft(linen, [sign * 0.602, 0.336, 0.098], [1.2, 0.188, 0.846],
      0.069, 0.017, sign, [], false)
    add(seat, seatCord, cord, 0, 0.039, 0, [PI / 2])
    const back = soft(linen, [sign * 0.601, 0.635, -0.222], [1.205, 0.525, 0.246],
      0.088, 0.047, sign * 2, [-0.19, sign * 0.008, sign * 0.012])
    add(back, backCord, cord, 0, 0, 0.048)
  }
  soft(coffee, [-0.969, 0.63, -0.016], [0.45, 0.436, 0.12], 0.055, 0.065, 4,
    [-0.24, 0.30, 0.17])
  soft(taupe, [-0.67, 0.558, 0.093], [0.504, 0.294, 0.124], 0.061, 0.043, 6,
    [-0.29, 0.125, -0.08])
  soft(charcoal, [0.976, 0.618, 0.016], [0.439, 0.417, 0.123], 0.061, 0.067, 7,
    [-0.32, -0.39, -0.18])

  const table = new THREE.Group()
  layout.add(table)
  table.position.set(0.15, 0, 1.88)
  table.rotation.y = -0.04
  block(table, onyx, 0, 0.028, 0, 0.85, 0.056, 0.45, 0.018)
  block(table, wood, 0, 0.148, 0, 0.97, 0.206, 0.528, 0.048)
  block(table, bronze, 0, 0.246, 0, 1.06, 0.019, 0.596, 0.009)
  block(table, wood, 0, 0.273, 0, 1.176, 0.045, 0.677, 0.018)
  turned(layout, stone, -0.68, 0, 1.97, [[0, 0], [0.165, 0], [0.18, 0.018],
    [0.18, 0.343], [0.24, 0.343], [0.245, 0.349], [0.245, 0.369], [0.239, 0.375], [0, 0.375]])

  const paper = plain(0xe4ded3)
  const books = new THREE.Group()
  books.position.set(-0.236, 0.296, 0.038)
  books.rotation.y = 0.08
  table.add(books)
  block(books, onyx, 0, 0.016, 0, 0.28, 0.032, 0.21, 0.003)
  block(books, paper, 0.004, 0.016, 0.002, 0.274, 0.025, 0.21, 0.001)
  block(books, paper, -0.01, 0.044, 0.005, 0.242, 0.024, 0.185, 0.003).rotation.y = -0.17
  turned(table, onyx, 0.207, 0.296, -0.049, [[0, 0], [0.044, 0], [0.052, 0.01],
    [0.102, 0.024], [0.132, 0.045], [0.145, 0.065], [0.144, 0.07],
    [0.14, 0.07], [0.126, 0.05], [0.094, 0.03], [0.04, 0.015], [0, 0.014]])
  turned(layout, bronze, -0.694, 0.375, 1.952, [[0, 0], [0.045, 0], [0.048, 0.018],
    [0.041, 0.065], [0.037, 0.07], [0.035, 0.06], [0.024, 0.028], [0, 0.027]])
}
