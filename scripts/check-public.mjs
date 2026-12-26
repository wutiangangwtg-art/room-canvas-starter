import { validChart } from './stars.mjs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

// Read the index, including any files added with git add --force.
// Pin each reviewed static image. Arbitrary photographs are never publishable.
const maps = new Map(Object.entries({
  "docs/cover-v2.0.0.jpg": "3664b9a84729b6cdd2823d8092d7d139d9928782d4b325d1a2df95edaa65cd01",
  "docs/light-v2.0.0.jpg": "43ccafb3e7d7648d0daeb97526dd7640da5b3b21d8a6e90a802cbec956be36e6",
  "docs/wechat-tip.png": "1d53f11c634f85b285b6454c579e35f2d1f9bc39465648943bb1645ec0bfc467",
  "docs/cover-v1.1.0.jpg": "09c197cb41184f726655bfb9f4afe89667c06f657b33acf70d5faffaf2cb2312",
  "docs/guide-v1.1.0.jpg": "fd181f65dab1751415e5bb84c860a14914821a4f67ab5ee89879e7cecfff9ee6",
  "docs/cover-v1.2.0.jpg": "2c2d96e70b4892cafe39d7ae8707c4a51c0d4858fdc01ef46c7f114991ebe1d6",
  "docs/guide-v1.2.0.jpg": "24e11e99e16356161043e1e89514a071e9bc781c8f5ae4493b84afd71aece12a",
  "docs/poster-v1.2.0.jpg": "5fc1a947ea1cbf19a64e8a1ca9cc17730c6d22af2f38f7c8e57811068f6f2e44",

  "docs/kitchen-v1.1.0.jpg": "a8ea8a667629899b818bcbbf510efe24c50b3a313cb738b506a80ab2d46dc3c5",
  "docs/lounge-v1.1.0.jpg": "07b01d2a3cdb9837df2fa0018955ec437ddd76a5541c07ef05d29047286e45be",
  "docs/vanity-v1.1.0.jpg": "172189bdc9f920c58d8f346a30d6da1b44594e212a5e0590be42bb53ff2d9415",
  "textures/wood_floor.jpg": "111011f6955a4c5d78f43187f9ec6c0458c134940f0fbd723e8d9745b9bdb41f",
  "textures/herringbone_parquet.jpg": "1a30e6ece8a83330b7b9f85b6e10844599b387d37bbce8e1130c6b8d53fced7e",
  "textures/interior_tiles.jpg": "f18899813fb73f64c80cc0cdf442dbe5838c2f3b6cf69918db7a03bf6bca1347",
  "textures/marble_tiles.jpg": "22b5faeebc5364e0ec9414b89173e2414e0e3eb33ae0bfa454f0251408834f2f",
  "textures/terrazzo_tiles.jpg": "2481ca37f8fe5d8859baed2ff963863770c5b23b8614f4cc0fd5592bc2fa577f",
  "textures/long_white_tiles.jpg": "21454824742c402b8fc6ff487474f6d9b08c77f9fbab8c73f3e228037269f188",
  "textures/oak_veneer_01.jpg": "85bd1ef085381a38a2dffbec09cfd69eac7be494704fd51eba35fc0512e91660",
  "textures/american_walnut_veneer.jpg": "7c8ca3112c559fc157ac4e7ddce992ed38bb9914dde45436a6d08d9140b2b264",
  "textures/black_oak_veneer.jpg": "964e85fcce3197ddd774164970a89cde13bf2294fe993adbee2201561745c13b",
  "textures/grey_oak_veneer_01.jpg": "989aef3bc36740500a766c5a534299b96b97f9e394aa88830605430756e356c5"
}))
const allowed = new Set([
  ...maps.keys(),
  'docs/RECORDS.md',
  'src/cabinet.js',
  'src/controls.css',
  'src/controls.js',
  'src/photos.css',
  'src/photos.js',
  'src/records.css',
  'src/records.js',
  'src/walk.js',
  'src/workspace.js',
  'tests/cabinet.test.mjs',
  'tests/photos.test.mjs',
  'tests/records.test.mjs',
  'tests/workspace.test.mjs',
  'CHANGELOG.md',
  'docs/stars.svg',
  'scripts/stars.mjs',
  'tests/stars.test.mjs',
  '.github/workflows/stars.yml',
  'docs/STUDIO.md',
  'src/studio.js',
  'src/frame.js',
  'src/progressive.js',
  'scripts/frame.mjs',
  'studio/frame.py',
  'tests/frame.test.mjs',
  'tests/progressive.test.mjs',
  'scripts/studio.mjs',
  'studio/render.py',
  'studio/lounge.py',
  'studio/kitchen.py',
  'studio/vanity.py',
  'tests/studio.test.mjs',
  'src/accents.js',
  'src/interior.js',
  'src/lighting.js',
  'src/lounge.js',
  'src/window.js',
  'tests/interior.test.mjs',
  'docs/START.md',
  'docs/MATERIALS.md',
  'scripts/init-room.mjs',
  'src/catalog.js',
  'src/library.js',
  'src/pattern.js',
  'src/start.css',
  'src/start.js',
  'tests/catalog.test.mjs',
  'tests/init-room.test.mjs',

  '.gitignore',
  'AGENTS.md',
  'README.md',
  'docs/ARCHITECTURE.md',
  'docs/DATA.md',
  'example/project.json',
  'index.html',
  'package-lock.json',
  'package.json',
  'scripts/check-public.mjs',
  'server.mjs',
  'src/furnish.js',
  'src/fixtures.js',
  'src/bath.js',
  'src/optics.js',
  'src/openings.js',
  'src/main.js',
  'src/plan.js',
  'src/scene.js',
  'src/style.css',
  'src/surfaces.js',
  'src/validate.js',
  'tests/server.test.mjs',
  'tests/validate.test.mjs'
])
const exampleHash = '57b2e4cac0d7e25e94c6a5f9d5da5902cefd0feb4f3d10fdad76ff7f87a1b403'
const git = (...args) => execFileSync('git', args, { maxBuffer: 1024 * 1024 * 4 })
const entries = git('ls-files', '--stage', '-z').toString('utf8').split('\0').filter(Boolean)
let unsafe = 0
for (const entry of entries) {
  const match = /^100644 ([a-f0-9]+) 0\t(.+)$/.exec(entry)
  if (!match || !allowed.delete(match[2])) {
    unsafe++
    continue
  }
  const [, oid, name] = match
  const size = Number(git('cat-file', '-s', oid))
  if (maps.has(name)) {
    if (size > 2 * 1024 * 1024 ||
        createHash('sha256').update(git('cat-file', 'blob', oid)).digest('hex') !== maps.get(name)) {
      console.error(name, '图片与通过审核的文件不符')
      unsafe++
    }
    continue
  }
  if (size > 192 * 1024) { unsafe++; continue }
  const bytes = git('cat-file', 'blob', oid)
  const text = bytes.toString('utf8')
  if (name === 'docs/stars.svg' && !validChart(text)) {
    console.error(name, '图表内容与统计值不符')
    unsafe++
    continue
  }
  const risk = [
    /\x00|\ufffd/,
    /(?:^|\s|["'\x60])(?:\/(?:Users|home)\/|[a-z]:[\\/]|file:\/\/)/im,
    /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i,
    /https?:\/\/(?:drive|docs)\.google\.com/i,
    /(?:github_pat_|gh[pousr]_|sk-)[\w-]{15,}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/
  ].some(rule => rule.test(text))
  const changed = name === 'example/project.json' && createHash('sha256').update(bytes).digest('hex') !== exampleHash
  if (risk || changed) {
    console.error(name, changed ? '示例与公开版本不一致' : '可能包含个人资料或密钥')
    unsafe++
  }
}
if (unsafe || allowed.size) {
  console.error('发布检查未通过。异常项', unsafe, '缺失项', allowed.size)
  process.exitCode = 1
} else {
  console.log('暂存文件通过清单检查。请继续人工复核代码、示例与提交身份。')
}
