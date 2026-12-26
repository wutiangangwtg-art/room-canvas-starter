import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { captureFrame } from '../src/frame.js'
import { validateFrame } from '../scripts/frame.mjs'

function room(kind, x) {
  const data = { kind, x, z: 1, width: 4, depth: 3, height: 2.8, name: 'local-only', drawing: 'local-only.pdf' }
  const root = new THREE.Group()
  root.position.set(x, 0, 1)
  return { data, root, key: new THREE.Vector3(1, .475, .38) }
}

function setup() {
  const active = room('work', 4)
  const rooms = [room('lounge', 0), active, room('bath', 8)]
  rooms[2].root.visible = false
  const camera = new THREE.PerspectiveCamera(63, 1.5, .02, 50)
  camera.position.set(6, 1.15, 3.7)
  camera.rotation.set(.18, .27, 0)
  camera.projectionMatrix.elements[9] = -.13
  return { active, rooms, camera, width: 1200, height: 800, light: 1, quality: 'standard' }
}

test('精渲保留当前视角、移轴、连通空间及每个实例的世界变换，省略资料字段', () => {
  const input = setup()
  const mat = new THREE.MeshStandardMaterial({ color: 0x6c5840 })
  mat.name = 'local-only'
  mat.userData.surface = 'wood'
  const g = new THREE.BoxGeometry()
  const group = new THREE.InstancedMesh(g, mat, 2)
  group.position.set(0, .2, .5)
  group.setMatrixAt(0, new THREE.Matrix4().makeTranslation(.2, 0, 0))
  group.setMatrixAt(1, new THREE.Matrix4().makeTranslation(.7, 0, 0))
  input.active.root.add(group)
  input.rooms[0].root.add(new THREE.Mesh(g, mat))
  input.rooms[2].root.add(new THREE.Mesh(g, mat))
  const json = JSON.stringify(captureFrame(input))
  assert.doesNotMatch(json, /local-only/)
  const { scene } = validateFrame(JSON.parse(json))
  assert.deepEqual(scene.rooms.map(r => r.kind), ['work', 'lounge'])
  assert.deepEqual(scene.camera, input.camera.matrixWorld.toArray())
  assert.deepEqual(scene.proj, input.camera.projectionMatrix.toArray())
  assert.deepEqual(scene.key, [1, .475, .38])
  assert.deepEqual([scene.width, scene.height], [1320, 880])
  assert.deepEqual(scene.objects.map(o => o.room), [0, 0, 1])
  assert.deepEqual(scene.objects.map(o => o.matrix[12].toFixed(1)), ['4.2', '4.7', '0.0'])
  assert.equal(scene.objects[0].matrix[14], 1.5)
  assert.equal(Object.keys(scene.geometries).length, 1)
  assert.equal(Object.keys(scene.materials).length, 1)
  assert.equal(scene.materials[mat.id].surface, 'wood')
  assert.equal(scene.materials[mat.id].hex, '6c5840')
  const bytes = Buffer.from(scene.geometries[g.id].i, 'base64')
  assert.equal(bytes.length, g.index.count * 4)
  assert.equal(bytes.readUInt32LE(4), g.index.getX(1))
})

test('只输出相应时段的窗景与实际灯具，保留镜面、纱帘、灯罩和玻璃语义', () => {
  const input = setup()
  const g = new THREE.PlaneGeometry()
  const add = mat => {
    const mesh = new THREE.Mesh(g, mat)
    input.active.root.add(mesh)
    return mesh
  }
  const day = add(new THREE.MeshBasicMaterial())
  const night = add(new THREE.MeshBasicMaterial())
  day.material.userData.sky = 'day'
  night.material.userData.sky = 'night'
  add(new THREE.MeshBasicMaterial()).material.userData.curtain = 'sheer'
  add(new THREE.MeshStandardMaterial({ transparent: true, opacity: .16 }))
  add(new THREE.MeshStandardMaterial()).userData.bathMirror = true
  add(new THREE.MeshStandardMaterial()).userData.backing = true
  add(new THREE.MeshStandardMaterial({ emissiveMap: new THREE.Texture() }))
  add(new THREE.MeshBasicMaterial())
  add(new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending }))
  add(new THREE.MeshBasicMaterial()).visible = false
  for (const light of [0, 1]) {
    const frame = captureFrame({ ...input, light })
    const { scene } = validateFrame(JSON.parse(JSON.stringify(frame)))
    assert.equal(scene.light, light ? 'day' : 'night')
    assert.equal(scene.materials[(light ? day : night).material.id].kind, 'sky')
    const m = Object.values(scene.materials)
    assert.deepEqual(m.map(item => item.kind), ['sky', 'cloth', 'glass', 'mirror', 'standard', 'standard', 'lamp'])
    assert.ok(m[1].sheer && m[5].emissive && scene.objects[4].backing)
  }
})

test('三档输出保留竖屏构图，拒绝无标记的正交视角和未稳定的日夜切换', () => {
  const input = setup()
  input.width = 600
  input.height = 1200
  input.camera.aspect = .5
  input.camera.updateProjectionMatrix()
  for (const [quality, length] of [['eco', 960], ['standard', 1320], ['high', 1680]]) {
    const frame = captureFrame({ ...input, quality })
    assert.deepEqual([frame.width, frame.height], [length / 2, length])
  }
  for (const patch of [{ active: null }, { camera: new THREE.OrthographicCamera() }, { light: .2 },
    { quality: 'other' }, { height: 0 }]) {
    assert.throws(() => captureFrame({ ...input, ...patch }), /画面稳定/)
  }
})

test('全屋取景保留正交投影、日照方向及关灯状态，禁止互换相机类型', () => {
  const input = setup()
  input.active.root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()))
  input.camera = new THREE.OrthographicCamera(-6, 6, 4, -4, .1, 100)
  input.camera.position.set(6, 10, 8)
  input.camera.lookAt(4, 0, 3)
  assert.throws(() => captureFrame(input))
  const key = [.31, .72, -.54]
  const data = JSON.parse(JSON.stringify(captureFrame({ ...input, overview:true, lamps:false, key })))
  const { scene } = validateFrame(data)
  assert.equal(scene.overview, true)
  assert.equal(scene.lamps, false)
  assert.deepEqual(scene.key, key)
  assert.deepEqual(scene.proj, input.camera.projectionMatrix.toArray().map(n => n + 0))
  assert.throws(() => validateFrame({ ...data, overview:false }))
  assert.throws(() => validateFrame({ ...data, lamps:'on' }))
  assert.throws(() => validateFrame({ ...data, proj:setup().camera.projectionMatrix.toArray() }))
})
