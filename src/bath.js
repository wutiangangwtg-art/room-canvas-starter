import { drawers } from './cabinet.js'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// A continuous ceramic shell. Each section gives height, width, depth, front
// corner radius, optional depth offset and rear radius. Turning inward forms the bowl.
function shell(sections) {
  const positions = [], faces = []
  const steps = 10, n = 4 * (steps + 1)
  for (const [y, w, d, front, z = 0, back = front] of sections) {
    for (let q = 0; q < 4; q++) {
      const r = q < 2 ? front : back
      const cx = (q === 0 || q === 3 ? 1 : -1) * (w / 2 - r)
      const cz = (q < 2 ? 1 : -1) * (d / 2 - r) + z
      for (let i = 0; i <= steps; i++) {
        const a = Math.PI * .5 * (q + i / steps)
        positions.push(cx + r * Math.cos(a), y, cz + r * Math.sin(a))
      }
    }
  }
  const last = (sections.length - 1) * n
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n
    for (let row = 0; row < last; row += n) {
      const a = row + i, b = row + next
      faces.push(a, a + n, b, b, a + n, b + n)
    }
    if (i && next) faces.push(0, i, next, last, last + next, last + i)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(faces)
  g.computeVertexNormals()
  return g
}

export function bathFixtures(group, room, wood, parts = {}) {
  const wallMounted = new THREE.Group()
  group.add(wallMounted)
  const finish = (color, roughness, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness })
  const china = finish(0xf8f6ef, .19)
  const nickel = finish(0xbbafa1, .23, .5)
  const graphite = finish(0x403b36, .33, .43)
  const place = (parent, material, geom, x, y, z) => {
    const mesh = new THREE.Mesh(geom, material)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  const box = (p, m, x, y, z, w, h, d, r = .002) =>
    place(p, m, new RoundedBoxGeometry(w, h, d, 1, r), x, y, z)
  const cyl = (p, m, x, y, z, r, h, axis = 'y') => {
    const mesh = place(p, m, new THREE.CylinderGeometry(r, r, h, 32), x, y, z)
    if (axis === 'z') mesh.rotation.x = Math.PI / 2
    if (axis === 'x') mesh.rotation.z = Math.PI / 2
    return mesh
  }
  const tube = (p, m, r, points) => {
    const path = new THREE.CatmullRomCurve3(points.map(xyz => new THREE.Vector3(...xyz)))
    place(p, m, new THREE.TubeGeometry(path, 40, r, 10, false), 0, 0, 0)
  }

  // Floating drawers and a one-piece cast basin with a sloping floor.
  drawers(group, parts.drawer ?? wood, .5, .54, .805, .466, [.389, .628], .228)
  place(group, china, shell([
    [.748, .812, .504, .01], [.753, .83, .52, .012],
    [.863, .83, .52, .012], [.87, .828, .518, .012], [.873, .819, .51, .012],
    [.873, .597, .352, .078, .035], [.87, .579, .336, .071, .035],
    [.858, .568, .324, .069, .035], [.798, .544, .297, .075, .035],
    [.778, .509, .261, .08, .035], [.768, .46, .217, .088, .035],
    [.763, .32, .17, .08, .025], [.757, .068, .066, .032]
  ]), .5, 0, .317)
  cyl(group, graphite, .5, .76, .317, .032, .005)
  cyl(group, nickel, .5, .764, .317, .029, .004)
  cyl(group, nickel, .5, .876, .132, .031, .007)
  cyl(group, nickel, .5, .958, .132, .022, .16)
  cyl(group, graphite, .5, 1.039, .132, .021, .004)
  cyl(group, nickel, .5, 1.055, .132, .022, .028)
  box(group, nickel, .5, 1.069, .168, .025, .008, .102, .004)
  cyl(group, nickel, .5, 1.012, .209, .013, .156, 'z')
  cyl(group, nickel, .5, 1.002, .275, .011, .023)
  cyl(group, graphite, .5, .989, .275, .009, .004)
  const amber = finish(0x71412a, .18)
  const dispenser = new THREE.Group()
  dispenser.userData.soft = true
  group.add(dispenser)
  cyl(dispenser, amber, .852, .932, .176, .035, .118)
  cyl(dispenser, graphite, .852, .999, .176, .018, .02)
  cyl(dispenser, graphite, .852, 1.017, .176, .006, .018)
  box(dispenser, graphite, .834, 1.027, .176, .057, .007, .017)

  const glow = new THREE.MeshBasicMaterial({ color: 0xffe0ae })
  glow.userData.strip = true
  box(wallMounted, glow, .5, 1.55, .085, .81, 1.059, .014).userData.noCast = true
  box(wallMounted, graphite, .5, 1.55, .103, .80, 1.05, .022)
  const mirror = place(wallMounted, finish(0xbab7b0, .19, .2),
    new THREE.PlaneGeometry(.79, 1.04), .5, 1.55, .115)
  mirror.name = 'vanity-mirror'
  mirror.userData.bathMirror = mirror.userData.noCast = true

  // Wall-hung pan, soft-close seat and lid with a shallow shadow joint.
  place(group, china, shell([
    [.081, .25, .321, .116, -.102, .03], [.094, .275, .368, .13, -.081, .032],
    [.121, .303, .423, .142, -.054, .039], [.165, .327, .481, .154, -.026, .045],
    [.224, .35, .522, .162, -.006, .046], [.344, .367, .533, .172, 0, .047],
    [.384, .367, .533, .172, 0, .047], [.392, .361, .526, .169, 0, .044],
    [.394, .335, .51, .16, 0, .039]
  ]), 1.24, 0, .323)
  place(group, china, shell([
    [.397, .339, .469, .159, 0, .053], [.402, .354, .479, .166, 0, .054],
    [.418, .354, .479, .166, 0, .054], [.422, .342, .468, .16, 0, .053]
  ]), 1.24, 0, .351)
  place(group, china, shell([
    [.424, .355, .481, .166, 0, .049], [.427, .366, .49, .171, 0, .051],
    [.437, .366, .49, .171, 0, .051], [.442, .359, .483, .168, 0, .052],
    [.444, .338, .46, .162, 0, .05]
  ]), 1.24, 0, .348)
  box(wallMounted, nickel, 1.24, .953, .063, .22, .143, .012, .005)
  for (const [x, r] of [[1.201, .036], [1.282, .026]]) {
    cyl(wallMounted, graphite, x, .953, .07, r, .004, 'z')
    cyl(wallMounted, nickel, x, .953, .073, r - .002, .004, 'z')
  }

  const pane = new THREE.MeshStandardMaterial({
    color: 0xb4cdc7, roughness: .095, transparent: true, opacity: .13, depthWrite: false
  })
  box(group, pane, 1.61, 1.01, .455, .012, 2.01, .79).userData.noCast = true
  const edge = finish(0x698079, .22, .26)
  box(group, edge, 1.61, 1.01, .85, .012, 2.01, .004)
  box(group, edge, 1.61, 2.015, .455, .012, .004, .79)
  box(group, nickel, 1.61, .01, .455, .02, .02, .79)
  for (const y of [.24, 1.79]) {
    box(group, nickel, 1.61, y, .089, .031, .064, .066)
    cyl(group, graphite, 1.61, y, .101, .005, .033, 'x')
  }
  box(group, nickel, 2.022, .003, .162, .632, .006, .057)
  box(group, graphite, 2.022, .006, .162, .601, .003, .014)

  // Rotate the entire fitting to avoid placing the shower rail across a window.
  const shower = new THREE.Group()
  wallMounted.add(shower)
  const side = room.openings?.some(o => o.side === 'top' && o.kind === 'window')
  shower.position.set(side ? 2.444 : 2.01, 0, side ? .49 : .056)
  shower.rotation.y = side ? -Math.PI / 2 : 0
  for (const x of [-.075, .075]) {
    cyl(shower, nickel, x, .971, .006, .03, .012, 'z')
    cyl(shower, nickel, x, .971, .039, .015, .068, 'z')
  }
  cyl(shower, nickel, 0, .971, .073, .024, .291, 'x')
  for (const x of [-.096, .096]) cyl(shower, graphite, x, .971, .073, .025, .003, 'x')
  cyl(shower, nickel, 0, 1.865, .036, .015, .072, 'z')
  cyl(shower, nickel, 0, 1.865, .006, .028, .012, 'z')
  cyl(shower, nickel, 0, 1.495, .073, .012, 1.044)
  tube(shower, nickel, .012, [[0,2.01,.073],[0,2.066,.091],[0,2.08,.16],[0,2.08,.412]])
  cyl(shower, nickel, 0, 2.058, .412, .015, .052)
  cyl(shower, nickel, 0, 2.026, .412, .143, .013)
  cyl(shower, graphite, 0, 2.018, .412, .135, .005)
  cyl(shower, nickel, -.067, 1.415, .073, .017, .153, 'x')
  cyl(shower, nickel, -.135, 1.458, .073, .014, .213)
  cyl(shower, nickel, -.135, 1.582, .083, .051, .023, 'z')
  cyl(shower, graphite, -.135, 1.582, .096, .045, .005, 'z')
  tube(shower, nickel, .007, [[-.135,1.357,.073],[-.171,.765,.103],
    [-.138,.602,.129],[-.056,.629,.133],[-.04,.964,.073]])
  return wallMounted
}
