import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'

// A frame is data from the local viewer. No asset paths, filenames, executable
// Blender data, scripts or project metadata are part of the protocol.
export const frameLimit = 48 * 1024 * 1024
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const roomKinds = ['lounge', 'sleep', 'work', 'dining', 'empty', 'bath', 'kitchen', 'entry', 'balcony']
const finishKinds = ['standard', 'lamp', 'mirror', 'glass', 'cloth', 'display', 'sky']

function check(valid) {
  if (!valid) throw new TypeError('Invalid frame')
}

function fields(value, required, optional = []) {
  check(value && typeof value === 'object' && !Array.isArray(value))
  check(required.every(k => Object.hasOwn(value, k)))
  check(Object.keys(value).every(k => required.includes(k) || optional.includes(k)))
}

const range = (v, min, max) => Number.isFinite(v) && v >= min && v <= max
const integer = (v, min, max) => Number.isInteger(v) && range(v, min, max)
const vector = (v, n, bound) => Array.isArray(v) && v.length === n && v.every(x => range(x, -bound, bound))
const affine = m => vector(m, 16, 2048) && m[3] === 0 && m[7] === 0 && m[11] === 0 && m[15] === 1
const id = v => integer(v, 0, 2147483647)

function entries(value, max) {
  check(value && typeof value === 'object' && !Array.isArray(value))
  const list = Object.entries(value)
  check(list.length <= max && list.every(([k]) => id(+k) && String(+k) === k))
  return list
}

function decode(value) {
  check(typeof value === 'string' && value.length && value.length % 4 === 0)
  const data = Buffer.from(value, 'base64')
  check(data.toString('base64') === value)
  return data
}

// Accept the non-interlaced, 8-bit PNGs produced by canvas. Drop optional
// metadata and bound the decoded pixels as well as the encoded request.
function texture(value, width, height) {
  const data = decode(value)
  check(data.length >= 45 && data.subarray(0, 8).equals(pngSignature))
  check(data.readUInt32BE(16) === width && data.readUInt32BE(20) === height)
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[data[25]]
  check(channels && data[24] === 8 && !data[26] && !data[27] && !data[28])
  const kept = [pngSignature], pixels = []
  let count = 0
  for (let at = 8; at + 12 <= data.length;) {
    const length = data.readUInt32BE(at)
    const end = at + 12 + length
    const type = data.toString('latin1', at + 4, at + 8)
    check(++count <= 4096 && end <= data.length)
    if (zlib.crc32) check(zlib.crc32(data.subarray(at + 4, end - 4)) === data.readUInt32BE(end - 4))
    if (at === 8) check(type === 'IHDR' && length === 13)
    else if (type === 'IDAT') pixels.push(data.subarray(at + 8, end - 4))
    else if (type === 'IEND') {
      check(length === 0 && end === data.length && pixels.length > 0)
      const stride = width * channels + 1
      const raw = zlib.inflateSync(Buffer.concat(pixels), { maxOutputLength: stride * height })
      check(raw.length === stride * height)
      for (let i = 0; i < raw.length; i += stride) check(raw[i] <= 4)
      kept.push(data.subarray(at, end))
      return Buffer.concat(kept)
    } else {
      check(/^[a-z][a-zA-Z]{3}$/.test(type))
      at = end
      continue
    }
    kept.push(data.subarray(at, end))
    at = end
  }
  throw new TypeError('Incomplete texture')
}

function floats(value, bound, count, extra = 0) {
  const data = decode(value)
  check(data.length % 4 === 0)
  const size = data.length / 4
  if (count !== undefined) check(size === count || size === extra)
  for (let offset = 0; offset < data.length; offset += 4) {
    check(range(data.readFloatLE(offset), -bound, bound))
  }
  return size
}

function mesh(g) {
  fields(g, ['type', 'p', 'n', 'uv', 'c', 'i'])
  check(typeof g.type === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(g.type))
  const vertices = floats(g.p, 2048) / 3
  check(integer(vertices, 3, 500000))
  if (g.n !== null) floats(g.n, 1.01, vertices * 3)
  if (g.uv !== null) floats(g.uv, 10000, vertices * 2)
  if (g.c !== null) floats(g.c, 8, vertices * 3, vertices * 4)
  let triangles = vertices / 3
  if (g.i !== null) {
    const indices = decode(g.i)
    triangles = indices.length / 12
    check(integer(triangles, 1, 750000))
    for (let at = 0; at < indices.length; at += 4) check(indices.readUInt32LE(at) < vertices)
  } else check(Number.isInteger(triangles))
  return { vertices, triangles }
}

