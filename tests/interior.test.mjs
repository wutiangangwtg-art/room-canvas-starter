import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { furnish } from '../src/furnish.js'
import { contactPass } from '../src/lighting.js'
import { interior } from '../src/interior.js'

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
