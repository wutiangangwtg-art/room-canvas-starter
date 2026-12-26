import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { afterRest, archive, canRefine, createPair, pictureBlob } from '../src/photos.js'

const shot = 'data:image/png;base64,iVBORw0KGgo='
const png = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' })

test('图片存入本机记录时仅接收 PNG 快照和渲染结果，不读取外部路径', async () => {
  assert.equal(pictureBlob(png), png)
  assert.deepEqual(await pictureBlob(shot).arrayBuffer(), await png.arrayBuffer())
  for (const src of ['', '/samples/lounge.jpg', 'data:image/png;base64,', new Blob(['text']), null]) {
    assert.throws(() => pictureBlob(src))
  }
  const missing = archive('')
  await assert.rejects(missing.list(), /当前项目/)
  missing.close()
})

test('昼夜对比只切换光照，复制各自状态，实时图无需渲染器', async () => {
  const request = new AbortController()
  const state = { room: 'dining', scheme: 'B', camera: [1, 2, 3] }
  const pair = await createPair({
    request, mode: 'light', render: false,
    captureVariant: async ({ lighting, scheme, render, signal }) => {
      assert.equal(scheme, undefined)
      assert.equal(render, false)
      assert.equal(signal, request.signal)
      state.lighting = lighting
      return { state, src: shot }
    }
  })
  state.camera[0] = 9
  assert.deepEqual(pair.map(x => [x.label, x.state.scheme, x.state.lighting, x.state.camera[0]]),
    [['白天', 'B', 'day', 1], ['夜晚', 'B', 'night', 1]])
})

test('A/B 双图精渲逐张导出，请求携带对应搭配且不改光照', async () => {
  const request = new AbortController()
  const steps = []
  const pair = await createPair({
    request, mode: 'plans', render: true,
    captureVariant: async ({ lighting, scheme, render }) => {
      assert.equal(lighting, undefined)
      assert.equal(render, true)
      steps.push('取景 ' + scheme)
      return { state: { scheme }, payload: { material: scheme } }
    },
    requestImage: async (url, data, controller) => {
      assert.equal(controller, request)
      assert.equal(url, '/api/frame')
      await wait(0)
      steps.push('完成 ' + data.material)
      return png
    }
  })
  assert.deepEqual(steps, ['取景 A', '完成 A', '取景 B', '完成 B'])
  assert.deepEqual(pair.map(x => x.label), ['方案 A', '方案 B'])
  assert.ok(pair.every(x => x.image === png))
})

test('关闭对比即取消，前一张未完成时不启动第二张，也不交付半组结果', async () => {
  for (const stage of ['capture', 'render']) {
    const request = new AbortController()
    let calls = 0
    await assert.rejects(createPair({
      request, mode: 'light', render: true,
      captureVariant: async () => {
        calls++
        if (stage === 'capture') request.abort()
        return { payload: {}, state: {} }
      },
      requestImage: async () => {
        assert.equal(stage, 'render')
        request.abort()
        return png
      }
    }), { name: 'AbortError' })
    assert.equal(calls, 1)
  }
})

test('不可用的机位不会以实时图冒充双图精渲', async () => {
  await assert.rejects(createPair({
    request: new AbortController(), mode: 'light', render: true,
    captureVariant: async () => ({ state: {}, src: shot })
  }), /不支持双图精渲/)
})

test('流畅档、低内存与低核心设备保持实时预览', () => {
  const device = { hardwareConcurrency: 8, deviceMemory: 8 }
  assert.equal(canRefine(device, 'eco'), false)
  assert.equal(canRefine({ ...device, hardwareConcurrency: 4 }, 'standard'), false)
  assert.equal(canRefine({ ...device, deviceMemory: 4 }, 'high'), false)
  assert.equal(canRefine({ hardwareConcurrency: 8 }, 'standard'), true)
})

test('连续操作只处理最后一次停稳，移动取消渲染，迟到的图不会覆盖新机位', async () => {
  const start = Promise.withResolvers(), end = Promise.withResolvers(), next = Promise.withResolvers()
  const images = []
  let calls = 0, cleared = 0
  const idle = afterRest({
    delay: 0, eligible: () => true, clear: () => cleared++,
    render: async job => {
      if (++calls === 1) {
        start.resolve(job)
        return end.promise
      }
      return 'new'
    },
    present: image => { images.push(image); next.resolve() }
  })
  idle.activity()
  idle.activity()
  const pending = await start.promise
  idle.activity()
  assert.equal(pending.signal.aborted, true)
  await next.promise
  end.resolve('stale')
  await wait(0)
  assert.deepEqual(images, ['new'])
  assert.equal(calls, 2)
  idle.cancel()
  assert.equal(cleared, 4)
})

test('渲染失败只通知一次，停用后不再启动', async () => {
  const error = Promise.withResolvers()
  let attempts = 0, enabled = true
  const idle = afterRest({
    delay: 0, eligible: () => enabled, clear() {},
    render: () => { attempts++; throw Error() },
    failed: error.resolve
  })
  idle.activity()
  await error.promise
  idle.activity()
  enabled = false
  await wait(5)
  assert.equal(attempts, 1)
  idle.cancel()
})
