import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { OBB } from 'three/addons/math/OBB.js'
import { cabinetControls, cabinetParts, cabinetFit, applyCabinet } from '../src/cabinet.js'
import { addFixtures } from '../src/fixtures.js'
import { furnish } from '../src/furnish.js'
import example from '../example/project.json' with { type: 'json' }

const sample = id => example.rooms.find(r => r.id === id)
function layout(room) {
  const root = new THREE.Group()
  const wood = new THREE.MeshStandardMaterial()
  const parts = Object.fromEntries(Object.keys(cabinetParts(room)).map(k => [k, new THREE.MeshStandardMaterial()]))
  for (const [key, mat] of Object.entries(parts)) mat.userData.part = key
  const setup = furnish(root, room, wood, parts)
  if (setup?.detail) setup.detail.visible = true
  addFixtures(root, room, wood, parts)
  const pose = state => {
    applyCabinet(root, room, state)
    root.updateMatrixWorld(true)
  }
  pose({})
  return { root, parts, pose }
}

function meshes(group, filter = () => true) {
  const result = []
  group.traverseVisible(m => { if (m.isMesh && filter(m)) result.push(m) })
  return result
}
const control = key => m => m.userData.cabinetAction === key
const volume = obj => new THREE.Box3().setFromObject(obj, true)
const extent = obj => volume(obj).getSize(new THREE.Vector3())
function hull(mesh) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
  // Compose in world space explicitly so offset pivots and mirrored cabinet runs
  // are tested with their actual transformed bounding boxes.
  const local = mesh.geometry.boundingBox
  const obb = new OBB()
  local.getCenter(obb.center).applyMatrix4(mesh.matrixWorld)
  local.getSize(obb.halfSize).multiply(mesh.getWorldScale(new THREE.Vector3())).multiplyScalar(.5)
  obb.rotation.setFromMatrix4(new THREE.Matrix4().extractRotation(mesh.matrixWorld))
  return obb
}

test('每种材质分区对应可见几何，软装关闭时固定柜体仍保留', () => {
  for (const room of example.rooms) {
    const { root, parts } = layout(room)
    const rendered = new Set(meshes(root).map(m => m.material))
    for (const [key, mat] of Object.entries(parts)) assert.ok(rendered.has(mat), room.kind + '/' + key)
    root.traverse(m => { if (m.userData.soft) m.visible = false })
    const fixed = new Set(meshes(root).map(m => m.material))
    if (parts.fabric) assert.ok(!fixed.has(parts.fabric))
    for (const key of ['upper','base','drawer','counter','back']) if (parts[key]) assert.ok(fixed.has(parts[key]))
  }
})

test('分区控件跟随房间和开口，狭窄或有窗的墙后不追加高柜', () => {
  const storage = sample('balcony')
  const window = { side: 'top', kind: 'window', start: .3, width: .9 }
  for (const r of [{ ...storage, width: 1.2 }, { ...storage, openings: [window] }, sample('hall')]) {
    assert.deepEqual(cabinetControls(r), [])
    assert.equal(cabinetFit(r), null)
    assert.equal(layout(r).root.getObjectByName('storage'), undefined)
  }
  for (const room of [{ ...sample('work'), openings: [window] },
      { ...sample('kitchen'), openings: [{ ...window, side: 'right' }] }]) {
    assert.ok(!Object.hasOwn(cabinetParts(room), 'upper'))
    assert.ok(!cabinetControls(room).some(c => c.id === 'slide'))
    assert.equal(meshes(layout(room).root, control('slide')).length, 0)
  }
})

test('厨房平开门独立于吊柜与台面，滑门和抽屉可沿原轨道归位', () => {
  for (const id of ['kitchen','work','entry','bath']) {
    const room = sample(id)
    const { root, parts, pose } = layout(room)
    for (const action of cabinetControls(room).filter(c => c.id !== 'hide')) {
      const movable = meshes(root, control(action.id))
      assert.ok(movable.length)
      const prior = movable.map(m => m.matrixWorld.clone())
      const fixed = meshes(root, m => m.material === parts.counter)
      const surfaces = fixed.map(m => m.matrixWorld.clone())
      pose({ [action.id]: .65 })
      assert.ok(movable.some((m,i) => !m.matrixWorld.equals(prior[i])))
      assert.ok(fixed.every((m,i) => m.matrixWorld.equals(surfaces[i])))
      pose({ hide: 1 })
      if (action.id !== 'drawer') assert.equal(meshes(root, control(action.id)).length, 0)
      pose({})
      assert.ok(movable.every((m,i) => m.matrixWorld.equals(prior[i])))
    }
  }
})

