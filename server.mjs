import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateProject } from './src/validate.js'
import { createStudio } from './scripts/studio.mjs'

import { scans } from './src/catalog.js'
import { library } from './src/library.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const host = '127.0.0.1'
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.pdf': 'application/pdf'
}

async function ordinary(file, dir = false, size = 0) {
  const stat = await lstat(file)
  if (dir ? !stat.isDirectory() : !stat.isFile() || stat.size > size) throw Error('文件类型或大小不符合要求')
}

async function hasLocal(root) {
  const folder = path.join(root, 'private')
  try {
    await ordinary(folder, true)
    await lstat(path.join(folder, 'project.json'))
    return true
  } catch (e) {
    if (e.code === 'ENOENT') return false
    throw Error('请检查 private 目录，不能使用符号链接')
  }
}

async function checkAsset(folder, name) {
  const directory = path.join(folder, 'assets')
  await ordinary(directory, true)
  const file = path.join(directory, name)
  await ordinary(file, false, 32 * 1024 * 1024)
  return file
}

export async function loadProject({ root = here, example = false } = {}) {
  const source = !example && await hasLocal(root) ? 'private' : 'example'
  const folder = path.join(root, source)
  const file = path.join(folder, 'project.json')
  let input
  try {
    await ordinary(folder, true)
    await ordinary(file, false, 4 * 1024 * 1024)
    input = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    throw Error('检查 ' + source + '/project.json 的 JSON 格式、大小和文件类型。')
  }
  const project = validateProject(input)
  const files = [...project.materials.map(m => m.texture), ...project.rooms.map(r => r.drawing)]
  const assets = new Set(files.filter(Boolean))
  try {
    await Promise.all([...assets].map(name => checkAsset(folder, name)))
  } catch {
    throw Error('检查 ' + source + '/assets 中的图纸和贴图，须存在且为 32 MiB 以内的普通文件。')
  }
  return { source, project, assets }
}

// Serve only these modules and the current manifest's assets. Never expose a directory.
const modules = new Map([
  ...['main.js', 'walk.js', 'workspace.js', 'controls.js', 'cabinet.js', 'photos.js', 'photos.css', 'records.js',
    'records.css', 'controls.css', 'studio.js', 'frame.js', 'progressive.js', 'scene.js', 'surfaces.js', 'furnish.js', 'plan.js', 'style.css',
    'accents.js', 'fixtures.js', 'bath.js', 'openings.js', 'interior.js', 'lighting.js', 'optics.js', 'lounge.js', 'window.js',
    'catalog.js', 'library.js', 'pattern.js', 'start.js', 'start.css', 'validate.js']
    .map(name => ['/src/' + name, 'src/' + name]),
  ...['kitchen', 'vanity', 'lounge']
    .map(name => ['/samples/' + name + '.jpg', 'docs/' + name + '-v1.1.0.jpg']),
  ...[...scans.values()].map(url => [url, url.slice(1)]),
  ...['three.module.js', 'three.core.js']
    .map(name => ['/vendor/' + name, 'node_modules/three/build/' + name]),
  ...['geometries/RoundedBoxGeometry.js', 'objects/Reflector.js', 'environments/RoomEnvironment.js']
    .map(name => ['/vendor/addons/' + name, 'node_modules/three/examples/jsm/' + name])
])

export async function createViewer({ root = here, example = false, studio = false, studioOptions } = {}) {
  const render = studio === true ? await createStudio(studioOptions) : null
  const { project, source, assets } = await loadProject({ root, example })
  const folder = path.join(root, source)
  const html = await readFile(path.join(here, 'index.html'), 'utf8')
  const map = html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]
  const hash = createHash('sha256').update(map).digest('base64')
  const payload = JSON.stringify({ project, source })

  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'sha256-" + hash +
      "'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    const send = (status, data, ext = '') => {
      res.writeHead(status, { 'Content-Type': mime[ext] || 'text/plain; charset=utf-8' })
      res.end(data)
    }
    const local = host + ':' + req.socket.localPort
    if (req.headers.host !== local ||
        (req.headers.origin && req.headers.origin !== 'http://' + local) ||
        ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) return send(403, 'Forbidden')
    if (req.url === '/api/studio' || req.url === '/api/frame') {
      if (req.url === '/api/studio' && (req.method === 'GET' || req.method === 'HEAD')) {
        return send(200, JSON.stringify({ enabled: !!render }), '.json')
      }
      if (req.method === 'POST' && studio === true) {
        if (!render) return send(503, 'Renderer unavailable')
        return render(req, res, send)
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Read only')
    const url = req.url.split('?')[0]
    if (url === '/') return send(200, html, '.html')
    if (url === '/api/project') return send(200, payload, '.json')
    try {
      let file
      if (modules.has(url)) {
        file = path.join(here, modules.get(url))
        if (url.startsWith('/textures/') || url.startsWith('/samples/')) {
          await ordinary(path.dirname(file), true)
          await ordinary(file, false, 2 * 1024 * 1024)
        }
      }
      else if (url.startsWith('/assets/') && assets.has(url.slice(8))) {
        await ordinary(folder, true)
        file = await checkAsset(folder, url.slice(8))
      }
      if (file) return send(200, await readFile(file), path.extname(file).toLowerCase())
    } catch { /* No local paths in responses. */ }
    send(404, 'Not found')
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const example = process.argv.includes('--example')
  try {
    if (process.argv.includes('--check')) {
      const { project, source } = await loadProject({ example })
      console.log(source, '·', project.rooms.length, '个房间 ·', project.materials.length, '款项目材质 ·', library.length, '款公共材质 ·', project.routes.length, '条线路')
    } else {
      const port = Number(process.env.PORT || 4178)
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('端口不合法')
      const studio = process.argv.includes('--studio')
      const server = await createViewer({ example, studio })
      if (studio) {
        // Closing active responses also stops their renderer and removes its temporary files.
        const stop = () => {
          server.close()
          server.closeAllConnections()
        }
        process.once('SIGINT', stop)
        process.once('SIGTERM', stop)
      }
      server.on('error', () => {
        console.error('启动失败，请更换未占用的 PORT。')
        process.exitCode = 1
      })
      server.listen(port, host, () => console.log('Room Canvas · http://' + host + ':' + port))
    }
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
