import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { Reflector } from 'three/addons/objects/Reflector.js'

// Metal and glazed ceramic need a broad source to reflect. Share one small
// radiance map across rooms and keep it separate from the direct window light.
export function indoorOptics(renderer, rooms, contact) {
  if (!renderer.extensions.has('EXT_color_buffer_float')) {
    return { update() {}, dispose() {} }
  }
  const mirrors = []
  const finishes = new Map()
  for (const room of rooms) {
    for (const [obj, mat] of room.meshes) {
      if (obj.userData.bathMirror) {
        const glass = new Reflector(obj.geometry, {
          textureWidth: 768, textureHeight: 512, multisample: 0,
          color: 0xb5b4b2, clipBias: .001
        })
        // The reflection has its own viewpoint. Reusing the main depth buffer
        // here would stamp the outlines of objects on top of their reflections.
        const reflect = glass.onBeforeRender
        glass.onBeforeRender = (gl, scene, camera) => {
          // All subpixel passes share the first unshifted mirror image.
          if (scene.overrideMaterial || !camera.isPerspectiveCamera || contact.rcSample.value.z !== 0) return
          const last = contact.rcView.value.z
          contact.rcView.value.z = 0
          try { reflect.call(glass, gl, scene, camera) }
          finally { contact.rcView.value.z = last }
        }
        glass.position.copy(obj.position)
        glass.quaternion.copy(obj.quaternion)
        glass.scale.copy(obj.scale)
        glass.visible = false
        obj.parent.add(glass)
        mirrors.push({ room, obj, glass })
      } else if (mat.isMeshStandardMaterial && (mat.metalness > .08 || mat.roughness < .42)) {
        finishes.set(mat, mat.metalness > .25 ? .73 : .29)
      }
    }
  }
  let probe
  function update(active, day, inside, quality, moving) {
    for (const { room, obj, glass } of mirrors) {
      glass.visible = !!(active === room && inside > .98)
      obj.visible = !glass.visible
      if (glass.visible) {
        const edge = moving ? 384 : { eco: 528, standard: 768, high: 1152 }[quality]
        glass.getRenderTarget().setSize(edge, Math.round(edge * 2 / 3))
      }
    }
    if (!probe && inside > 0 && finishes.size) {
      const studio = new RoomEnvironment()
      const generator = new THREE.PMREMGenerator(renderer)
      try {
        probe = generator.fromScene(studio, .035, .1, 100, { size: 64 })
      } finally {
        studio.dispose()
        generator.dispose()
      }
      for (const mat of finishes.keys()) {
        mat.envMap = probe.texture
        mat.needsUpdate = true
      }
    }
    if (probe) {
      for (const [mat, strength] of finishes) mat.envMapIntensity = inside * strength * (.42 + day * .58)
    }
  }
  return { update, dispose() {
    for (const { glass } of mirrors) {
      glass.removeFromParent()
      glass.dispose()
    }
    for (const mat of finishes.keys()) mat.envMap = null
    probe?.dispose()
  } }
}
