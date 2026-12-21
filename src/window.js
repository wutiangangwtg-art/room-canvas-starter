import * as THREE from 'three'

// Both skies share the same silhouettes. Only the colours and lit windows change.
export function skyline(night, seed, frosted = false) {
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const sheet = () => {
    const canvas = document.createElement('canvas')
    canvas.width = 448
    canvas.height = 384
    return canvas.getContext('2d', { alpha: false })
  }
  const ctx = sheet()
  const sky = ctx.createLinearGradient(0, 0, 0, 384)
  sky.addColorStop(0, night ? '#131d32' : '#bed1df')
  sky.addColorStop(0.5, night ? '#43516a' : '#f7f6ed')
  sky.addColorStop(0.7, night ? '#77635f' : '#efe4d5')
  sky.addColorStop(1, night ? '#273344' : '#bac2be')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 448, 384)
  for (let layer = 0; layer < 4; layer++) {
    const base = 247 + layer * 48
    const width = 8 + layer * 7
    for (let x = -6; x < 448;) {
      const w = width * (0.6 + random())
      const y = base - 22 - 66 * random() ** 2 - 27 * random() ** 7
      ctx.globalAlpha = 0.28 + 0.13 * layer + 0.18 * random()
      ctx.fillStyle = night ? '#101d2f' : '#83939b'
      ctx.fillRect(x, y, w, 400 - y)
      ctx.fillRect(x + w * 0.22, y - 6 * random(), w * 0.5, 6)
      ctx.fillStyle = night ? '#475265' : '#efe7d9'
      ctx.globalAlpha = 0.14 + 0.22 * random()
      ctx.fillRect(x, y, w * (0.2 + 0.5 * random()), 400 - y)
      const spacing = 3 + layer
      for (let row = y + 3; row < Math.min(base + 22, 384); row += spacing) {
        for (let col = x + 1; col < x + w - 2; col += spacing) {
          if (random() > 0.34) continue
          ctx.fillStyle = night ? (col % 3 < 1 ? '#c8e3ff' : '#ffe0a6') : '#73808a'
          ctx.globalAlpha = night ? 0.45 + 0.5 * random() : 0.07 + 0.09 * random()
          ctx.fillRect(col, row, spacing * 0.58, spacing * 0.42)
        }
      }
      x += w + 4 * random()
    }
  }
  // Soften the distant buildings before uploading the two static textures.
  const blur = sheet()
  blur.fillStyle = night ? '#2b394b' : '#fdfbf4'
  blur.fillRect(0, 0, 448, 384)
  blur.globalAlpha = night ? 0.97 : 0.66
  blur.filter = frosted ? 'blur(24px)' : night ? 'blur(2.8px)' : 'blur(4.8px)'
  blur.drawImage(ctx.canvas, -30, -30, 508, 444)
  const texture = new THREE.CanvasTexture(blur.canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// Slats are a single draw call. Keep the desk and window sill clear.
export function studyBlind(parent, x, z, width, low, high) {
  const step = .042
  const count = Math.max(1, Math.floor((high - low) * .42 / step))
  const slats = new THREE.InstancedMesh(
    new THREE.BoxGeometry(.044, .0028, width - .02),
    new THREE.MeshStandardMaterial({ color: 0xe9e1d3, roughness: .67 }), count)
  const pose = new THREE.Matrix4().makeRotationZ(.36)
  for (let i = 0; i < count; i++) slats.setMatrixAt(i, pose.setPosition(x, high - .04 - i * step, z))
  parent.add(slats)
  const cord = new THREE.MeshStandardMaterial({ color: 0x807668, roughness: .85 })
  const threads = new THREE.CylinderGeometry(.002, .002, count * step + .03, 6)
  for (const sign of [-1, 1]) {
    const thread = new THREE.Mesh(threads, cord)
    thread.position.set(x - .021, high - count * step * .5 - .015, z + sign * width * .345)
    thread.userData.noCast = true
    parent.add(thread)
  }
}

export function addWindow(root, data, t) {
  const { depth, height } = data
  const w = depth * 0.71, h = height * 0.9
  const z = depth * 0.485, y = height * 0.49
  const seed = Math.round(1000 * (depth + data.width))
  function put(shape, material, x, y, z) {
    const mesh = new THREE.Mesh(shape, material)
    mesh.position.set(x, y, z)
    mesh.userData.noCast = true
    root.add(mesh)
    return mesh
  }

  const pane = new THREE.PlaneGeometry(w, h)
  pane.rotateY(Math.PI / 2)
  const dusk = new THREE.MeshBasicMaterial({ map: skyline(true, seed), toneMapped: false })
  const sky = new THREE.MeshBasicMaterial({
    map: skyline(false, seed), toneMapped: false, transparent: true, depthWrite: false
  })
  dusk.userData.sky = 'night'
  sky.userData.sky = 'day'
  put(pane, dusk, t + 0.007, y, z)
  put(pane, sky, t + 0.008, y, z).renderOrder = 1

  const bronze = new THREE.MeshStandardMaterial({ color: 0x474440, roughness: 0.46, metalness: 0.22 })
  const trim = new THREE.MeshStandardMaterial({ color: 0xeee7d9, roughness: 0.71 })
  const block = new THREE.BoxGeometry()
  function bar(material, x, y, z, a, b, c) {
    put(block, material, t + x, y, z).scale.set(a, b, c)
  }
  for (const sign of [-1, 1]) {
    bar(bronze, 0.023, y + sign * (h / 2 - 0.017), z, 0.04, 0.034, w)
    bar(bronze, 0.023, y, z + sign * (w / 2 - 0.016), 0.04, h - 0.068, 0.032)
    bar(bronze, 0.021, y, z + sign * w * 0.227, 0.027, h - 0.068, 0.024)
  }
  bar(trim, 0.04, y - h / 2 - 0.012, z, 0.079, 0.024, w + 0.046)
  bar(trim, 0.082, height - 0.038, z, 0.143, 0.076, depth * 0.85)

  // Pleated linen in front of a lighter sheer. Vertex shading keeps the folds
  // legible under backlight without requiring another shadow pass.
  const linen = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
  const voile = new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false
  })
  linen.userData.curtain = 'linen'
  voile.userData.curtain = 'sheer'
  voile.forceSinglePass = true
  function hang(sign, sheer) {
    const span = depth * (sheer ? 0.235 : 0.148)
    const folds = THREE.MathUtils.clamp(Math.round(span / (sheer ? 0.133 : 0.091)), 3, 12)
    const shape = new THREE.PlaneGeometry(1, 1, folds * 14, 14)
    const { position, uv } = shape.attributes
    const colours = []
    for (let i = 0; i < position.count; i++) {
      const u = uv.getX(i), drop = 1 - uv.getY(i)
      const phase = u * Math.PI * 2 * folds + 0.32 * Math.sin(17 * u + sign)
        + drop * (0.6 * Math.sin(12 * u) - 0.32)
      const crest = Math.cos(phase)
      const fold = crest + 0.13 * Math.sin(2 * phase + 0.8)
      const reach = u * span * (0.93 + 0.07 * drop)
      const x = t + (sheer ? 0.089 : 0.132) + fold * (sheer ? 0.014 : 0.019)
      const y = height - 0.059 - (height - 0.081) * drop + 0.007 * fold * drop
      const zPos = z + sign * (depth * (sheer ? 0.37 : 0.412) - reach)
      position.setXYZ(i, x, y, zPos)
      const value = (0.78 + 0.16 * crest + 0.067 * Math.sin(phase) + 0.04 * Math.sin(11 * u))
        * (1 - 0.19 * Math.exp(-19 * drop) - 0.09 * drop ** 8)
      colours.push(value, value, value, sheer ? 0.54 + 0.2 * (1 - crest) : 1)
    }
    shape.setAttribute('color', new THREE.Float32BufferAttribute(colours, 4))
    shape.computeVertexNormals()
    const curtain = put(shape, sheer ? voile : linen, 0, 0, 0)
    if (sheer) curtain.renderOrder = 2
  }
  for (const side of [-1, 1]) {
    hang(side, false)
    hang(side, true)
  }

  const lit = new THREE.Color(0xfff9ef)
  const warm = new THREE.Color(0xc9ae92)
  const cool = new THREE.Color(0x958d88)
  function update(day) {
    sky.opacity = day
    linen.color.lerpColors(warm, lit, day)
    voile.color.lerpColors(cool, lit, day)
  }
  update(1)
  return update
}