test('小车宽深高包含把手和脚轮，出柜先让门，回程沿原路，折门不穿车', () => {
  for (const width of [1.7, 1.9, 2.2]) {
    const room = { ...sample('balcony'), width, depth: 2.7 }
    const { root, pose } = layout(room)
    const cart = root.getObjectByName('rolling-cart')
    const front = root.getObjectByName('bifold')
    const initial = cart.position.clone()
    const dims = extent(cart)
    assert.ok(dims.distanceTo(new THREE.Vector3(.38, .67, .36)) < .0001)
    assert.ok(Math.abs(volume(cart).min.y) < 1e-5)
    const positions = []
    for (let i = 0; i <= 40; i++) {
      pose({ move: i / 40 })
      if (i <= 12) assert.ok(cart.position.equals(initial))
      const body = new OBB().fromBox3(volume(cart))
      assert.ok(meshes(front).every(m => !body.intersectsOBB(hull(m))))
      assert.ok(volume(cart).max.z < room.depth)
      positions.push(cart.position.clone())
    }
    assert.ok(cart.position.z - initial.z > .8 && cart.position.x < initial.x)
    for (let i = 40; i >= 0; i--) {
      pose({ move: i / 40 })
      assert.ok(cart.position.equals(positions[i]))
    }
    assert.equal(front.rotation.y, 0)
  }
})

test('按净开口检查余量，超宽、超深、超高及无效尺寸不允许试摆', () => {
  const room = sample('balcony')
  const { root, pose } = layout(room)
  const cart = root.getObjectByName('rolling-cart')
  for (const bad of [{ width: .94 }, { height: 1.04 }, { depth: .67 }, { depth: 0 }, { width: Infinity }]) {
    pose({ move: 1, ...bad })
    assert.equal(cabinetFit(room, bad).fits, false)
    assert.equal(cart.visible, false)
  }
  const size = { width: .48, depth: .45, height: .74 }
  pose(size)
  const fit = cabinetFit(room, size)
  assert.ok(fit.fits && fit.side > 0 && fit.top > 0 && fit.back > 0)
  assert.ok(cart.visible)
  assert.ok(extent(cart).distanceTo(new THREE.Vector3(size.width, size.height, size.depth)) < .0001)
})

test('接近最大尺寸时折门仍可让行，厨房平开门与抽屉能同时使用', () => {
  for (const width of [1.7, 1.9, 2.1]) {
    const room = { ...sample('balcony'), width }
    const { root, pose } = layout(room)
    const fit = cabinetFit(room)
    const widest = Math.floor((fit.width + 2 * fit.side) * 1000) / 1000
    assert.equal(cabinetFit(room, { width: widest + .001 }).fits, false)
    const cart = root.getObjectByName('rolling-cart')
    const frame = root.getObjectByName('storage').children.filter(m => m.isMesh).map(hull)
    for (let i = 0; i <= 40; i++) {
      pose({ width: widest, depth: .484, height: .827, move: i / 40, door: i / 40 })
      assert.ok(cart.visible)
      const body = new OBB().fromBox3(volume(cart))
      const doors = [...meshes(root, control('door')), ...meshes(root, control('fold'))].map(hull)
      for (const leaf of doors) {
        assert.ok(!leaf.intersectsOBB(body))
        assert.ok(frame.every(panel => !leaf.intersectsOBB(panel)))
      }
    }
  }
  const { root, pose } = layout(sample('kitchen'))
  for (let i = 0; i <= 40; i++) {
    pose({ door: i / 40, drawer: 1 })
    const trays = meshes(root, control('drawer')).map(hull)
    for (const leaf of meshes(root, control('door')).map(hull)) {
      assert.ok(trays.every(tray => !tray.intersectsOBB(leaf)))
    }
  }
})

test('设备架检修先开门后抽出，隐藏门扇保留内部，宠物柜与设备互斥', () => {
  const { root, pose } = layout(sample('balcony'))
  const left = root.getObjectByName('swing')
  const rack = root.getObjectByName('service-tray')
  const vent = root.getObjectByName('inlet-filter')
  const den = root.getObjectByName('pet-nook')
  const initial = [rack.position.z, vent.position.z]
  for (let i = 0; i <= 30; i++) {
    const f = i / 30
    pose({ rack: 1, shelf: f, filter: f })
    if (f <= .45) assert.deepEqual([rack.position.z, vent.position.z], initial)
    const doors = meshes(left).map(hull)
    for (const m of [...meshes(rack), ...meshes(vent)]) assert.ok(doors.every(door => !door.intersectsOBB(hull(m))))
  }
  assert.ok(rack.position.z - initial[0] > .6 && vent.position.z - initial[1] > .4)
  pose({ rack: 1, hide: 1 })
  assert.ok(!left.visible && !den.visible)
  assert.ok(meshes(root, control('shelf')).length && meshes(root, control('filter')).length)
  assert.deepEqual([rack.position.z, vent.position.z], initial)
  pose({ pet: 1 })
  assert.ok(den.visible && !meshes(root, control('shelf')).length)
  assert.ok(!meshes(root, control('move')).length)
  pose({ empty: 1 })
  assert.ok(!den.visible && !meshes(root, control('move')).length)
})
