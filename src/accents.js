import * as THREE from 'three'

const V = THREE.Vector3
const tau = Math.PI * 2
const { lerp, clamp } = THREE.MathUtils

// Build one indexed mesh per finish. A patch can be a ring of the lamp,
// a section of bark, or an entire folded leaf.
function batch() {
  const pos = [], colors = [], uv = [], indices = []
  function patch(columns, rows, sample) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= columns; i++) {
        const [p, color, t = j / rows, s = i / columns] = sample(i / columns, j / rows, j)
        pos.push(p.x, p.y, p.z)
        colors.push(color.r, color.g, color.b)
        uv.push(s, t)
        if (!i || !j) continue
        const d = pos.length / 3 - 1
        const a = d - columns - 2
        indices.push(a, a + 1, d, a, d, d - 1)
      }
    }
  }
  function lathe(profile, n = 48, fold = 0) {
    patch(n, profile.length - 1, (u, t, j) => {
      const [radius, y, color, height = t] = profile[j]
      const r = radius + fold * Math.cos(u * tau * 56)
      return [new V(Math.sin(u * tau) * r, y, Math.cos(u * tau) * r), new THREE.Color(color), height]
    })
  }
  function place(parent, x, z, options) {
    const geometry = new THREE.BufferGeometry()
    for (const [k, values, n] of [['position', pos, 3], ['color', colors, 3], ['uv', uv, 2]]) {
      geometry.setAttribute(k, new THREE.Float32BufferAttribute(values, n))
    }
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, ...options })
    const mesh = new THREE.Mesh(geometry, mat)
    mesh.position.set(x, 0, z)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mat
  }
  return { patch, lathe, place }
}

function grain(width, height, sample) {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const intensity = Math.round(255 * clamp(sample(x / width, y / height), 0, 1))
      data[i] = data[i + 1] = data[i + 2] = intensity
      data[i + 3] = 255
    }
  }
  const map = new THREE.DataTexture(data, width, height)
  map.wrapS = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}

