import assert from 'node:assert/strict'
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { initRoom } from '../scripts/init-room.mjs'
import { loadProject } from '../server.mjs'

const args = ['--width', '4.2', '--depth', '3.5', '--height', '2.7']

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'room-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('单间按给定尺寸建立，只沿用示例材质，不复制线路、图纸和其他房间', async t => {
  const root = await workspace(t)
  await initRoom([...args, '--name', '会客区'], root)
  const { source, project } = await loadProject({ root })
  const { project: example } = await loadProject({ example: true })
  assert.equal(source, 'private')
  assert.deepEqual(project.rooms, [{
    id: 'room-1', name: '会客区', kind: 'lounge', x: 0, z: 0, width: 4.2, depth: 3.5, height: 2.7,
    finishes: example.rooms[0].finishes
  }])
  assert.deepEqual(project.routes, [])
  assert.deepEqual(project.materials, example.materials)
})

test('支持空房，保留已有笔记和项目', async t => {
  const root = await workspace(t)
  const dir = join(root, 'private')
  await mkdir(dir)
  await writeFile(join(dir, 'notes.md'), '保留笔记')
  await initRoom([...args, '--kind', 'empty'], root)
  const before = await loadProject({ root })
  assert.equal(before.project.rooms[0].kind, 'empty')
  await assert.rejects(initRoom(args, root), /已存在/)
  assert.deepEqual(await loadProject({ root }), before)
  assert.equal(await readFile(join(dir, 'notes.md'), 'utf8'), '保留笔记')
})

test('拒绝缺项、错误单位、越界尺寸和未知或重复选项，校验通过前不写入', async t => {
  const root = await workspace(t)
  for (const invalid of [
    [], args.slice(2), args.slice(0, -2), [...args.slice(0, -1), '2.7m'],
    [...args.slice(0, -1), '2700'], [...args, '--width', '2'], [...args, '--kind', 'unknown'],
    [...args, '--name', ' '], [...args, '--name', '一\n二'], [...args, '--force']
  ]) await assert.rejects(initRoom(invalid, root), /[\u4e00-\u9fff]/u)
  await assert.rejects(lstat(join(root, 'private')), { code: 'ENOENT' })
})

for (const kind of ['dir', 'file']) {
  test('拒绝链接跳转 ' + kind, async t => {
    const root = await workspace(t)
    const target = await workspace(t)
    const dir = join(root, 'private')
    const file = join(target, 'project.json')
    if (kind === 'file') await mkdir(dir)
    try {
      if (kind === 'dir') await symlink(target, dir, 'dir')
      else await symlink(file, join(dir, 'project.json'), 'file')
    } catch (error) {
      if (process.platform === 'win32' && error.code === 'EPERM') return t.skip('当前环境无法创建符号链接')
      throw error
    }
    await assert.rejects(initRoom(args, root))
    await assert.rejects(lstat(file), { code: 'ENOENT' })
  })
}
