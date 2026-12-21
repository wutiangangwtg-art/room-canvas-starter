import { spawn } from 'node:child_process'
import { on } from 'node:events'
import { constants } from 'node:fs'
import { access, lstat, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { frameLimit, validateFrame, writeFrame } from './frame.mjs'

const script = fileURLToPath(new URL('../studio/render.py', import.meta.url))
const frameScript = fileURLToPath(new URL('../studio/frame.py', import.meta.url))
const keys = ['scene', 'light', 'wall', 'wood', 'floor']
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

async function findRenderer(env) {
  const python = !!env.ROOM_CANVAS_PYTHON
  const override = env.ROOM_CANVAS_PYTHON || env.BLENDER_BIN
  const candidates = []
  if (override) candidates.push(path.resolve(override))
  else {
    if (process.platform === 'darwin') candidates.push('/Applications/Blender.app/Contents/MacOS/Blender')
    if (process.platform === 'win32' && env.ProgramFiles) {
      candidates.push(path.join(env.ProgramFiles, 'Blender Foundation', 'Blender 4.5', 'blender.exe'))
    }
    for (const dir of (env.PATH || '').split(path.delimiter).filter(path.isAbsolute)) {
      candidates.push(path.join(dir, process.platform === 'win32' ? 'blender.exe' : 'blender'))
    }
  }
  for (const file of candidates) {
    try {
      await access(file, constants.X_OK)
      if ((await stat(file)).isFile()) return { file, python }
    } catch { /* Optional local installation. */ }
  }
  return null
}

async function parseRequest(req, signal) {
  const current = req.url === '/api/frame'
  const limit = current ? frameLimit : 1024
  if (Number(req.headers['content-length']) > limit) return { status: 413 }
  const chunks = []
  let size = 0
  for await (const [chunk] of on(req, 'data', { close: ['end'], signal })) {
    size += chunk.length
    if (size > limit) {
      req.resume()
      return { status: 413 }
    }
    chunks.push(chunk)
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
  const config = JSON.parse(text)
  if (current) return { config: validateFrame(config) }
  // None of the five permitted string values can contain a colon. Reject
  // duplicate fields too, even though JSON.parse would keep the last value.
  if (!config || typeof config !== 'object' || Object.keys(config).length !== keys.length ||
      text.split(':').length !== keys.length + 1 ||
      !keys.every(key => Object.hasOwn(config, key) && typeof config[key] === 'string') ||
      !['kitchen', 'vanity', 'lounge'].includes(config.scene) || !['day', 'night'].includes(config.light) ||
      !keys.slice(2).every(key => /^#[0-9a-f]{6}$/i.test(config[key]))) return { status: 400 }
  return { config }
}

function isolatedEnv(home, temp, file) {
  // Do not forward the server's environment, user preferences or credentials.
  const worker = {
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TMPDIR: temp, TEMP: temp, TMP: temp, XDG_CACHE_HOME: temp, XDG_CONFIG_HOME: home,
    XDG_DATA_HOME: home, BLENDER_USER_RESOURCES: home, CUDA_CACHE_PATH: temp,
    OPTIX_CACHE_PATH: temp, MESA_SHADER_CACHE_DIR: temp,
    PATH: [path.dirname(file), '/usr/bin', '/bin'].join(path.delimiter)
  }
  if (process.platform === 'win32') {
    worker.SystemRoot = process.env.SystemRoot
    worker.WINDIR = process.env.WINDIR
    worker.PATH = [path.dirname(file), path.join(worker.SystemRoot, 'System32')].join(path.delimiter)
  }
  return worker
}

// Keep the pixels and colour information. Drop stamps, comments and other
// metadata, which may contain local paths or details of the render process.
async function image(file) {
  const info = await lstat(file)
  if (!info.isFile() || info.nlink !== 1 || info.size > 32 * 1024 * 1024) throw Error()
  const data = await readFile(file)
  if (!data.subarray(0, 8).equals(signature)) throw Error()
  const chunks = [signature]
  let pixels = false
  for (let at = 8; at + 12 <= data.length;) {
    const length = data.readUInt32BE(at)
    const end = at + 12 + length
    const type = data.toString('latin1', at + 4, at + 8)
    if (end > data.length || (at === 8 && (type !== 'IHDR' || length !== 13))) throw Error()
    if (['IHDR', 'sRGB', 'gAMA', 'cHRM', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(type)) {
      chunks.push(data.subarray(at, end))
    }
    if (type === 'IDAT' && length > 0) pixels = true
    if (type === 'IEND' && length === 0 && pixels) return Buffer.concat(chunks)
    at = end
  }
  throw Error()
}

async function render(engine, config, dir, signal, launch) {
  const { file, python } = engine
  const home = path.join(dir, 'profile'), temp = path.join(dir, 'temp')
  await Promise.all([mkdir(home), mkdir(temp)])
  signal.throwIfAborted()
  const output = path.join(dir, 'frame.png')
  const args = python ? ['-I', '-B'] : ['--background', '--factory-startup', '--python-exit-code', '1', '--python']
  if (config.textures) {
    const input = await writeFrame(config, dir, signal)
    args.push(frameScript, '--', '--input', input, '--output', output)
  } else {
    args.push(script, '--', ...keys.flatMap(key => ['--' + key, config[key]]), '--output', output)
  }
  signal.throwIfAborted()
  await new Promise((resolve, reject) => {
    const child = launch(file, args, {
      cwd: dir, env: isolatedEnv(home, temp, file), stdio: 'ignore', windowsHide: true, shell: false
    })
    const cancel = () => child.kill('SIGKILL')
    signal.addEventListener('abort', cancel, { once: true })
    let failed = false
    child.once('error', () => { failed = true })
    // Wait for process exit before deleting its working directory.
    child.once('close', code => {
      signal.removeEventListener('abort', cancel)
      if (!failed && code === 0 && !signal.aborted) resolve()
      else reject(Error())
    })
  })
  return image(output)
}

export async function createStudio({ env = process.env, launch = spawn, timeoutMs = 300_000 } = {}) {
  const engine = await findRenderer(env)
  if (!engine) return null
  let busy = false
  return async function handle(req, res, send) {
    const { headers } = req
    if (headers.origin !== 'http://127.0.0.1:' + req.socket.localPort ||
        headers['sec-fetch-site'] !== 'same-origin' || headers['x-room-render'] !== '1' ||
        req.headersDistinct.host.length !== 1) return send(403, 'Forbidden')
    if (headers['content-type']?.toLowerCase() !== 'application/json' ||
        req.headersDistinct['content-type'].length !== 1 || headers['content-encoding']) {
      return send(415, 'Expected JSON')
    }
    // Reserve before buffering a potentially large frame. Both render modes
    // share a single memory, process and cancellation budget.
    if (busy) return send(409, 'Render in progress')
    busy = true
    const control = new AbortController()
    const cancel = () => control.abort()
    res.once('close', cancel)
    const timer = setTimeout(cancel, timeoutMs)
    let frame
    try {
      const { config, status } = await parseRequest(req, control.signal).catch(() => ({ status: 400 }))
      if (res.destroyed) return
      control.signal.throwIfAborted()
      if (status) return send(status, 'Invalid request')
      const dir = await mkdtemp(path.join(tmpdir(), 'room-render-'))
      try {
        frame = await render(engine, config, dir, control.signal, launch)
      } finally {
        await rm(dir, { recursive: true, force: true, maxRetries: 3 })
      }
    } catch {
      frame = null
    } finally {
      clearTimeout(timer)
      res.off('close', cancel)
      busy = false
    }
    if (res.destroyed) return
    if (control.signal.aborted) return send(504, 'Render timeout')
    if (!frame) return send(500, 'Render failed')
    send(200, frame, '.png')
  }
}
