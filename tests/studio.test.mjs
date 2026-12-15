import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { stat } from 'node:fs/promises'
import { request } from 'node:http'
import path from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createViewer } from '../server.mjs'

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const script = fileURLToPath(new URL('../studio/render.py', import.meta.url))
const input = { scene: 'kitchen', light: 'night', wall: '#f0dabc', wood: '#CCBB88', floor: '#dadada' }

// Simulate the renderer with a real, cancellable Node child. No external
// application is needed, and production command arguments are inspected here.
async function fixture(t, { enabled = true, python = false, missing = false, timeoutMs, mode = 'ok' } = {}) {
  const calls = []
  const started = Promise.withResolvers()
  const file = missing ? path.join(process.execPath, 'absent') : process.execPath
  const env = { [python ? 'ROOM_CANVAS_PYTHON' : 'BLENDER_BIN']: file, SECRET: 'not-for-child' }
  function launch(binary, args, options) {
    const source = {
      ok: 'require("node:fs").writeFileSync("frame.png", Buffer.from(process.argv[1], "base64"))',
      invalid: 'require("node:fs").writeFileSync("frame.png", "invalid")',
      error: 'console.error(process.cwd()); process.exit(1)',
      wait: 'setInterval(() => {}, 5000)'
    }[mode]
    const child = spawn(process.execPath, ['-e', source, pixel.toString('base64')], options)
    calls.push({ binary, args, options, child })
    started.resolve(child)
    return child
  }
  const server = await createViewer({
    example: true, studio: enabled, studioOptions: { env, launch, timeoutMs }
  })
  t.after(() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  }))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  const headers = { origin: 'http://127.0.0.1:' + port, 'sec-fetch-site': 'same-origin',
    'content-type': 'application/json', 'x-room-render': '1' }
  function post({ url = '/api/studio', body = JSON.stringify(input), overrides = {}, method = 'POST', signal } = {}) {
    const fields = { ...headers, ...overrides }
    for (const key of Object.keys(fields)) if (fields[key] === null) delete fields[key]
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path: url, method, headers: fields, signal, agent: false }, res => {
        const data = []
        res.on('data', chunk => data.push(chunk))
        res.on('error', reject)
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(data) }))
      })
      req.on('error', reject)
      req.setTimeout(8000, () => req.destroy(new Error('Studio test timed out')))
      if (Array.isArray(body)) {
        for (const chunk of body) req.write(chunk)
        req.end()
      } else req.end(method === 'GET' ? undefined : body)
    })
  }
  return { calls, post, started: started.promise }
}

test('默认保持只读，缺少渲染器时报告不可用', async t => {
  for (const enabled of [false, true]) {
    const { post, calls } = await fixture(t, { enabled, missing: enabled })
    const status = await post({ method: 'GET' })
    assert.deepEqual(JSON.parse(status.body), { enabled: false })
    assert.equal((await post()).status, enabled ? 503 : 405)
    assert.equal(calls.length, 0)
  }
})

test('精细出图限制同源头、方法、路径和媒体类型', async t => {
  const { post, calls } = await fixture(t)
  for (const overrides of [
    { host: 'localhost' }, { origin: null }, { origin: 'null' }, { origin: 'http://127.0.0.1:1' },
    { 'sec-fetch-site': null }, { 'sec-fetch-site': 'same-site' }, { 'x-room-render': null }, { 'x-room-render': '0' }
  ]) assert.equal((await post({ overrides })).status, 403)
  for (const overrides of [
    { 'content-type': 'text/plain' }, { 'content-type': null }, { 'content-encoding': 'gzip' }
  ]) assert.equal((await post({ overrides })).status, 415)
  for (const options of [{ method: 'PUT' }, { url: '/api/project' }, { url: '/api/studio?args' }]) {
    assert.equal((await post(options)).status, 405)
  }
  assert.equal((await post({ method: 'GET', url: '/studio/render.py' })).status, 404)
  assert.equal(calls.length, 0)
})

