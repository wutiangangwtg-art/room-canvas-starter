import test from 'node:test'
import assert from 'node:assert/strict'
import { adaptiveQuality, pixelRatio, sampleOffset, accumulation } from '../src/progressive.js'

function auto(cores, memory, floats = true) {
  return adaptiveQuality({ hardwareConcurrency: cores, deviceMemory: memory }, floats)
}

test('auto respects device limits, missing browser hints and manual choices', () => {
  assert.equal(auto(12, 8).get().name, 'high')
  assert.equal(auto(6, 8).get().name, 'standard')
  assert.equal(auto().get().name, 'standard')
  for (const q of [auto(4, 8), auto(12, 4), auto(16, 8, false)]) {
    for (let i = 0; i < 90; i++) q.observe(10)
    assert.equal(q.get('auto').name, 'eco')
    assert.equal(q.get('high').passes, 13)
    assert.equal(q.get('auto').passes, 3)
  }
})

test('isolated spikes do not lower quality, sustained load does and recovery is gradual', () => {
  const q = auto(8, 8)
  for (let i = 0; i < 10; i++) {
    q.observe(70)
    q.observe(33)
  }
  for (let i = 0; i < 4; i++) q.observe(2500)
  assert.equal(q.get().name, 'high')
  for (let i = 0; i < 4; i++) q.observe(42)
  assert.equal(q.get().name, 'standard')
  for (let i = 0; i < 4; i++) q.observe(69, false)
  assert.equal(q.get().name, 'eco')
  for (let i = 0; i < 45; i++) q.observe(12, false)
  for (let i = 0; i < 44; i++) q.observe(16)
  assert.equal(q.get().name, 'eco')
  q.observe(16)
  assert.equal(q.get().name, 'standard')
})

test('render budgets cap retina, ultrawide and portrait buffers during motion and rest', () => {
  for (const name of ['eco', 'standard', 'high']) {
    const tier = auto().get(name)
    assert(tier.motion < tier.still)
    for (const budget of [tier.still, tier.motion]) {
      for (const [w, h] of [[3840, 2160], [390, 700], [12000, 256], [800, 1600]]) {
        const ratio = pixelRatio(w, h, 3, budget, 4096)
        assert(ratio > 0 && ratio <= 2)
        assert(Math.max(w, h) * ratio <= 4096)
        assert(Math.floor(w * ratio) * Math.floor(h * ratio) <= budget)
      }
    }
  }
  assert.equal(pixelRatio(500, 400, 1, 530000, 4096), 1)
})

test('each level refines in balanced pairs without drifting away from the camera', () => {
  assert.deepEqual(sampleOffset(0), { x: 0, y: 0, u: 0, v: 0, phase: 0 })
  for (const name of ['eco', 'standard', 'high']) {
    const { passes } = auto().get(name)
    assert.equal(passes % 2, 1)
    const phases = new Set()
    for (let i = 1; i < passes; i += 2) {
      const a = sampleOffset(i), b = sampleOffset(i + 1)
      assert(Math.hypot(a.x, a.y) < .5)
      for (const key of ['x', 'y', 'u', 'v']) assert.equal(a[key] + b[key], 0)
      phases.add(a.phase).add(b.phase)
    }
    assert.equal(phases.size, passes - 1)
  }
})

test('history averages only matching frames, and drops buffers on resize and release', () => {
  let width = 440, released = 0
  const weights = [], buffers = new Set()
  const renderer = {
    autoClear: true,
    getDrawingBufferSize(v) { v.set(width, 300) },
    copyFramebufferToTexture(texture) {
      if (!buffers.has(texture)) texture.addEventListener('dispose', () => released++)
      buffers.add(texture)
    },
    render(quad) {
      assert.equal(this.autoClear, false)
      weights.push(quad.material.uniforms.weight.value)
    }
  }
  const history = accumulation(renderer)
  assert.equal(history.present(), false)
  assert.equal(history.add(), 1)
  assert.equal(history.add(), 2)
  assert.equal(history.add(), 3)
  assert.equal(history.present(), true)
  assert.deepEqual(weights, [.5, 2 / 3, 1])
  assert.equal(renderer.autoClear, true)
  history.reset()
  assert.equal(history.present(), false)
  assert.equal(history.add(), 1)
  assert.equal(buffers.size, 1)
  width = 760
  assert.equal(history.add(), 1)
  assert.equal(buffers.size, 2)
  assert.equal(released, 1)
  renderer.render = () => { throw Error('interrupted') }
  assert.throws(() => history.present(), /interrupted/)
  assert.equal(renderer.autoClear, true)
  history.release()
  assert.equal(history.present(), false)
  history.dispose()
  assert.equal(released, 2)
})
