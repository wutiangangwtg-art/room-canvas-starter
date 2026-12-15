// Reuse relief across colour variants. Only the two display resolutions are cached.
const reliefs = new Map()
const kinds = new Set(['oak', 'veneer', 'stone', 'travertine', 'marble', 'terrazzo',
  'ribbed', 'kitkat', 'slab', 'mosaic'])

export function drawPattern({ color, pattern: kind }, size = 512) {
  const canvas = document.createElement('canvas')
  const n = kinds.has(kind) ? Math.min(1024, Math.max(1, Math.round(size) || 1)) : 1
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d', { alpha: false })
  if (n === 1) {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1, 1)
    return canvas
  }

  let seed = 8941
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  const key = kind + ':' + n
  let relief = reliefs.get(key)
  if (!relief) {
    relief = new Int8Array(n * n)
    const grid = new Float32Array(256 * 256)
    for (let i = 0; i < grid.length; i++) grid[i] = random() * 2 - 1

    // Periodic value noise. Both frequencies are powers of two so opposite edges join.
    function noise(u, v, sx, sy = sx) {
      const x = u * sx, y = v * sy
      const ix = Math.floor(x), iy = Math.floor(y)
      const x0 = ix & (sx - 1), x1 = (ix + 1) & (sx - 1)
      const y0 = (iy & (sy - 1)) * 256, y1 = ((iy + 1) & (sy - 1)) * 256
      const a = x - ix, b = y - iy
      const r = a * a * (3 - 2 * a), s = b * b * (3 - 2 * b)
      return (grid[x0 + y0] * (1 - r) + grid[x1 + y0] * r) * (1 - s)
           + (grid[x0 + y1] * (1 - r) + grid[x1 + y1] * r) * s
    }

    // Coverage of a joint of the specified width in a 512 px repeat.
    function seam(t, count, width) {
      const d = Math.abs(t * count - Math.round(t * count)) * 512 / count
      const px = 512 / n
      return Math.max(0, Math.min(1, width / px, ((width + px) / 2 - d) / px))
    }

    function shade(u, v) {
      const grit = noise(u, v, 256)
      if (kind === 'oak' || kind === 'veneer') {
        const floor = kind === 'oak'
        const warp = noise(u, v, 8, 2) * (floor ? 0.012 : 0.003) + noise(u, v, 16, 8) * 0.0015
        const x = u + warp
        let wood = 8 * noise(x, v, 32, 2) + 9 * noise(x, v, 128, 4)
          + 6 * noise(x, v, 256, 8) + 4 * grit
        if (floor) {
          const plank = Math.floor(u * 10)
          const offset = (plank * 0.382) % 1
          wood += 10 * grid[plank] - 33 * Math.max(seam(u, 10, 1.2), seam(v + offset, 1, 1.2))
        }
        return wood
      }

      const cloud = noise(u, v, 4)
      const mist = noise(u, v, 16)
      const sand = noise(u, v, 64)
      const base = 4 * cloud + 3 * mist + 2 * sand + 4 * grit
      if (kind === 'ribbed') {
        const ridge = u * Math.PI * 48
        return base + 9 * Math.sin(ridge) - 6 * Math.cos(ridge) - 26 * seam(u, 24, 2.5)
      }
      if (kind === 'kitkat' || kind === 'mosaic') {
        const split = (Math.floor(u * 8) + Math.floor(v * 8)) % 2
        const cols = kind === 'kitkat' ? 24 : split ? 16 : 8
        const rows = kind === 'kitkat' ? 4 : cols
        const tint = grid[Math.floor(u * cols) + 256 * Math.floor(v * rows)]
        const joint = Math.max(seam(u, cols, 2), seam(v, rows, 2))
        const rim = Math.max(seam(u, cols, 5), seam(v, rows, 5))
        return 12 * tint + base + 68 * joint - 17 * rim
      }
      if (kind === 'travertine') {
        const y = v + 0.009 * cloud + 0.003 * mist
        const strata = noise(u, y, 4, 64)
        const pores = noise(u, y, 64, 256) + 0.5 * grit + 0.28 * strata
        return base + 6 * strata - 48 * Math.max(0, pores - 0.8)
      }
      if (kind === 'marble' || kind === 'slab') {
        const bend = 0.18 * cloud + 0.032 * mist + 0.007 * sand + 0.003 * grit
        const t = u + v + bend
        const vein = 23 * seam(t, 2, 1.7) + 10 * seam(t, 2, 8)
          + 13 * seam(t + 0.09 * noise(u, v, 8), 2, 1.5)
        if (kind === 'marble') return 1.5 * base - vein * (1 + 0.6 * mist)
        return base - 0.35 * vein - 23 * Math.max(seam(u, 1, 1.4), seam(v, 1, 1.4))
      }
      if (kind === 'stone') return base + 4 * grit - 27 * Math.max(seam(u, 2, 1.6), seam(v, 2, 1.6))
      return base
    }

    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        relief[y * n + x] = Math.round(shade((x + 0.5) / n, (y + 0.5) / n))
      }
    }
    if (n === 128 || n === 512) reliefs.set(key, relief)
  }

  const rgb = Number.parseInt(color.slice(1), 16)
  const r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, b = rgb & 255
  const image = ctx.createImageData(n, n)
  for (let i = 0, k = 0; i < relief.length; i++, k += 4) {
    const d = relief[i]
    image.data[k] = r + d
    image.data[k + 1] = g + d
    image.data[k + 2] = b + d
    image.data[k + 3] = 255
  }
  ctx.putImageData(image, 0, 0)

  if (kind === 'terrazzo') {
    // Re-seed so identical chips appear on a fresh and a cached tile.
    seed = 498
    const chips = ['#674c404c', '#fdfbf4ac', '#483d3a86', '#fff6db8c', '#94584366']
    ctx.save()
    ctx.scale(n / 512, n / 512)
    for (let i = 0; i < 780; i++) {
      const radius = 1.4 + 8.5 * random() ** 2
      const x = random() * 512, y = random() * 512
      const sides = 4 + Math.floor(4 * random())
      const shape = new Path2D()
      for (let j = 0; j < sides; j++) {
        const angle = (j + random() * 0.55) * Math.PI * 2 / sides
        const distance = radius * (0.55 + random() * 0.45)
        shape.lineTo(distance * Math.cos(angle), distance * Math.sin(angle))
      }
      shape.closePath()
      ctx.fillStyle = chips[i % chips.length]
      for (let a = x + radius > 512 ? x - 512 : x; a < 512 + radius; a += 512) {
        for (let b = y + radius > 512 ? y - 512 : y; b < 512 + radius; b += 512) {
          ctx.save()
          ctx.translate(a, b)
          ctx.fill(shape)
          ctx.restore()
        }
      }
    }
    ctx.restore()
  }
  return canvas
}