function addTree(layout, random) {
  const x = -1.795, z = 0.56
  const pot = batch()
  const stone = 0xc2b7a5
  pot.lathe([
    [0, 0, 0x574d42], [0.115, 0, 0x63564a], [0.116, 0.014, 0x756658],
    [0.122, 0.018, 0x8c7e70], [0.157, 0.048, 0xa69b8a], [0.177, 0.083, 0xbaad9c],
    [0.188, 0.132, stone], [0.193, 0.188, stone], [0.19, 0.243, stone],
    [0.181, 0.281, stone], [0.167, 0.297, stone], [0.161, 0.30, 0xd1c4b1],
    [0.151, 0.299, 0xccbfac], [0.149, 0.292, 0x92816d], [0.155, 0.267, 0x65594c],
    [0.154, 0.266, 0x41362b], [0.08, 0.273, 0x605341], [0, 0.271, 0x483a2d]
  ], 64)
  const speckle = grain(384, 160, (u, v) =>
    0.93 + 0.036 * Math.sin(tau * (57 * v + 0.12 * Math.sin(tau * u))) +
    (random() - 0.5) * 0.15 - (random() < 0.023 ? 0.38 : 0))
  pot.place(layout, x, z, { map: speckle, bumpMap: speckle, bumpScale: 0.0025, roughness: 0.88 })

  const bark = batch(), leaves = batch()
  const tones = [0x526330, 0x6a783c, 0x7d8a4e, 0x485b35, 0x637341, 0x879353]
  function leaf(base, angle, elevation, size) {
    const dir = new V(Math.cos(angle), elevation, Math.sin(angle)).normalize()
    const across = new V(-Math.sin(angle), 0, Math.cos(angle))
    const roll = (random() - 0.5) * 1.8
    const width = size * (0.13 + random() * 0.09)
    const tone = new THREE.Color(tones[Math.floor(random() * tones.length)])
    const arch = size * (0.1 + random() * 0.15)
    leaves.patch(2, 5, (u, t) => {
      const blade = Math.sin(Math.PI * t) ** 0.7
      const w = (u * 2 - 1) * width * (blade + 0.015)
      const side = across.clone().applyAxisAngle(dir, roll + 0.52 * t)
      const point = base.clone().addScaledVector(dir, size * t).addScaledVector(side, w)
      point.y += arch * 4 * t * (1 - t) - Math.abs(w) * 0.32
      return [point, tone.clone().multiplyScalar((0.72 + 0.32 * t) * (u === 0.5 ? 1.14 : 0.93))]
    })
  }

  function branch(points, radius, tip, count = 0) {
    const path = new THREE.CatmullRomCurve3(points)
    const color = new THREE.Color(radius > 0.009 ? 0x655140 : 0x716343)
    const segments = (points.length - 1) * 3
    const rings = path.getPoints(segments).map((center, i) => {
      const axis = path.getTangent(i / segments)
      const side = new V(axis.y, -axis.x, 0).normalize()
      return { center, side, front: side.clone().cross(axis) }
    })
    bark.patch(radius > 0.009 ? 9 : 5, segments, (u, t, j) => {
      const { center, side, front } = rings[j]
      const relief = (random() - 0.5) * 0.22
      const r = lerp(radius, tip, t) * (u === 0 || u === 1 ? 1 : 1 + relief)
      const p = center.clone().addScaledVector(side, r * Math.sin(tau * u))
        .addScaledVector(front, r * Math.cos(tau * u))
      return [p, color.clone().multiplyScalar(0.7 + random() * 0.52)]
    })
    let phase = random() * tau
    for (let i = 1; i <= count; i++) {
      const t = 0.39 + 0.61 * i / count
      const p = path.getPoint(t)
      for (let side = 0; side < 2; side++) {
        leaf(p, phase + side * Math.PI + random() * 0.43, random() * 1.3 - 0.44 + 0.38 * t,
          (0.072 + random() * 0.055) * (1.22 - t * 0.36))
      }
      phase += 1.42 + random() * 0.3
    }
    return path
  }

  // Branch anchors stay on the curved leaders. Open up the crown over the
  // armrest, leaving the low portion of the trunk visible from the room.
  const trunk = branch([
    new V(0, 0.26, 0), new V(-0.027, 0.41, 0.032), new V(0.003, 0.59, 0.027),
    new V(0.016, 0.76, -0.011), new V(-0.022, 0.99, -0.043), new V(0.073, 1.19, 0.036),
    new V(0.084, 1.37, 0.061), new V(0.131, 1.64, -0.022), new V(0.27, 1.836, -0.065)
  ], 0.022, 0.002, 4)
  const leaders = [
    [0.22, -0.16, 1.18, 0.155], [0.30, 0.058, 1.21, -0.295],
    [0.57, 0.435, 1.50, 0.074], [0.52, -0.127, 1.596, -0.146],
    [0.62, 0.074, 1.476, 0.313], [0.73, 0.365, 1.699, -0.204],
    [0.805, -0.034, 1.78, 0.075]
  ]
  for (const [at, dx, dy, dz] of leaders) {
    const a = trunk.getPoint(at), b = new V(dx, dy, dz)
    const bend = a.clone().lerp(b, 0.52)
    bend.x += random() * 0.085 - 0.046
    bend.y += dx > 0.40 ? 0.035 : -0.077
    bend.z += random() * 0.12 - 0.06
    const arm = branch([a, bend, b], 0.0095 - at * 0.005, 0.0014, 5)
    for (let i = 0; i < 3; i++) {
      const start = arm.getPoint(0.32 + 0.22 * i)
      const end = start.clone().add(new V(random() * 0.31 - 0.135, random() * 0.16 + 0.07, random() * 0.36 - 0.18))
      end.x = clamp(end.x, -0.145, end.y < 1.18 ? 0.104 : 0.42)
      const elbow = start.clone().lerp(end, 0.54)
      elbow.y -= 0.04
      branch([start, elbow, end], 0.0036, 0.0012, 4)
    }
  }
  bark.place(layout, x, z, { roughness: 0.91 })
  const veins = grain(32, 96, (u, v) => {
    const side = Math.abs(u - 0.5)
    const vein = Math.cos(tau * (v * 8 - side * 2.4))
    return side < 0.027 ? 1 : 0.8 + (vein > 0.925 ? 0.13 : 0) + random() * 0.1
  })
  leaves.place(layout, x, z, { map: veins, roughness: 0.57, side: THREE.DoubleSide })
}

