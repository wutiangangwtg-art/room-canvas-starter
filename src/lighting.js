import { apertures } from './openings.js'
import { fittedCeiling } from './interior.js'
import * as THREE from 'three'

// Resolve the dominant exterior window once per room. In an open living
// area all surfaces are shaded in the same world coordinates across the passage.
export function roomDaylight(rooms, areas) {
  const hosts = new Map(rooms.map(r => [r.id, r]))
  const windows = apertures(rooms).filter(o => o.kind === 'window' && !o.to)
  return room => {
    const zone = areas.get(room.id)
    const exterior = windows.filter(o => zone.has(o.from))
    const win = exterior.find(o => o.from === room.id) ?? exterior.sort((a, b) => b.width - a.width)[0]
    const bounds = new THREE.Vector4(...['left', 'right', 'top', 'bottom'].map(side =>
      room.openings?.some(o => o.kind === 'passage' && o.side === side && o.width >
        .7 * (['left', 'right'].includes(side) ? room.depth : room.width)) ? 0 : 1))
    const pos = new THREE.Vector4(0, 0, 0, 0)
    const dir = new THREE.Vector4(0, 0, 0, 0)
    const host = win ? hosts.get(win.from) : room
    if (win || (!room.openings?.length && fittedCeiling(room) && room.kind !== 'bath')) {
      const vertical = win?.vertical ?? true
      const sign = win?.inward ?? 1
      const tall = vertical && sign > 0 && (host.kind === 'balcony' || fittedCeiling(host)) && host.kind !== 'bath'
      const high = host.height * (tall ? .94 : .85)
      const low = tall ? host.height * .04 : Math.min(host.height * .44, host.kind === 'bath' ? 1.24 : .99)
      const x = vertical ? (win?.x ?? room.x) : win.x + win.width / 2
      const z = tall ? host.z + host.depth * .485 : win.z + (vertical ? win.width / 2 : 0)
      pos.set(x, z, tall ? host.depth * .355 : win.width / 2, (high + low) / 2)
      dir.set(vertical ? sign : 0, vertical ? 0 : sign, (high - low) / 2, tall ? 1 : 0)
    }
    // A directional key approximates the sky seen through the window.
    const key = dir.x ? new THREE.Vector3(-dir.x, .475, .38) :
      dir.y ? new THREE.Vector3(-.38, .475, -dir.y) : new THREE.Vector3(-1, .475, .38)
    return { pos, dir, bounds, key }
  }
}

