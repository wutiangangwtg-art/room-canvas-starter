import * as THREE from 'three'

// Express light falloff in room metres, independent of how the user orbits the scene.
// The window contribution is a soft approximation, not a solar or lux calculation.
const lightCode = `
uniform sampler2D rcDepth;
uniform mat4 rcInverse;
uniform vec3 rcView;
uniform vec3 roomExtent;
uniform vec3 roomOrigin;
uniform vec4 roomLight;
float falloff(vec2 d) { return exp(-dot(d,d)); }
float softBox(vec2 p, vec2 halfSize, float blur) {
  vec2 v = max(abs(p) - halfSize, vec2(0.0)) / blur;
  return falloff(v);
}
`
const lightBody = `
vec3 p = cameraPosition - vViewPosition * mat3(viewMatrix) - roomOrigin;
vec3 sizeRC = roomExtent;
vec3 nRC = normal * mat3(viewMatrix);
vec3 gaps = max(min(p, sizeRC - p) - vec3(.05, .0, .05), vec3(.0));
vec3 absorb = exp(-gaps * 5.5) * (1.0 - abs(nRC));
float dayRC = roomLight.x;
float inside = roomLight.y;
float focusRC = roomLight.z;
float windowMix = roomLight.w * inside;
float shadeRC = (1.0 - .28 * absorb.x) * (1.0 - .35 * absorb.z)
  * (1.0 - .36 * absorb.y);
float wall = 1.0 - abs(nRC.y);
float floorRC = (1.0 - smoothstep(.01,.04,p.y)) * max(nRC.y, 0.0);
if (focusRC > 0.0) {
  vec2 q = (p.xz - vec2(sizeRC.x * .5, .12)) / focusRC;
  float under = .85 * softBox(q - vec2(-.08,.65), vec2(1.38,.46),.175)
    + .53 * softBox(q - vec2(.13,1.88),vec2(.51,.25),.165)
    + .58 * falloff((q - vec2(-.68,1.97)) * 4.5)
    + .79 * falloff((q - vec2(-1.795,.56)) * 4.45)
    + .88 * falloff((q - vec2(1.58,.53)) * 6.4);
  shadeRC *= 1.0 - min(.92, under) * floorRC;
  if (p.z < .125 && nRC.z > .8) {
    shadeRC *= 1.0 - .22 * softBox(vec2(q.x + .08,p.y / focusRC - .35),vec2(1.32,.335),.29);
    vec2 art = vec2(p.x - sizeRC.x * .48,p.y - sizeRC.y * .628);
    float fw = min(sizeRC.x * .365, sizeRC.y * .61);
    shadeRC *= 1.0 - .30 * softBox(art + vec2(-.009,.016),vec2(fw*.50,fw*.342),.036) * inside;
  }
}
vec2 aperture = vec2(p.z + .61 * p.x, p.y + .60 * p.x) / sizeRC.zy;
float projected = softBox(aperture - vec2(.485,.49),vec2(.229,.414),.042);
projected *= 1.0 - .57 * exp(-pow(abs(abs(aperture.x - .485) - .161) * 78.0,2.0));
float wash = 1.0 - smoothstep(.07,1.1,p.x / sizeRC.x);
vec3 beam = reflectedLight.directDiffuse + reflectedLight.directSpecular;
outgoingLight -= dayRC * windowMix * beam * (1.0 - projected) * .94;
outgoingLight *= mix(1.0,.56 + .61 * wash,windowMix * dayRC);
outgoingLight += diffuseColor.rgb * windowMix * dayRC * vec3(.37,.445,.505)
  * (.12 + .88 * wash) * (.58 + .42 * max(0.0,-nRC.x));
float ceilingGap = max(0.0,sizeRC.y - p.y);
float slot = exp(-min(gaps.x,gaps.z)*7.0) * max(0.,-nRC.y);
float band = exp(-ceilingGap * 8.0) * wall;
float pool = 0.0;
for(int s = 0; s < 2; s++){
  float centerRC = s == 0 ? .31 : .65;
  float radiusRC = .10 + ceilingGap * .36;
  pool += falloff(vec2(p.x-sizeRC.x*centerRC, p.z-.16)/radiusRC)
    * smoothstep(.0,.48,ceilingGap) * exp(-ceilingGap*.90);
}
vec3 warmth = vec3(1.,.69,.404);
outgoingLight += windowMix * diffuseColor.rgb * warmth * ((band * .92 + slot*.61)
  * mix(1.8, .36, dayRC) + pool * mix(2.5, .27, dayRC));
if (focusRC > 0. && p.x > sizeRC.x - .56 && p.y > .68 && p.y < 1.76 && p.z < sizeRC.z * .55) {
  float upper = p.y < 1.18 ? 1.18 : 1.76;
  float zone = smoothstep(.15,.19,p.z / sizeRC.z) * (1.-smoothstep(.532,.548,p.z/sizeRC.z));
  float shelf = exp(-3.9 * abs(upper - p.y)) * zone;
  outgoingLight += vec3(.38,.23,.123) * (shelf * .41 + .055) * (1.0 - dayRC * .58) * inside;
}
float noiseRC = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
// Depth samples use view-space metres, so the radius stays local to contact edges.
if (rcView.z > .0) {
  vec2 texelRC = gl_FragCoord.xy / rcView.xy;
  vec2 radiusRC = rcView.z / rcView.xy / max(.3,vViewPosition.z);
  float occlusion = 0.0;
  float angleRC = 6.283185 * noiseRC;
  vec2 phaseRC = vec2(cos(angleRC),sin(angleRC));
  for (int j = 0; j < 20; j++) {
    phaseRC = mat2(-.73737,.67549,-.67549,-.73737) * phaseRC;
    float radiusStep = (float(j) + .75) / 20.0;
    vec2 sampleUV = texelRC + phaseRC * radiusRC * (.06 + radiusStep * radiusStep);
    float z = texture2D(rcDepth, sampleUV).x;
    vec4 fragView = rcInverse * vec4(sampleUV * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
    vec3 delta = fragView.xyz / fragView.w + vViewPosition;
    float len = length(delta);
    occlusion += max(0.0, (dot(normal,delta)-.003) / (len+.0001) - .07)
      * (1.0 - smoothstep(.02,.46,len));
  }
  shadeRC *= max(.31, 1.0 - occlusion * .088);
}
outgoingLight *= shadeRC * (.988 + .024 * noiseRC);
`

