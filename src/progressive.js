import * as THREE from 'three'

// Budgets are in physical pixels, independent of CSS size and display density.
const tiers = [
  { name: 'eco',      motion: 530000,  still: 1240000, passes: 3,  depth: 896 },
  { name: 'standard', motion: 1050000, still: 2350000, passes: 7,  depth: 1536 },
  { name: 'high',     motion: 1820000, still: 4000000, passes: 13, depth: 2048 }
]

export function adaptiveQuality({ hardwareConcurrency: cores, deviceMemory: memory }, floats) {
  const ceiling = !floats || cores <= 4 || memory <= 4 ? 0 : cores >= 8 ? 2 : 1
  let level = ceiling, slow = 0, fast = 0
  return {
    get(preference) {
      return tiers.find(t => t.name === preference) ?? tiers[level]
    },
    // Measure consecutive animation frames only. A pause between inputs, a
    // single shader compile or a background tab is not a performance signal.
    observe(ms, moving = true) {
      if (!(ms > 0) || ms > 1000) return
      slow = ms > (moving ? 36 : 50) ? slow + 1 : 0
      fast = moving && ms < 21 ? fast + 1 : 0
      if (slow >= 4 || fast >= 45) {
        level = THREE.MathUtils.clamp(level + (slow ? -1 : 1), 0, ceiling)
        slow = fast = 0
      }
    }
  }
}

export function pixelRatio(width, height, dpr, pixels, maxEdge) {
  return Math.min(dpr || 1, 2, Math.sqrt(pixels / (width * height)), maxEdge / Math.max(width, height))
}

// Opposite pairs around the true lens position keep the image centred. The
// solar disc and contact samples use independent sequences.
export function sampleOffset(index) {
  if (!index) return { x: 0, y: 0, u: 0, v: 0, phase: 0 }
  const pair = Math.floor((index - 1) / 2)
  const sign = index % 2 ? 1 : -1
  const angle = pair * 2.399963 + .58
  const radius = sign * (.22 + .23 * ((pair * .618034) % 1))
  const disc = sign * (.007 + .011 * ((pair * .754878) % 1))
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius,
    u: Math.sin(angle * 1.37) * disc, v: Math.cos(angle * 1.37) * disc, phase: (index * .618034) % 1 }
}

// Accumulate the displayed samples in one 8-bit buffer. Reading the default
// framebuffer preserves the original tone mapping, unlit skies and mirror.
export function accumulation(renderer) {
  const geometry = new THREE.PlaneGeometry(2, 2)
  const uniforms = { previous: { value: null }, weight: { value: 1 } }
  const material = new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `varying vec2 vUv;
      uniform sampler2D previous;
      uniform float weight;
      void main(){gl_FragColor=vec4(texture2D(previous,vUv).rgb,weight);}`
  })
  const quad = new THREE.Mesh(geometry, material)
  quad.frustumCulled = false
  const camera = new THREE.Camera()
  const size = new THREE.Vector2()
  let buffer, count = 0
  function overlay(weight) {
    const auto = renderer.autoClear
    renderer.autoClear = false
    uniforms.weight.value = weight
    try { renderer.render(quad, camera) }
    finally { renderer.autoClear = auto }
  }
  function release() {
    count = 0
    buffer?.dispose()
    buffer = uniforms.previous.value = null
  }
  return {
    reset() { count = 0 },
    release,
    present() {
      if (count) overlay(1)
      return count > 0
    },
    add() {
      renderer.getDrawingBufferSize(size)
      if (buffer?.image.width !== size.x || buffer.image.height !== size.y) {
        release()
        buffer = uniforms.previous.value = new THREE.FramebufferTexture(size.x, size.y)
      }
      if (count) overlay(count / (count + 1))
      renderer.copyFramebufferToTexture(buffer)
      return ++count
    },
    dispose() { release(); geometry.dispose(); material.dispose() }
  }
}
