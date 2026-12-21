import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import example from '../example/project.json' with { type: 'json' }
import { addFixtures } from '../src/fixtures.js'
import { connectedAreas } from '../src/openings.js'
import { furnish } from '../src/furnish.js'
import { contactPass, roomDaylight } from '../src/lighting.js'
import { interior, fittedCeiling } from '../src/interior.js'

test('会客区几何在房间范围内，桌面与木材联动，夜间灯罩亮起', () => {
  const room = { width: 4.8, depth: 4.1, height: 2.8, kind: 'lounge' }
  const furniture = new THREE.Group()
  const timber = new THREE.MeshStandardMaterial()
  const setup = furnish(furniture, room, timber)
  const bounds = new THREE.Box3().setFromObject(furniture, true)
  assert.ok(bounds.min.x > 0 && bounds.max.x < room.width)
  assert.ok(bounds.min.y > -0.003 && bounds.max.y < room.height)
  assert.ok(bounds.min.z > 0 && bounds.max.z < room.depth)
  const materials = new Set()
  furniture.traverse(m => {
    if (!m.isMesh) return
    materials.add(m.material)
    for (const v of m.geometry.getAttribute('position').array) assert.ok(Number.isFinite(v))
  })
  assert.ok(materials.has(timber))
  const shade = [...materials].find(m => m.emissiveMap)
  setup.light(1)
  const daytime = shade.emissiveIntensity
  setup.light(0)
  assert.ok(shade.emissiveIntensity > daytime)
})

test('空房间及过窄的房间不附加窗景与装饰', () => {
  for (const [kind, width] of [['empty', 5], ['lounge', 1.8]]) {
    const obj = interior({ width, depth: 3, height: 2.7, kind }, .055, null)
    assert.equal(obj.group.children.length, 0)
    assert.doesNotThrow(() => obj.update(0.6))
  }
})

test('接触阴影仅按需计算，渲染异常时恢复之前的材质和目标', () => {
  const scene = new THREE.Scene()
  const view = new THREE.PerspectiveCamera()
  const prior = new THREE.MeshStandardMaterial()
  scene.overrideMaterial = prior
  let current = null
  const renderer = {
    shadowMap: { enabled: true },
    getDrawingBufferSize: size => size.set(1800, 900),
    getRenderTarget: () => current,
    setRenderTarget: target => { current = target },
    render() { throw Error('test') }
  }
  const pass = contactPass(renderer)
  pass.prepare(scene, view, false)
  assert.equal(pass.uniforms.rcView.value.z, 0)
  assert.throws(() => pass.prepare(scene, view, true), /test/)
  assert.equal(current, null)
  assert.equal(scene.overrideMaterial, prior)
  assert.equal(renderer.shadowMap.enabled, true)
  renderer.render = () => {}
  pass.prepare(scene, view, true)
  assert.ok(pass.uniforms.rcView.value.z > 0)
  pass.prepare(scene, view, false)
  assert.equal(pass.uniforms.rcView.value.z, 0)
  pass.dispose()
})

test('横厅共用阳台窗光，书房和双卫按各自外窗取光', () => {
  const source = roomDaylight(example.rooms, connectedAreas(example.rooms))
  const info = id => source(example.rooms.find(room => room.id === id))
  assert.deepEqual(info('lounge').pos, info('balcony').pos)
  assert.deepEqual(info('lounge').pos, info('dining').pos)
  assert.equal(info('lounge').key.x, -1)
  assert.equal(info('work').key.x, 1)
  assert.equal(info('bath').key.x, 1)
  assert.equal(info('ensuite').key.z, -1)
  assert.equal(info('lounge').bounds.y, 0)
  for (const room of example.rooms.filter(r => ['work', 'bath'].includes(r.kind))) {
    assert.ok(fittedCeiling(room))
    assert.ok(source(room).pos.z > 0)
  }
})

function heightAt(root, x, z, start = 1) {
  root.updateMatrixWorld(true)
  const ray = new THREE.Raycaster(new THREE.Vector3(x, start, z), new THREE.Vector3(0, -1, 0))
  return ray.intersectObject(root)[0]?.point.y
}

test('书房保持正常桌高，书架随室内视角显示并共用木饰面', () => {
  const room = example.rooms.find(r => r.kind === 'work')
  const group = new THREE.Group()
  const wood = new THREE.MeshStandardMaterial()
  const setup = furnish(group, room, wood)
  assert.equal(setup.scale, 1)
  assert.ok(Math.abs(heightAt(group, .29, .695) - .75) < .002)
  assert.equal(setup.detail.visible, false)
  let shared = false
  setup.detail.traverse(mesh => { if (mesh.material === wood) shared = true })
  assert.ok(shared)
  setup.light(.5)
  const bounds = new THREE.Box3().setFromObject(group, true)
  assert.ok(bounds.min.x > 0 && bounds.max.x < room.width && bounds.max.z < room.depth)
})

test('两间卫生间的盆底低于盆沿，镜面朝向室内', () => {
  for (const room of example.rooms.filter(r => r.kind === 'bath')) {
    const group = new THREE.Group()
    const mounted = addFixtures(group, room, new THREE.MeshStandardMaterial())
    const mirror = mounted.getObjectByName('vanity-mirror')
    assert.ok(mirror.userData.bathMirror)
    assert.ok(mirror.getWorldDirection(new THREE.Vector3()).z > .999)
    const rim = heightAt(group, .16, .32)
    const bottom = heightAt(group, .50, .35)
    assert.ok(rim > .85 && bottom > .7 && rim - bottom > .09)
    assert.ok(new THREE.Box3().setFromObject(group, true).max.y < room.height)
  }
})