// Express light falloff in room metres, independent of how the user orbits the scene.
// The window contribution is a soft approximation, not a solar or lux calculation.
const lightCode = `
uniform sampler2D rcDepth;
uniform mat4 rcInverse;
uniform vec3 rcView;
uniform vec3 rcSample;
uniform vec3 roomExtent;
uniform vec3 roomOrigin;
uniform vec4 roomLight;
uniform vec4 rcAperture;
uniform vec4 rcReveal;
uniform vec4 rcWalls;
uniform vec3 rcKey;
uniform vec4 rcMirror;
uniform float rcTile;
uniform float rcSurface;
uniform float rcDesk;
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
vec3 absorb = exp(-gaps * 4.1) * (1.0 - abs(nRC));
float dayRC = roomLight.x;
float inside = roomLight.y;
float focusRC = roomLight.z;

float leftRC = step(p.x, sizeRC.x*.5);
float backRC = step(p.z, sizeRC.z*.5);
absorb.x *= mix(rcWalls.y,rcWalls.x,leftRC);
absorb.z *= mix(rcWalls.w,rcWalls.z,backRC);
float shadeRC = (1.0 - .28 * absorb.x) * (1.0 - .35 * absorb.z)
  * (1.0 - .36 * absorb.y);
float wall = 1.0 - abs(nRC.y);
float floorRC = (1.0 - smoothstep(.01,.04,p.y)) * max(nRC.y, 0.0);
// Shade fixtures using their real footprints. Small contact shadows are
// filled in by the depth pass when the pointer stops.
float vanityLight = 0.;
if (rcMirror.w > .0) {
  vec3 bath = (p - rcMirror.xyz) / rcMirror.w;
  vec2 footprint = bath.xz - vec2(0.,.22);
  float under = max(.43*softBox(footprint,vec2(.32,.16),.22),
    .57*falloff((footprint-vec2(.74,0.))/vec2(.198,.31)));
  shadeRC *= 1. - under*floorRC;
  float rim = length(max(abs(bath.xy)-vec2(.398,.525),vec2(0.)));
  float backing = 1.-smoothstep(.0,.095,bath.z);
  vanityLight = exp(-rim*14.) * backing * max(nRC.z,0.);
  vanityLight += .08*falloff(footprint*vec2(1.9,3.7))*floorRC;
  float ledge = softBox(bath.xy + vec2(0.,1.005),vec2(.408,.258),.09);
  shadeRC *= 1.-.54*ledge*backing*max(0.,nRC.z);
  shadeRC *= 1.-.36*softBox(bath.xy-vec2(.74,-1.31),vec2(.164,.174),.09)*backing;
}
if (rcDesk > .0) {
  vec3 desk = (p - vec3(sizeRC.x*.5,0.,.062))/rcDesk;
  float recess = 1. - smoothstep(.11,.88,desk.z);
  shadeRC *= 1. - .38*recess*(1.-smoothstep(.35,.80,desk.y));
  float shelves = min(abs(desk.y-1.597),abs(desk.y-2.031));
  shadeRC *= 1.-.37*exp(-shelves*14.)*max(0.,nRC.z)*exp(-max(0.,desk.z)*12.);
}
if (focusRC > 0.0) {
  vec2 q = (p.xz - vec2(sizeRC.x * .5, .12)) / focusRC;
  float under = .85 * softBox(q - vec2(-.08,.65), vec2(1.38,.46),.175)
    + .65 * softBox(q - vec2(.13,1.88),vec2(.45,.218),.22)
    + .62 * softBox(q - vec2(-.68,1.97),vec2(.086),.119)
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
vec2 locRC = roomOrigin.xz+p.xz;
vec2 offsetRC = locRC - rcAperture.xy;
vec2 sideRC = vec2(rcReveal.y,-rcReveal.x);
float inDepth = max(0.,dot(offsetRC,rcReveal.xy));
float lateralRC = dot(offsetRC,sideRC);
float glossRC = max(0.,dot(nRC,normalize(vec3(-offsetRC.x,rcAperture.w - p.y,-offsetRC.y)+vec3(.0001))));
vec2 sunDirRC = rcKey.xz + rcSample.xy;
float facing = -dot(rcReveal.xy,sunDirRC);
float ray = inDepth / max(.05,facing);
float across = lateralRC + ray * dot(sunDirRC,sideRC);
float highRC = p.y + ray*rcKey.y - rcAperture.w;
float softness = .022+min(ray,10.)*.034;
float projected = step(.01,facing)*softBox(vec2(across,highRC),vec2(rcAperture.z,rcReveal.z),softness);
float mullion = abs(abs(across)-rcAperture.z*.454*rcReveal.w);
projected *= 1.-.72*falloff(vec2(mullion/(.019+.22*softness),0.));
projected *= 1. - smoothstep(.1,.75,abs(lateralRC)-rcAperture.z);
float spill = max(0.,abs(lateralRC)-rcAperture.z);
float attenuation = 1./(1.+.109*inDepth*inDepth+1.5*spill*spill);
float openingRC = min(1.,rcAperture.z*rcReveal.z*1.1);
float windowRC = openingRC * attenuation;
float bounceRC = smoothstep(.0,1.0,p.y) * (1.0-smoothstep(1.45,3.,p.y));
vec3 beam = reflectedLight.directDiffuse + reflectedLight.directSpecular;
vec3 indirectRC = max(vec3(0.),outgoingLight-beam);
vec3 softday = indirectRC * vec3(.91,.85,.794) * (.58+1.04*windowRC);
softday += diffuseColor.rgb*(vec3(.66,.70,.736)*windowRC*(.08+1.04*glossRC)
  +vec3(.142,.102,.068)*(.26+.64*bounceRC+.27*max(0.,-nRC.y))*(.52+windowRC));
vec3 litRC = softday + beam * (.035+.92*projected);
// Intersect the reflected ray with the window. Rough surfaces broaden the lobe.
vec3 eyeRC = normalize(cameraPosition-roomOrigin-p);
vec3 refRC = reflect(-eyeRC,nRC);
float outRC = -dot(refRC.xz,rcReveal.xy);
if (outRC > .01 && inDepth > .001 && inside > .0) {
  float tRC = inDepth/outRC;
  vec2 hitRC = vec2(lateralRC,p.y-rcAperture.w)+tRC*vec2(dot(refRC.xz,sideRC),refRC.y);
  vec2 extRC = vec2(rcAperture.z,rcReveal.z);
  float coneRC = .018 + tRC * roughnessFactor*roughnessFactor*1.5;
  vec2 ampRC = extRC/(extRC+coneRC);
  float shineRC = smoothstep(.0,.10,inDepth)*softBox(hitRC,extRC*.83,coneRC) * ampRC.x*ampRC.y;
  float fRC = .04+.53*pow(clamp(1.-dot(eyeRC,nRC),0.,1.),5.);
  litRC += vec3(.92,.97,1.) * shineRC * fRC * 4.6;
}
float ceilingGap = max(0.0,sizeRC.y - p.y);
float slot = max(max(absorb.x,absorb.z)*.8,.12)*max(0.,-nRC.y);
float band = exp(-ceilingGap * 7.) * wall;
float pool = 0.;
for(int s = 0; s < 2; s++){
  float centerRC = s == 0 ? .31 : .65;
  float radiusRC = .14 + ceilingGap * .42;
  pool += falloff(vec2(p.x-sizeRC.x*centerRC, p.z-.16)/radiusRC)
    * smoothstep(.0,.52,ceilingGap) * exp(-ceilingGap*.70);
}
vec3 warmth = vec3(1.,.646,.361);
vec3 practicalRC = diffuseColor.rgb * warmth * (band*.45 + slot*.59 + pool*1.04);
float fixture = max(0.,roomLight.w);
float artificialRC = step(0.,roomLight.w);
practicalRC += diffuseColor.rgb * vec3(1.,.58,.24) * (2.35 * vanityLight);
vec3 nightRC = outgoingLight * vec3(.89,.836,.781) + practicalRC*mix(.11,1.03,fixture)*artificialRC;
nightRC += diffuseColor.rgb * (vec3(.02,.025,.042)*windowRC + vec3(.04,.023,.014)*(.52+.48*bounceRC));
litRC += practicalRC*.13*fixture + diffuseColor.rgb*vec3(.67,.39,.15)*vanityLight*artificialRC;
outgoingLight = mix(outgoingLight,mix(nightRC,litRC,dayRC),inside);

if (rcTile > 0.) {
  vec2 uv = rcSurface == 1. ? p.xz : vec2(abs(nRC.z) > .5 ? p.x : p.z,p.y);
  vec2 tileM = vec2(1.2,.6);
  vec2 joint = abs(fract((uv-.05)/tileM+.5)-.5)*tileM;
  vec2 aa = max(.0002*vec2(1.),fwidth(uv));
  vec2 seam = (1. - smoothstep(vec2(.0008),vec2(.0008)+aa,joint))*min(vec2(1.),.003/aa);
  shadeRC *= 1.-.29*max(seam.x,seam.y);
}
#ifdef USE_MAP
if (rcSurface == 3.) {
  float u = vMapUv.x + .008*sin(9.*vMapUv.y + vMapUv.x*11.);
  float a = 670.*u + 3.*sin(61.*u) + .7*sin(160.*u);
  float keep = 1.-smoothstep(.65,3.1,fwidth(a));
  shadeRC *= 1.+keep*(.033*sin(a)+.024*sin(a*1.61));
}
#endif
float noiseRC = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
// Depth samples use view-space metres, so the radius stays local to contact edges.
if (rcView.z > .0) {
  vec2 texelRC = gl_FragCoord.xy / rcView.xy;
  vec2 radiusRC = rcView.z / rcView.xy / (isOrthographic ? 1. : max(.3,vViewPosition.z));
  float occlusion = 0.0;
  float angleRC = 6.283185 * (noiseRC + rcSample.z);
  vec2 phaseRC = vec2(cos(angleRC),sin(angleRC));
  for (int j = 0; j < 24; j++) {
    phaseRC = mat2(-.73737,.67549,-.67549,-.73737) * phaseRC;
    float radiusStep = (float(j) + .75) / 24.0;
    vec2 sampleUV = texelRC + phaseRC * radiusRC * (.06 + radiusStep * radiusStep);
    float z = texture2D(rcDepth, sampleUV).x;
    vec4 fragView = rcInverse * vec4(sampleUV * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
    vec3 delta = fragView.xyz / fragView.w + vViewPosition;
    float len = length(delta);
    occlusion += max(0.0, (dot(normal,delta)-.003) / (len+.0001) - .07)
      * (1.0 - smoothstep(.02,.46,len));
  }
  shadeRC *= max(.45, 1.0 - occlusion * .090);
}
outgoingLight *= mix(shadeRC,1.,.09*dayRC*inside*(1.-floorRC)) * (.995 + .01 * noiseRC);
`