function addLamp(layout, random) {
  const x = 1.58, z = 0.53
  const metal = batch()
  const bronze = 0x8b6842, dark = 0x3d3228, trim = 0xbd9561
  metal.lathe([
    [0, 0, dark], [0.135, 0, dark], [0.136, 0.006, dark], [0.145, 0.009, bronze],
    [0.145, 0.02, dark], [0.143, 0.024, bronze], [0.12, 0.027, dark], [0.04, 0.03, dark],
    [0.034, 0.033, trim], [0.031, 0.044, bronze], [0.024, 0.053, bronze],
    [0.012, 0.055, dark], [0.011, 0.13, dark], [0.011, 0.137, trim], [0.009, 0.14, bronze],
    [0.009, 1.17, bronze], [0.012, 1.172, trim], [0.012, 1.183, bronze], [0.01, 1.185, dark],
    [0.01, 1.258, dark], [0.018, 1.267, trim], [0.023, 1.302, bronze], [0, 1.304, dark]
  ])
  for (let i = 0; i < 3; i++) {
    const dir = new V(Math.sin(tau * i / 3), 0, Math.cos(tau * i / 3))
    const across = new V(dir.z, 0, -dir.x)
    metal.patch(6, 1, (u, t) => {
      const p = dir.clone().multiplyScalar(lerp(0.018, 0.235, t))
      p.y = lerp(1.284, 1.258, t) + 0.002 * Math.sin(u * tau)
      p.addScaledVector(across, 0.002 * Math.cos(u * tau))
      return [p, new THREE.Color(bronze)]
    })
  }
  metal.place(layout, x, z, { roughness: 0.38, metalness: 0.52 })

  const linen = batch()
  const ivory = 0xfff4dd, hem = 0xdac6a0
  linen.lathe([
    [0.232, 1.253, hem, 0], [0.241, 1.25, hem, 0.01],
    [0.241, 1.257, ivory, 0.025], [0.147, 1.534, ivory, 0.98],
    [0.146, 1.54, hem, 0.99], [0.139, 1.538, hem, 1]
  ], 224, 0.005)
  // Frosted diffuser above the bronze socket.
  linen.patch(24, 10, (u, t) => {
    const r = 0.045 * Math.sin(Math.PI * t)
    const p = new V(Math.sin(u * tau) * r, 1.35 - 0.055 * Math.cos(Math.PI * t), Math.cos(u * tau) * r)
    return [p, new THREE.Color(ivory), 0.5, 0]
  })
  const fabric = grain(448, 160, (u, v) => {
    const pleat = 0.78 + 0.18 * Math.cos(56 * tau * u)
    const weave = 0.955 + 0.035 * Math.cos(v * tau * 69) + (random() - 0.5) * 0.14
    return pleat * weave * (0.93 + 0.07 * Math.sin(v * Math.PI))
  })
  const shade = linen.place(layout, x, z, { map: fabric, emissiveMap: fabric, side: THREE.DoubleSide,
    roughness: 0.97, emissive: 0xffc680, emissiveIntensity: 0.035 })
  return (day, lamps = true) => { shade.emissiveIntensity = lamps ? lerp(1.75, 0.035, clamp(day, 0, 1)) : 0 }
}

export function addAccents(layout) {
  let seed = 127
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  addTree(layout, random)
  return addLamp(layout, random)
}
