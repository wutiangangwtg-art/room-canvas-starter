import * as THREE from 'three'
import { addWindow } from './window.js'

// A small, original ink landscape. No external images or network requests.
function landscape() {
  const page = document.createElement('canvas')
  page.width = 1024
  page.height = 640
  const c = page.getContext('2d')
  let seed = 120
  const random = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296
  c.fillStyle = '#eae2d4'
  c.fillRect(0, 0, page.width, page.height)
  c.fillStyle = '#c99f72'
  c.beginPath()
  c.arc(675, 236, 56, 0, 2 * Math.PI)
  c.fill()
  for (const [layer, tint] of ['#d3cbbb','#c2baab','#999a8b','#6f7267','#444943','#2d312e'].entries()) {
    let v = 0
    for (let x = 0; x < page.width; x++) {
      v = v * 0.96 + 5 * (random() - 0.5)
      const y = 273 + 42 * layer - 48 * Math.cos(x * 0.005 + 1.19 * layer) -
        26 * Math.sin(x * 0.011 + layer * 1.8) - 8 * Math.cos(x * 0.047 + layer) + v
      c.fillStyle = tint
      c.globalAlpha = 0.6 + 0.4 * random()
      c.fillRect(x, y, 1, 660 - y)
    }
  }
  c.globalAlpha = 1
  const pixels = c.getImageData(0, 0, 1024, 640)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const n = (random() - 0.5) * 32
    for (let j = 0; j < 3; j++) pixels.data[i + j] += n
  }
  c.putImageData(pixels, 0, 0)
  const map = new THREE.CanvasTexture(page)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

export function fittedCeiling(data) {
  const minimum = ['work', 'bath', 'kitchen'].includes(data.kind) ? 1.35 : 2.6
  return data.kind !== 'empty' && Math.min(data.width, data.depth) >= minimum && data.height >= 2.16
}

// These fittings belong to the visual preset. The plan and recorded routes never use them.
export function interior(data, t, wood) {
  const { width: w, depth: d, height: h } = data
  const group = new THREE.Group()
  if (!fittedCeiling(data)) return { group, update() {} }
  const shade = data.kind !== 'bath' && (!data.openings?.length || data.openings.some(o => o.side === 'left' && o.kind === 'window'))
    ? addWindow(group, data, t) : () => {}
  const neutral = color => new THREE.MeshStandardMaterial({ color, roughness: 0.76 })
  const plaster = neutral(0xfaf6ee)
  const bronze = new THREE.MeshStandardMaterial({ color: 0x4c4237, roughness: 0.4, metalness: 0.28 })
  const strip = new THREE.MeshBasicMaterial({ color: 0xffe6be, toneMapped: false })
  const white = neutral(0xf3ebdc)
  const dark = neutral(0x291e18)
  function box(mat, x, y, z, width, height, depth) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat)
    mesh.position.set(x, y, z)
    mesh.userData.noCast = true
    group.add(mesh)
    return mesh
  }
  const gap = 0.19
  box(plaster, w / 2, h - 0.052, d / 2, w - 2 * gap, 0.095, d - 2 * gap)
  box(strip, w / 2, h - 0.081, gap - 0.007, w - 2 * gap, 0.012, 0.014)
  for (const x of [gap - 0.006, w - gap + 0.006]) {
    box(strip, x, h - 0.079, d / 2, 0.014, 0.012, d - 2 * gap)
  }
  for (const x of [w * 0.31, w * 0.65]) {
    for (const [r, m, dy] of [[0.043, bronze, 0.101], [0.029, strip, 0.103]]) {
      const spot = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.002, 32), m)
      spot.position.set(x, h - dy, d * 0.25)
      spot.userData.noCast = true
      group.add(spot)
    }
  }
  if (data.kind === 'lounge') {
    const frameW = Math.min(w * 0.365, h * 0.61)
    const frameH = frameW * 0.685
    const x = w * 0.48
    const y = h * 0.628
    box(bronze, x, y, t + 0.027, frameW, frameH, 0.044).userData.soft = true
    box(white, x, y, t + 0.05, frameW - 0.029, frameH - 0.029, 0.004).userData.soft = true
    const m = new THREE.MeshStandardMaterial({ map: landscape(), roughness: 0.97 })
    box(m, x, y, t + 0.053, 0.826 * frameW, 0.514 * frameW, 0.003).userData.soft = true
  }
  if (data.kind === 'lounge' && !data.openings?.some(o => o.side === 'right')) {
    // Flush timber doors flank an open, backlit display niche.
    const inset = Math.min(0.31, w * 0.065)
    const face = w - t - inset
    const run = d * 0.82
    const pitch = run / 6
    const z0 = t + 0.012
    box(dark, face + inset / 2, (h - 0.02) / 2, z0 + run / 2, inset, h - 0.02, run)
    for (let i = 0; i < 6; i++) {
      const z = z0 + (i + 0.5) * pitch
      if (i === 0 || i > 3) box(wood, face - 0.01, h / 2, z, 0.019, h - 0.08, pitch - 0.005)
      else {
        box(wood, face - 0.01, 0.355, z, 0.019, 0.63, pitch - 0.005)
        box(wood, face - 0.01, (h + 1.78) / 2, z, 0.019, h - 1.86, pitch - 0.005)
      }
    }
    const mid = z0 + pitch * 2.5
    for (const y of [0.68, 1.18, 1.76]) {
      box(bronze, face - 0.058, y, mid, 0.12, 0.025, pitch * 3)
      if (y > 1) box(strip, face - 0.079, y - 0.017, mid, 0.045, 0.009, pitch * 3 - 0.03)
    }
    for (let i = 0; i < 6; i++) {
      const height = 0.19 + (i * 3 % 4) * 0.024
      box([white, bronze, plaster][i % 3], face - 0.069, 0.695 + height / 2,
        z0 + 1.26 * pitch + i * 0.041, 0.125, height, 0.037)
    }
    const bowl = new THREE.Mesh(new THREE.LatheGeometry([
      [0, 0], [0.07, 0.001], [0.15, 0.085], [0.146, 0.088], [0.064, 0.024], [0, 0.023]
    ].map(p => new THREE.Vector2(...p)), 48), white)
    bowl.position.set(face - 0.08, 1.195, mid + 0.1)
    group.add(bowl)
  }
  return { group, update(day, lamps = true) {
    shade(day)
    strip.color.setRGB(1, 0.73 + 0.15 * day, 0.43 + 0.31 * day).multiplyScalar(lamps ? 1 : .027)
  } }
}
