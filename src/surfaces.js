import * as THREE from 'three'

import { imageUrl } from './catalog.js'
import { drawPattern } from './pattern.js'

const roughness = { floor: 0.62, wood: 0.53, wall: 0.86 }

function paper(size) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = size
  return tile.getContext('2d', { alpha: false })
}

function tiled(image) {
  const texture = new THREE.Texture(image)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

export function createSurfaces(materials, redraw, report) {
  const library = new Map(materials.map(item => [item.id, item]))
  const cache = new Map()
  const assets = new Map()
  const pending = new Map()
  const bindings = new Map()
  const blends = new Map()
  let disposed = false

  function create(surface) {
    const mat = new THREE.MeshStandardMaterial({ roughness: roughness[surface] })
    bindings.set(mat, null)
    return mat
  }

  function replace(mat, texture, animate) {
    const previous = blends.get(mat)
    if (previous) blends.delete(mat)
    if (animate && mat.map && mat.map !== texture) {
      // A new fade starts at the last displayed mixture, including an interrupted fade.
      const ctx = paper(256)
      ctx.drawImage(mat.map.image, 0, 0, 256, 256)
      const mixed = tiled(ctx.canvas)
      mixed.generateMipmaps = false
      mixed.minFilter = THREE.LinearFilter
      blends.set(mat, { ctx, mixed, from: mat.map.image, texture, start: performance.now() })
      mat.map = mixed
    } else {
      mat.map = texture
      mat.needsUpdate = true
    }
    previous?.mixed.dispose()
    redraw()
  }

  function select(mat, id, animate) {
    if (bindings.get(mat)?.id === id) return
    const item = library.get(id)
    if (!item) return
    const token = { id }
    bindings.set(mat, token)
    if (!cache.has(id)) cache.set(id, tiled(drawPattern(item)))
    const fallback = cache.get(id)
    const url = imageUrl(item)
    if (!url || assets.has(id)) {
      replace(mat, assets.get(id) || fallback, animate)
      return
    }
    if (!mat.map) replace(mat, fallback, false)
    if (!pending.has(id)) {
      const loading = new THREE.ImageLoader().loadAsync(url).then(image => {
        if (disposed) return null
        const map = tiled(image)
        assets.set(id, map)
        return map
      }).catch(() => null).finally(() => pending.delete(id))
      pending.set(id, { loading, reported: false })
    }
    const request = pending.get(id)
    request.loading.then(map => {
      if (disposed || bindings.get(mat) !== token) return
      if (!map && !request.reported) {
        request.reported = true
        report('纹理未能载入，已使用备用色。')
      }
      replace(mat, map || fallback, animate)
    })
  }

  function advance(time, reduced) {
    for (const [mat, blend] of blends) {
      const p = reduced ? 1 : THREE.MathUtils.clamp((time - blend.start) / 300, 0, 1)
      if (p === 1) {
        mat.map = blend.texture
        blend.mixed.dispose()
        blends.delete(mat)
        continue
      }
      const { ctx, from, texture, mixed } = blend
      ctx.globalAlpha = 1
      ctx.drawImage(from, 0, 0, 256, 256)
      ctx.globalAlpha = p * p * (3 - 2 * p)
      ctx.drawImage(texture.image, 0, 0, 256, 256)
      mixed.needsUpdate = true
    }
    return blends.size > 0
  }

  function dispose() {
    disposed = true
    for (const mat of bindings.keys()) mat.dispose()
    for (const map of cache.values()) map.dispose()
    for (const map of assets.values()) map.dispose()
    for (const { mixed } of blends.values()) mixed.dispose()
    cache.clear()
    assets.clear()
    pending.clear()
    bindings.clear()
    blends.clear()
  }

  return { create, select, advance, dispose }
}
