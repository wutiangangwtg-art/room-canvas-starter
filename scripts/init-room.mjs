import { lstat, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { loadProject } from '../server.mjs'
import { validateProject } from '../src/validate.js'

const script = fileURLToPath(import.meta.url)
const usage = [
  '示例（请替换为自己的尺寸）',
  'npm run init-room -- --width 4.2 --depth 3.5 --height 2.7 --name 会客区',
  '净宽、进深、层高都必填，单位为米。房间名可省略。',
  '可加 --kind lounge（默认）、sleep、work、dining 或 empty（空房）。'
].join('\n')

function readOptions(args) {
  const keys = ['width', 'depth', 'height', 'name', 'kind']
  const options = Object.fromEntries(keys.map(key => [key, { type: 'string' }]))
  let values
  try {
    const parsed = parseArgs({ args, options, tokens: true })
    values = parsed.values
    if (parsed.tokens.length !== Object.keys(values).length) throw Error()
  } catch {
    throw Error('请检查选项名，每个选项只能写一次并且要有值。\n' + usage)
  }
  for (const [field, label] of [['width', '净宽'], ['depth', '进深'], ['height', '层高']]) {
    if (!/^(?:\d+\.?\d*|\.\d+)$/.test(values[field] ?? '')) {
      throw Error('请用米填写' + label + ' --' + field + '，只填数字和小数点。\n' + usage)
    }
    values[field] = Number(values[field])
  }
  return values
}

export async function initRoom(args, root = path.dirname(path.dirname(script))) {
  const { width, depth, height, name = '房间', kind = 'lounge' } = readOptions(args)
  const { project: example } = await loadProject({ example: true })
  const preset = example.rooms.find(room => room.kind === kind) ?? example.rooms[0]
  const project = validateProject({
    version: 1,
    title: '单间试配',
    rooms: [{
      id: 'room-1', name: name.trim(), kind, x: 0, z: 0, width, depth, height,
      finishes: preset.finishes
    }],
    materials: example.materials,
    routes: []
  })

  const dir = path.join(root, 'private')
  try {
    await mkdir(dir, { mode: 0o700 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
  if (!(await lstat(dir)).isDirectory()) throw Error('private 必须是普通目录，不能是符号链接。')
  // 独占创建。已存在的文件、目录和悬空链接均不应被替换。
  try {
    await writeFile(path.join(dir, 'project.json'), JSON.stringify(project, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code === 'EEXIST') throw Error('private/project.json 已存在，未覆盖。请先备份，再更新原项目。')
    throw error
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === script) {
  const args = process.argv.slice(2)
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    console.log(usage)
  } else {
    try {
      await initRoom(args)
      console.log('已创建 private/project.json。材质仅供试配，尚未添加线路。请运行 npm run check，再用 npm start 预览。')
    } catch (error) {
      console.error(error.code ? '创建失败，请检查本机目录权限和剩余空间。' : error.message)
      process.exitCode = 1
    }
  }
}