export function roomLighting(data, root, scale, contact, windows) {
  const size = { value: new THREE.Vector3(data.width, data.height, data.depth) }
  const base = { value: root.position }
  const fitted = fittedCeiling(data)
  const factor = { value: new THREE.Vector4(1, 0, data.kind === 'lounge' ? scale : 0, +fitted) }
  const { pos, dir, bounds, key } = windows
  const mirror = new THREE.Vector4(0, 0, 0, 0)
  const pane = root.getObjectByProperty('name', 'vanity-mirror')
  if (pane) {
    const center = root.worldToLocal(pane.getWorldPosition(new THREE.Vector3()))
    mirror.set(center.x, center.y, center.z, pane.getWorldScale(new THREE.Vector3()).x)
  }
  const strips = new Map()
  const seen = new Set()
  root.traverse(obj => {
    const m = obj.material
    if (m?.userData.strip) strips.set(m, m.color.clone())
    if (!m?.isMeshStandardMaterial || seen.has(m)) return
    seen.add(m)
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, contact, { roomExtent: size, roomOrigin: base, roomLight: factor,
        rcAperture: { value: pos }, rcReveal: { value: dir }, rcWalls: { value: bounds }, rcKey: { value: key },
        rcMirror: { value: mirror }, rcDesk: { value: data.kind === 'work' ? scale : 0 },
        rcTile: m.userData.tile ?? { value: 0 },
        rcSurface: { value: { floor: 1, wall: 2, wood: 3 }[m.userData.surface] ?? 0 } })
      shader.fragmentShader = lightCode + shader.fragmentShader.replace('#include <opaque_fragment>',
        lightBody + '\n#include <opaque_fragment>')
    }
    m.customProgramCacheKey = () => 'room-light-v2'
  })
  return (day, amount, softVisible, lamps = true) => {
    for (const [m, color] of strips) m.color.copy(color).multiplyScalar(lamps ? 1 : .027)
    factor.value.w = lamps ? +fitted : -1
    factor.value.x = day
    factor.value.y = amount
    factor.value.z = softVisible && data.kind === 'lounge' ? scale : 0
  }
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
    rcSample: { value: new THREE.Vector3() },
    rcInverse: { value: new THREE.Matrix4() },
    rcView: { value: new THREE.Vector3(1, 1, 0) }
  }
  function prepare(scene, camera, enabled, transparent = [], maxEdge = 1536) {
    uniforms.rcView.value.z = 0
    if (!enabled) return
    renderer.getDrawingBufferSize(screen)
    const ratio = Math.min(1, maxEdge / Math.max(screen.x, screen.y))
    target.setSize(Math.max(1, Math.round(screen.x * ratio)), Math.max(1, Math.round(screen.y * ratio)))
    const wasShadowing = renderer.shadowMap.enabled
    const saved = scene.overrideMaterial
    const prev = renderer.getRenderTarget()
    const visible = transparent.filter(obj => obj.visible)
    try {
      for (const mesh of visible) mesh.visible = false
      renderer.shadowMap.enabled = false
      scene.overrideMaterial = material
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
    } finally {
      for (const mesh of visible) mesh.visible = true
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
