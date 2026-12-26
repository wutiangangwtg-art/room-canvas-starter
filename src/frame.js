import { AdditiveBlending, Matrix4, SRGBColorSpace } from 'three'

const edges = { eco: 960, standard: 1320, high: 1680 }
const pngPrefix = 'data:image/png;base64,'

function kind(mesh) {
  const mat = mesh.material
  if (mesh.isReflector || mesh.userData.bathMirror) return 'mirror'
  if (mat.userData.sky) return 'sky'
  if (mat.userData.curtain) return 'cloth'
  if (mat.isMeshBasicMaterial) return mat.map ? 'display' : 'lamp'
  return mat.transparent ? 'glass' : 'standard'
}

// Only send texture pixels. Never include the source URL, name or file metadata.
function encodeTexture(map) {
  const img = map.image
  const width = img.naturalWidth || img.width, height = img.naturalHeight || img.height
  const scale = Math.min(1, 1024 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  let source = img
  if (map.isDataTexture) {
    // The generated textiles and screen artwork use 8-bit RGBA data.
    source = scale === 1 ? canvas : document.createElement('canvas')
    source.width = width
    source.height = height
    const pixels = new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.byteLength)
    source.getContext('2d').putImageData(new ImageData(pixels, width, height), 0, 0)
  }
  if (source !== canvas) canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/png')
  if (!url.startsWith(pngPrefix)) throw Error('无法读取材质贴图。')
  return { width: canvas.width, height: canvas.height, png: url.slice(pngPrefix.length) }
}

function binary(array) {
  if (!array) return null
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
  if (bytes.toBase64) return bytes.toBase64()
  // Chunks must end on three-byte boundaries to avoid interior padding.
  let data = ''
  for (let i = 0; i < bytes.length; i += 12288) {
    data += btoa(String.fromCharCode(...bytes.subarray(i, i + 12288)))
  }
  return data
}

function geometry(g) {
  const { position, normal, uv, color } = g.attributes
  return {
    type: 'Mesh', p: binary(position.array), n: binary(normal?.array),
    uv: binary(uv?.array), c: binary(color?.array), i: g.index ? binary(new Uint32Array(g.index.array)) : null
  }
}

// Capture a settled indoor view or a sectioned orthographic overview.
// Share buffers between instances, while retaining each object's world pose.
export function captureFrame({ rooms, active, camera, light, quality, width, height, overview = false, lamps = true, key }) {
  if (!active?.root.visible || !(overview ? camera?.isOrthographicCamera : camera?.isPerspectiveCamera) || ![0, 1].includes(light) ||
      !Object.hasOwn(edges, quality) || ![width, height].every(n => Number.isFinite(n) && n > 0)) {
    throw Error('请等待实景画面稳定后再试。')
  }
  const scale = edges[quality] / Math.max(width, height)
  const visible = [active, ...rooms.filter(r => r !== active && r.root.visible)]
  const geometries = {}, materials = {}, objects = [], textures = {}
  const maps = new Map()
  let remaining = 48 * 1024 * 1024
  function account(bytes) {
    remaining -= bytes
    if (remaining < 0) throw Error('当前房间数据过大，请精简贴图或模型。')
  }
  function texture(map) {
    if (!map) return null
    if (!maps.has(map)) {
      if (maps.size === 64) throw Error('贴图数量过多，请精简后再试。')
      const { width, height, png } = encodeTexture(map)
      account(png.length)
      textures[map.id] = png
      maps.set(map, { id: map.id, width, height, repeat: map.repeat.toArray(), flip: map.flipY,
        srgb: map.colorSpace === SRGBColorSpace })
    }
    return maps.get(map)
  }

  const time = light ? 'day' : 'night'
  const instance = new Matrix4()
  for (const [room, { root }] of visible.entries()) {
    root.updateWorldMatrix(true, true)
    root.traverseVisible(mesh => {
      if (!mesh.isMesh) return
      const { geometry: g, material: m } = mesh
      // The additive shelf wash is approximated in the browser. Cycles uses the LED strip.
      if (!m.visible || m.blending === AdditiveBlending || (m.userData.sky && m.userData.sky !== time)) return
      if (!geometries[g.id]) {
        const data = geometry(g)
        for (const value of Object.values(data)) account(value?.length ?? 0)
        geometries[g.id] = data
      }
      if (!materials[m.id]) {
        materials[m.id] = {
          kind: kind(mesh), hex: m.color?.getHexString(), color: m.color?.toArray() ?? [1, 1, 1],
          rough: m.roughness, metal: m.metalness, opacity: m.opacity, vertex: m.vertexColors,
          surface: m.userData.surface, tile: m.userData.tile?.value, map: texture(m.map),
          bump: m.bumpMap ? m.bumpScale : 0,
          sheer: m.userData.curtain === 'sheer', emissive: !!m.emissiveMap
        }
      }
      const count = mesh.isInstancedMesh ? mesh.count : 1
      for (let i = 0; i < count; i++) {
        if (mesh.isInstancedMesh) {
          mesh.getMatrixAt(i, instance)
          instance.premultiply(mesh.matrixWorld)
        }
        const matrix = (mesh.isInstancedMesh ? instance : mesh.matrixWorld).toArray()
        objects.push({ geo: g.id, mat: m.id, matrix, room, backing: !!mesh.userData.backing })
      }
    })
  }
  camera.updateWorldMatrix(true, false)
  return {
    width: Math.max(4, Math.round(width * scale)), height: Math.max(4, Math.round(height * scale)),
    ...(overview ? { overview: true } : {}), ...(!lamps ? { lamps: false } : {}),
    light: time, quality, camera: camera.matrixWorld.toArray(), proj: camera.projectionMatrix.toArray(),
    key: key ?? (overview ? [-.74, 1.28, .53] : active.key.toArray()), rooms: visible.map(({ data: { kind, x, z, width, depth, height } }) =>
      ({ kind, x, z, width, depth, height })),
    objects, materials, geometries, textures
  }
}