test('只接受五个有效字段，正文按字节计数并限制分块请求', async t => {
  const { post, calls } = await fixture(t)
  for (const body of [
    'null', '[]', '{', Buffer.from([255]), '{"scene":"kitchen",' + JSON.stringify(input).slice(1),
    ...[{ path: 'file' }, { scene: 'work' }, { light: 'noon' }, { floor: '#aaa' }, { floor: undefined },
      { wall: 123 }, { wood: ['#ffffff'] }, { wood: '#ffffff ' }].map(patch => JSON.stringify({ ...input, ...patch }))
  ]) assert.equal((await post({ body })).status, 400)
  for (const body of ['字'.repeat(342), [' '.repeat(990), JSON.stringify(input)]]) {
    assert.equal((await post({ body })).status, 413)
  }
  assert.equal(calls.length, 0)
})

for (const python of [false, true]) {
  test('固定启动参数和独立临时环境，成功只返回 PNG ' + (python ? 'Python' : 'Blender'), async t => {
    const { post, calls } = await fixture(t, { python })
    const status = await post({ method: 'GET' })
    assert.deepEqual(JSON.parse(status.body), { enabled: true })
    const data = { ...input, ...(python ? { scene: 'vanity', light: 'day' } : {}) }
    const result = await post({ body: JSON.stringify(data).padEnd(1024, ' ') })
    assert.equal(result.status, 200)
    assert.equal(result.headers['content-type'], 'image/png')
    assert.equal(result.headers['cache-control'], 'no-store')
    assert.deepEqual(result.body, pixel)
    const [{ binary, args, options }] = calls
    assert.equal(binary, process.execPath)
    assert.equal(options.shell, false)
    assert.equal(options.env.SECRET, undefined)
    assert.equal(path.dirname(options.env.HOME), options.cwd)
    assert.equal(path.dirname(options.env.TMPDIR), options.cwd)
    assert.deepEqual(args, [
      ...(python ? ['-I', '-B'] : ['--background', '--factory-startup', '--python-exit-code', '1', '--python']),
      script, '--', '--scene', data.scene, '--light', data.light, '--wall', data.wall,
      '--wood', data.wood, '--floor', data.floor, '--output', path.join(options.cwd, 'frame.png')
    ])
    await assert.rejects(stat(options.cwd), { code: 'ENOENT' })
  })
}

test('子进程报错或输出无效时不回传本机路径或原始错误', async t => {
  for (const mode of ['error', 'invalid']) {
    const { post, calls } = await fixture(t, { mode })
    const result = await post()
    assert.equal(result.status, 500)
    assert.equal(result.body.toString(), 'Render failed')
    await assert.rejects(stat(calls[0].options.cwd), { code: 'ENOENT' })
  }
})

test('排他渲染，超时后终止子进程并清理目录', async t => {
  const { post, calls, started } = await fixture(t, { mode: 'wait', timeoutMs: 450 })
  const pending = post({ body: JSON.stringify({ ...input, scene: 'lounge' }) })
  const child = await started
  assert.equal((await post()).status, 409)
  assert.equal((await pending).status, 504)
  assert.equal(calls.length, 1)
  assert.equal(child.killed, true)
  await assert.rejects(stat(calls[0].options.cwd), { code: 'ENOENT' })
})

test('浏览器断开连接会取消正在进行的任务', async t => {
  const { post, calls, started } = await fixture(t, { mode: 'wait', timeoutMs: 5000 })
  const ctrl = new AbortController()
  const pending = post({ signal: ctrl.signal })
  const child = await started
  const closed = once(child, 'close')
  ctrl.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await closed
  assert.equal(child.killed, true)
  const dir = calls[0].options.cwd
  for (let i = 0; i < 100 && await stat(dir).catch(() => null); i++) await delay(10)
  await assert.rejects(stat(dir), { code: 'ENOENT' })
})

test('普通启动仅提供三个固定构图的内置日景', async t => {
  const { post, calls } = await fixture(t, { enabled: false })
  for (const scene of ['kitchen', 'vanity', 'lounge']) {
    const { status, body, headers } = await post({ url: '/samples/' + scene + '.jpg', method: 'GET' })
    assert.equal(status, 200)
    assert.equal(headers['content-type'], 'image/jpeg')
    assert.equal(body.readUInt16BE(0), 0xffd8)
  }
  for (const url of ['/samples/private.jpg', '/studio/render.py', '/docs/STUDIO.md']) {
    assert.equal((await post({ url, method: 'GET' })).status, 404)
  }
  assert.equal(calls.length, 0)
})