export function roomLighting(data, root, scale, contact) {
  const size = { value: new THREE.Vector3(data.width, data.height, data.depth) }
  const base = { value: root.position }
  const fitted = data.kind !== 'empty' && Math.min(data.width, data.depth) >= 2.6 && data.height >= 2.16
  const factor = { value: new THREE.Vector4(1, 0, data.kind === 'lounge' ? scale : 0, +fitted) }
  const seen = new Set()
  root.traverse(obj => {
    const m = obj.material
    if (!m?.isMeshStandardMaterial || seen.has(m)) return
    seen.add(m)
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, contact, { roomExtent: size, roomOrigin: base, roomLight: factor })
      shader.fragmentShader = lightCode + shader.fragmentShader.replace('#include <opaque_fragment>',
        lightBody + '\n#include <opaque_fragment>')
    }
    m.customProgramCacheKey = () => 'room-light-v1'
  })
  return (day, amount) => { factor.value.x = day; factor.value.y = amount }
}

// Use one shared depth pass for the active room. Stop it while navigating.
export function contactPass(renderer) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)
  })
  const material = new THREE.MeshBasicMaterial({ colorWrite: false })
  const screen = new THREE.Vector2()
  const uniforms = {
    rcDepth: { value: null },
    rcInverse: { value: new THREE.Matrix4() },
    rcView: { value: new THREE.Vector3(1, 1, 0) }
  }
  function prepare(scene, camera, enabled) {
    uniforms.rcView.value.z = 0
    if (!enabled) return
    renderer.getDrawingBufferSize(screen)
    const ratio = Math.min(1, 1536 / Math.max(screen.x, screen.y))
    target.setSize(Math.max(1, Math.round(screen.x * ratio)), Math.max(1, Math.round(screen.y * ratio)))
    const wasShadowing = renderer.shadowMap.enabled
    const saved = scene.overrideMaterial
    const prev = renderer.getRenderTarget()
    try {
      renderer.shadowMap.enabled = false
      scene.overrideMaterial = material
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
    } finally {
      renderer.setRenderTarget(prev)
      renderer.shadowMap.enabled = wasShadowing
      scene.overrideMaterial = saved
    }
    uniforms.rcView.value.set(screen.x, screen.y, .155 * screen.y * camera.projectionMatrix.elements[5])
    uniforms.rcInverse.value.copy(camera.projectionMatrixInverse)
    uniforms.rcDepth.value = target.depthTexture
  }
  return { uniforms, prepare, dispose() { target.dispose(); material.dispose() } }
}
