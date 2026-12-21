import { bathFixtures } from './bath.js'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// Compact fixtures in metres. Fit the whole set together, keeping clear of wall trim.
const sizes = {
  kitchen: [2.3, 2.3, 1.2],
  bath: [2.5, 1.6, 2.12],
  entry: [1.77, 1.8, .92],
  balcony: [1.9, 3.4, 1.55]
}

export function addFixtures(parent, room, wood) {
  if (!Object.hasOwn(sizes, room.kind)) return
  const [w, d, h] = sizes[room.kind]
  const scale = Math.min(1, (room.width - .16) / (w - .16),
    (room.depth - .16) / (d - .16), (room.height - .08) / h)
  const group = new THREE.Group()
  group.scale.setScalar(scale)
  group.position.set((room.width - w * scale) / 2, 0, .08 * (1 - scale))
  if (room.kind === 'kitchen') group.position.x = room.width - w * scale - group.position.z
  if (room.kind === 'entry') group.position.z = room.depth - d * scale - group.position.z
  if (room.kind === 'balcony') group.position.x = .08 * (1 - scale)
  parent.add(group)
  if (room.kind === 'bath') return bathFixtures(group, room, wood)

  const finish = (color, roughness = .5, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness })
  const dark = finish(0x393635, .39, .28)
  const porcelain = finish(0xf7f3ed, .24)
  const steel = finish(0xaca99f, .3, .62)
  function put(geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    group.add(mesh)
    return mesh
  }
  function box(mat, x, y, z, width, height, depth, r = 0) {
    return put(r ? new RoundedBoxGeometry(width, height, depth, 1, r)
      : new THREE.BoxGeometry(width, height, depth), mat, x, y, z)
  }
  function disc(mat, x, y, z, radius, height, base = radius) {
    return put(new THREE.CylinderGeometry(radius, base, height, 32), mat, x, y, z)
  }
  function tap(x, y, z) {
    disc(steel, x, y + .13, z, .015, .26)
    box(steel, x, y + .255, z + .084, .03, .027, .19, .006)
  }

  if (room.kind === 'kitchen') {
    const stone = finish(0xc4b8a9)
    box(dark, 1.15, .425, .34, 2.1, .85, .48)
    box(dark, 1.96, .425, 1.38, .48, .85, 1.6)
    for (let i = 0; i < 3; i++) {
      box(wood, .34 + .52 * i, .46, .604, .514, .74, .042, .004)
      box(wood, 1.69, .46, .89 + .53 * i, .042, .74, .524, .004)
    }
    box(stone, 1.15, .86, .36, 2.14, .04, .56, .006)
    box(stone, 1.94, .86, 1.43, .56, .04, 1.58, .006)
    box(steel, .7, .884, .36, .63, .014, .38, .007)
    box(dark, .7, .893, .36, .59, .008, .34, .004)
    disc(steel, .7, .899, .36, .044, .004)
    tap(.7, .88, .127)
    box(dark, 1.94, .89, 1.46, .47, .02, .77, .009)
    for (const z of [1.28, 1.64]) {
      disc(steel, 1.94, .904, z, .137, .008)
      disc(dark, 1.94, .912, z, .129, .009)
    }
  }

  if (room.kind === 'entry') {
    box(dark, .885, .08, 1.536, 1.42, .16, .244)
    for (const x of [.375, .885, 1.395]) box(wood, x, .473, 1.54, .504, .63, .293, .005)
    box(wood, .885, .806, 1.54, 1.53, .034, .307, .006)
    disc(porcelain, 1.33, .862, 1.54, .12, .078, .064)
  }

  if (room.kind === 'balcony') {
    const length = (room.depth - .2) / scale
    const z = (.1 - group.position.z) / scale
    box(dark, .111, 1.09, z + length / 2, .048, .044, length)
    for (let i = 0; i <= 4; i++) box(dark, .111, .54, z + i * length / 4, .026, 1.08, .026)
    const pot = [[0,0],[.142,0],[.15,.014],[.181,.33],[.18,.34],[.16,.34],[.159,.307],[0,.307]]
    put(new THREE.LatheGeometry(pot.map(p => new THREE.Vector2(...p)), 48),
      finish(0xccc0a7, .85), .62, 0, .56)
    disc(dark, .62, .31, .56, .157, .012)
    // Fold each blade along its midrib and spread the outer leaves lower.
    const blade = new THREE.PlaneGeometry(1, 1, 6, 18)
    const pos = blade.attributes.position
    const color = []
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) * 2, v = pos.getY(i) + .5
      const r = .002 + .049 * Math.pow(Math.sin(Math.PI * v), .68)
      pos.setXYZ(i, u * r, v - .48*v*v*v, .36*v*v - .35*r*Math.abs(u))
      const f = (.50 + .44*v) * (Math.abs(u) < .01 ? 1.25 : 1)
      color.push(.14*f, .217*f, .072*f)
    }
    blade.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
    blade.computeVertexNormals()
    const foliage = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({
      roughness: .71, vertexColors: true, side: THREE.DoubleSide
    }), 28)
    const pose = new THREE.Object3D()
    for (let i = 0; i < foliage.count; i++) {
      const t = i / foliage.count, a = i * 2.4
      pose.position.set(.62 + .082 * t * Math.sin(a), .295, .56 + .082 * t * Math.cos(a))
      pose.rotation.set(.27 * t, a, .085 * Math.cos(4*a), 'YXZ')
      pose.scale.set(.9 + .1*Math.cos(a), 1.31 - t*.88, .42 + t*.5)
      pose.updateMatrix()
      foliage.setMatrixAt(i, pose.matrix)
    }
    group.add(foliage)
  }
}