function finish(m, maps) {
  fields(m, ['kind', 'color', 'vertex', 'opacity', 'map', 'bump'],
    ['hex', 'rough', 'metal', 'surface', 'tile', 'sheer', 'emissive'])
  check(finishKinds.includes(m.kind) && vector(m.color, 3, 8) && m.color.every(c => c >= 0))
  check(typeof m.vertex === 'boolean' && range(m.opacity, 0, 1) && range(m.bump, -1, 1))
  if ('hex' in m) check(typeof m.hex === 'string' && /^[a-fA-F0-9]{6}$/.test(m.hex))
  if ('surface' in m) check(['wall', 'floor', 'wood'].includes(m.surface))
  for (const k of ['rough', 'metal']) if (k in m) check(range(m[k], 0, 1))
  for (const k of ['sheer', 'emissive']) if (k in m) check(typeof m[k] === 'boolean')
  if ('tile' in m) check(m.tile === 0 || (m.tile === 1 && m.map && m.bump))
  const tex = m.map
  if (tex === null) return
  fields(tex, ['id', 'width', 'height', 'flip', 'srgb', 'repeat'])
  check(id(tex.id) && integer(tex.width, 1, 1024) && integer(tex.height, 1, 1024))
  check(typeof tex.flip === 'boolean' && typeof tex.srgb === 'boolean' && vector(tex.repeat, 2, 1024))
  const existing = maps.get(tex.id)
  check(!existing || (existing.width === tex.width && existing.height === tex.height))
  maps.set(tex.id, tex)
}

export function validateFrame(data) {
  fields(data, ['light', 'quality', 'width', 'height', 'camera', 'proj', 'key', 'rooms',
    'objects', 'geometries', 'materials', 'textures'], ['overview','lamps'])
  for (const k of ['overview','lamps']) if (k in data) check(typeof data[k] === 'boolean')
  const { textures, ...scene } = data
  const { width, height, camera, proj, key, rooms, objects, geometries, materials } = scene
  check(['day', 'night'].includes(scene.light) && ['eco', 'standard', 'high'].includes(scene.quality))
  check(integer(width, 4, 1920) && integer(height, 4, 1920))
  check(affine(camera) && vector(key, 3, 8) && vector(proj, 16, 10000))
  if (scene.overview) check(proj[0] > 0 && range(proj[5], .00001, 100) && proj[10] < 0 &&
    proj[11] === 0 && proj[15] === 1 && proj[12] === 0 && proj[13] === 0)
  else check(proj[0] > 0 && range(proj[5], .05, 100) && proj[10] <= -1 &&
    proj[11] === -1 && proj[14] < 0 && proj[15] === 0)
  // Blender compensates for rounding when the viewer scales the image.
  // Keep this correction small even for narrow or portrait viewports.
  const aspect = proj[5] / proj[0]
  const shortSide = Math.min(width, height)
  if (shortSide > 4) check(Math.abs(aspect * height / width - 1) <= 1 / shortSide)
  check(Array.isArray(rooms) && integer(rooms.length, 1, 128))
  for (const r of rooms) {
    fields(r, ['kind', 'x', 'z', 'width', 'depth', 'height'])
    check(roomKinds.includes(r.kind) && range(r.x, -1000, 1000) && range(r.z, -1000, 1000))
    check(range(r.width, .5, 100) && range(r.depth, .5, 100) && range(r.height, 1, 20))
  }

  const maps = new Map(), files = new Map()
  for (const [, m] of entries(materials, 512)) finish(m, maps)
  let pixels = 0
  for (const [k, value] of entries(textures, 64)) {
    const map = maps.get(+k)
    check(map)
    pixels += map.width * map.height
    check(pixels <= 32 * 1024 * 1024)
    files.set(+k, texture(value, map.width, map.height))
  }
  check(maps.size === files.size)

  // Bound shared mesh storage and instanced draw complexity separately.
  const meshes = new Map()
  let vertices = 0, triangles = 0, drawn = 0
  for (const [k, g] of entries(geometries, 2048)) {
    const info = mesh(g)
    vertices += info.vertices
    triangles += info.triangles
    check(vertices <= 500000 && triangles <= 750000)
    meshes.set(+k, info)
  }
  check(Array.isArray(objects) && integer(objects.length, 1, 8192))
  for (const obj of objects) {
    fields(obj, ['geo', 'mat', 'matrix', 'room'], ['backing'])
    check(id(obj.geo) && meshes.has(obj.geo) && id(obj.mat) && Object.hasOwn(materials, obj.mat))
    check(integer(obj.room, 0, rooms.length - 1) && affine(obj.matrix))
    if ('backing' in obj) check(typeof obj.backing === 'boolean')
    if (materials[obj.mat].vertex) check(geometries[obj.geo].c !== null)
    drawn += meshes.get(obj.geo).triangles
    check(drawn <= 2000000)
  }
  return { scene, textures: files }
}

export async function writeFrame({ scene, textures }, dir, signal) {
  const options = { flag: 'wx', mode: 0o600, signal }
  for (const [key, bytes] of textures) {
    await writeFile(path.join(dir, 'tex-' + key + '.png'), bytes, options)
  }
  const file = path.join(dir, 'scene.json')
  await writeFile(file, JSON.stringify(scene), options)
  return file
}
