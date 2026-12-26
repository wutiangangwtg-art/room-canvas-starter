import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// Fixtures are local to a room. No route, opening or size is inferred from a drawing.
const clamp = THREE.MathUtils.clamp
const lerp = THREE.MathUtils.lerp
const stroke = (t, start, end) => clamp((t - start) / (end - start), 0, 1)
const actions = new WeakMap()
const assemblies = new WeakMap()
function bind(node, update) {
  actions.set(node, update)
  return node
}
function tag(group, id) {
  group.traverse(item => { if (item.isMesh && !item.userData.cabinetAction) item.userData.cabinetAction = id })
}
function group(parent, x = 0, y = 0, z = 0) {
  const child = new THREE.Group()
  child.position.set(x, y, z)
  parent.add(child)
  return child
}

// A one-metre repeat on cabinetry keeps the same wood grain scale on a
// full door, drawer and edge. On horizontal boards, grain runs lengthwise.
export function board(w, h, d, bevel = 0) {
  const geo = bevel ? new RoundedBoxGeometry(w, h, d, 1, bevel) : new THREE.BoxGeometry(w, h, d)
  const { position: p, normal, uv } = geo.attributes
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + w / 2, y = p.getY(i) + h / 2, z = p.getZ(i) + d / 2
    const ax = Math.abs(normal.getX(i)), ay = Math.abs(normal.getY(i)), az = Math.abs(normal.getZ(i))
    if (ay >= Math.max(ax, az)) uv.setXY(i, w >= d ? z : x, w >= d ? x : z)
    else if (ax >= az) uv.setXY(i, z, y)
    else uv.setXY(i, x, y)
  }
  return geo
}

function workshop() {
  const cube = new THREE.BoxGeometry()
  const boards = new Map()
  const material = (color, roughness = .65, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness })
  const bronze = material(0xa4865e, .36, .66)
  const dark = material(0x393733, .52, .18)
  const linen = material(0xe1dacb, .9)
  const clay = material(0x8c7868, .8)
  function box(root, mat, x, y, z, w, h, d, bevel = 0) {
    let geo = cube
    if (mat.userData.part) {
      const key = [w, h, d, bevel].join('/')
      if (!boards.has(key)) boards.set(key, board(w, h, d, bevel))
      geo = boards.get(key)
    } else if (bevel) geo = new RoundedBoxGeometry(w, h, d, 1, bevel)
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.set(x, y, z)
    if (geo === cube) mesh.scale.set(w, h, d)
    root.add(mesh)
    return mesh
  }
  // Fasteners, connectors and louvres are not individually pickable.
  function repeat(root, mat, width, height, depth, points) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(width, height, depth), mat, points.length)
    const position = new THREE.Matrix4()
    points.forEach(([x, y, z], i) => mesh.setMatrixAt(i, position.makeTranslation(x, y, z)))
    mesh.instanceMatrix.needsUpdate = true
    root.add(mesh)
  }
  return { bronze, dark, linen, clay, box, material, repeat }
}

const free = (room, side) => !room.openings?.some(gap => gap.side === side)
const tall = room => free(room, 'right') && room.height >= 2.3
const fitted = room => room.kind === 'balcony' && room.width >= 1.70 && room.depth >= 2.70 &&
  room.height >= 2.14 && free(room, 'top')

export function cabinetParts(room) {
  switch (room.kind) {
    case 'work': return { desk: '桌面', drawer: '抽屉柜', ...(free(room, 'top') ? { upper: '吊柜', back: '背板' } : {}), fabric: '椅面' }
    case 'kitchen': return { base: '下柜', ...(tall(room) ? { upper: '吊柜' } : {}), counter: '台面' }
    case 'bath': return { drawer: '浴室柜' }
    case 'balcony': return fitted(room) ? { base: '收纳柜', back: '背板' } : {}
    case 'entry': return { base: '鞋柜' }
    case 'lounge': return { fabric: '沙发' }
    case 'dining': return { desk: '餐桌', fabric: '餐椅' }
    case 'sleep': return { fabric: '床尾毯' }
    default: return {}
  }
}

export function cabinetControls(room) {
  const tools = []
  const add = (id, label, group = '柜门') => tools.push({ id, label, group })
  if (room.kind === 'work' || room.kind === 'bath') add('drawer', '上抽屉')
  if (room.kind === 'work' && free(room, 'top')) add('slide', '吊柜移门')
  if (room.kind === 'kitchen') {
    add('door', '水槽柜门')
    add('drawer', '灶下抽屉')
    if (tall(room)) add('slide', '吊柜移门')
  }
  if (room.kind === 'entry') add('slide', '鞋柜移门')
  if (fitted(room)) {
    add('door', '左平开门')
    add('fold', '右折叠门')
  }
  if (tools.length && !(tools.length === 1 && tools[0].id === 'drawer')) add('hide', '隐藏柜门')
  if (fitted(room)) {
    add('empty', '空柜', '柜内布置')
    add('rack', '设备架', '柜内布置')
    add('pet', '宠物柜', '柜内布置')
    add('filter', '取下滤网', '设备检修')
    add('shelf', '抽出层板', '设备检修')
    add('move', '试推小车', '搬入预演')
  }
  return tools
}

// The renderer animates scalar settings. Reversing a control retraces the same path.
export function applyCabinet(root, room, settings = {}) {
  let list = assemblies.get(root)
  if (!list) {
    list = []
    root.traverse(node => { if (actions.has(node)) list.push(actions.get(node)) })
    assemblies.set(root, list)
  }
  if (!list.length) return
  const pose = {}
  for (const id of ['door', 'fold', 'slide', 'drawer', 'hide', 'pet', 'empty', 'rack', 'move', 'filter', 'shelf']) {
    pose[id] = Number.isFinite(settings[id]) ? clamp(settings[id], 0, 1) : 0
  }
  pose.hide = pose.hide >= .5
  for (const update of list) update(pose, settings)
}

// Run in local +Z, parallel to the cabinet side panels. The drawer front, pull,
// base and sides stay together. A single open drawer keeps neighbouring bays clear.
export function drawers(parent, wood, x, front, width, depth, centers, height) {
  const { box, bronze, dark, linen } = workshop()
  const ymin = centers[0] - height / 2 - .005
  const ymax = centers.at(-1) + height / 2 + .005
  const y = (ymin + ymax) / 2
  const z = front - depth / 2 - .015
  const body = group(parent)
  box(body, wood, x, y, z - depth / 2 + .008, width, ymax - ymin, .016)
  for (const s of [-1, 1]) box(body, wood, x + s * (width / 2 - .009), y, z, .018, ymax - ymin, depth)
  for (const cy of centers) {
    const tray = group(body, x, cy, front)
    const span = width - .05
    box(tray, wood, 0, 0, 0, width - .003, height, .024, .003)
    box(tray, bronze, 0, height * .32, .021, width * .24, .009, .02, .003)
    box(tray, dark, 0, -.36 * height, -depth * .455, span, .012, depth * .85)
    for (const sign of [-1, 1]) box(tray, wood, sign * (span - .012) / 2, -.065 * height, -depth * .455, .012, height * .65, depth * .85)
    box(tray, wood, 0, -.065 * height, -depth * .88, span, height * .65, .012)
    if (cy === centers.at(-1)) {
      box(tray, linen, .04 * span, -.36 * height + .026, -depth * .28, .69 * span, .04, depth * .32, .004)
      bind(tray, state => { tray.position.z = front + state.drawer * depth * .73 })
      tag(tray, 'drawer')
    }
  }
}

// Two leaves on independent tracks; the reveal changes without scaling the panels.
export function slider(parent, wood, x, y, z, width, height, movingSide = 1) {
  const { box, bronze } = workshop()
  const span = width / 2 + .004
  const pocket = group(parent, x, y, z)
  for (const side of [-1, 1]) {
    const leaf = group(pocket, side * (width - span) / 2, 0, side * movingSide * .012)
    box(leaf, wood, 0, 0, 0, span, height, .018, .002)
    // Flush pulls keep the outer leaf clear of the second panel.
    box(leaf, bronze, side * (span / 2 - .041), -.14 * height, .0095, .012, .19 * height, .001)
    if (side === movingSide) bind(leaf, state => { leaf.position.x = side * (.5 - state.slide) * (width - span) })
  }
  tag(pocket, 'slide')
  bind(pocket, state => { pocket.visible = !state.hide })
}

export function sinkCupboard(parent, wood) {
  const { box, bronze, dark, linen, clay } = workshop()
  const housing = group(parent, .08, .09, .1)
  box(housing, dark, 1.06, -.045, .235, 2.06, .09, .44)
  box(housing, wood, 1.06, .366, .009, 2.12, .748, .018)
  for (const x of [.009, 1.044, 1.57]) box(housing, wood, x, .375, .244, .018, .75, .488)
  for (const y of [.012, .388]) box(housing, wood, .522, y, .24, 1.017, .018, .47)
  box(housing, wood, 1.302, .37, .504, .514, .74, .042, .004)
  for (const [x, y, w, mat] of [[.23, .174, .34, clay], [.666, .174, .41, linen], [.25, .49, .368, linen]]) {
    box(housing, mat, x, y, .265, w, y > .4 ? .18 : .295, .29, .01)
    box(housing, dark, x, y + .025, .411, .095, .022, .002)
  }
  // Tuck the trap behind the removable baskets.
  box(housing, dark, .62, .6, .25, .06, .298, .06, .01)
  box(housing, dark, .62, .48, .15, .06, .06, .203, .01)
  for (const side of [-1, 1]) {
    const door = group(housing, side < 0 ? .003 : 1.037, .37, .514)
    box(door, wood, -side * .257, 0, 0, .514, .74, .022, .003)
    box(door, bronze, -side * .475, .261, .022, .008, .133, .019, .002)
    tag(door, 'door')
    bind(door, state => {
      door.visible = !state.hide
      door.rotation.y = side * state.door * 1.48
    })
  }
}

export function isStorageRoom(room) { return fitted(room) }

// One configurable storage run along an unobstructed rear wall. The trolley
// rolls straight out until clear of the folded door, then sideways on casters.
function bay(room) {
  const width = Math.min(room.width - .60, 1.47)
  const height = Math.min(2.19, room.height - .17)
  const divider = width * .43
  const span = width - divider
  const angle = 1.49
  const start = divider + .024
  const stop = width - span * Math.cos(angle) - .045
  return { width, height, divider, angle, start, stop, left: room.width - width - .155,
    shelf: .84, depth: .528, rear: .091 }
}

function measure(g, settings) {
  const { width = .38, depth = .36, height = .67 } = settings
  const valid = [width, depth, height].every(n => Number.isFinite(n) && n > 0 && n < 100)
  if (!valid) return { fits: false, label: '请输入有效尺寸' }
  const space = {
    side: (g.stop - g.start - width) / 2,
    back: g.depth - .043 - depth,
    top: g.shelf - .012 - height
  }
  // Round down, so a sub-millimetre clash never reads as a positive clearance.
  const mm = n => Math.floor(n * 1000 + 1e-8)
  const fits = Math.min(space.side, space.back, space.top) >= 0
  const short = [['宽', 2 * space.side], ['深', space.back], ['高', space.top]]
    .filter(([, gap]) => gap < 0).map(([axis, gap]) => axis + '超出 ' + -mm(gap))
  const label = fits
    ? '余量示意 · 侧各 ' + mm(space.side) + '，后 ' + mm(space.back) + '，顶 ' + mm(space.top) + ' mm'
    : '无法就位 · ' + short.join('，') + ' mm'
  return { fits, label, ...space, width, depth, height }
}

export function cabinetFit(room, settings = {}) {
  return fitted(room) ? measure(bay(room), settings) : null
}

function trolley(parent, g, kit) {
  const { box, dark, bronze, material } = kit
  const shell = material(0x405450, .45, .26)
  // Model is normalised for dimensions including all four wheels and drawer pulls.
  const cart = group(parent)
  cart.name = 'rolling-cart'
  box(cart, dark, 0, .529, 0, .968, .844, .932, .025)
  box(cart, shell, 0, .977, 0, 1, .046, 1, .012)
  for (let i = 0; i < 4; i++) {
    const y = .224 + i * .208
    box(cart, shell, 0, y, .47, .927, .194, .034, .01)
    box(cart, bronze, 0, y + .047, .492, .44, .013, .016, .003)
  }
  const tire = new THREE.CylinderGeometry(.5, .5, 1, 20).rotateZ(Math.PI / 2)
  const feet = []
  for (const x of [-.396, .396]) for (const z of [-.396, .396]) {
    const wheel = new THREE.Mesh(tire, dark)
    wheel.position.set(x, 0, z)
    cart.add(wheel)
    const arm = box(cart, bronze, x, .08, z, .031, .089, .038)
    feet.push({ wheel, arm })
  }
  tag(cart, 'move')
  return (s, settings) => {
    const size = measure(g, settings)
    cart.visible = size.fits && s.pet < .5 && s.empty < .5
    if (!cart.visible) return
    cart.scale.set(size.width, size.height, size.depth)
    const diameter = Math.min(.11 * size.height, .18 * size.depth, .18 * size.width)
    for (const { wheel, arm } of feet) {
      // Counteract non-uniform scaling of the outer shell, retaining round wheels.
      wheel.scale.set(.38 * diameter / size.width, diameter / size.height, diameter / size.depth)
      wheel.position.y = wheel.scale.y / 2
      arm.scale.y = .11 - wheel.position.y
      arm.position.y = .11 - arm.scale.y / 2
    }
    const center = (g.start + g.stop) / 2
    const z = g.depth - .025 - size.depth / 2
    cart.position.set(lerp(center, g.width * .49, stroke(s.move, .76, 1)), 0,
      lerp(z, 1.37, stroke(s.move, .31, .76)))
  }
}

function rack(parent, g, kit, wood) {
  const { box, dark, bronze, material, repeat } = kit
  const steel = material(0xb6b6ae, .35, .4)
  const port = material(0x1c1d1e, .52)
  const left = group(parent, g.divider / 2, 0, 0)
  const w = g.divider - .085
  const indicator = new THREE.MeshBasicMaterial({ color: 0x91d7bf })
  const wire = material(0x606d7e)
  for (const y of [.39, 1.32]) box(left, wood, 0, y, .26, w + .046, .019, .45)
  for (const x of [-1, 1]) box(left, dark, x * (w / 2 - .009), .836, .388, .018, .876, .036)
  const ports = []
  for (let i = 0; i < 5; i++) {
    const y = 1.23 - i * .106
    box(left, dark, 0, y, .21, w, .087, .335)
    box(left, i % 2 ? dark : steel, 0, y, .39, w - .045, .087, .024, .003)
    box(left, indicator, w * .35, y, .403, .012, .005, .002)
    for (let j = 0; j < 8; j++) ports.push([(j - 4.5) * w * .073, y, .403])
  }
  repeat(left, port, w * .051, .017, .003, ports)
  for (const i of [-1, 1]) {
    const x = i * .13 * w
    const jump = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 1.23, .405), new THREE.Vector3(x + .022, 1.203, .481),
      new THREE.Vector3(x - .018, 1.137, .469), new THREE.Vector3(x - .031, 1.124, .405)
    ])
    left.add(new THREE.Mesh(new THREE.TubeGeometry(jump, 20, .004, 7, false), wire))
  }
  const shelf = group(left, 0, 1.49, .267)
  shelf.name = 'service-tray'
  box(shelf, wood, 0, 0, 0, w + .018, .021, .441)
  box(shelf, bronze, 0, -.003, .223, .08, .009, .01)
  tag(shelf, 'shelf')
  const filter = group(left, 0, .218, .434)
  filter.name = 'inlet-filter'
  box(filter, dark, 0, 0, 0, w, .234, .028, .004)
  repeat(filter, steel, w - .022, .005, .011, Array.from({ length: 13 }, (_, i) => [0, (i - 6) * .016, .018]))
  tag(filter, 'filter')
  return state => {
    left.visible = state.rack >= .5 && state.empty < .5 && state.pet < .5
    const lift = stroke(state.shelf, .45, 1)
    shelf.position.z = .267 + lift * .69
    shelf.rotation.x = stroke(lift, .78, 1) * .27
    filter.position.z = .434 + stroke(state.filter, .45, 1) * .428
  }
}

function petFurniture(parent, g, kit, wood) {
  const { box, linen, clay, material } = kit
  const span = g.width - g.divider - .04
  const den = group(parent, (g.width + g.divider) / 2, 0, 0)
  den.name = 'pet-nook'
  const color = material(0xac8257)
  const shape = new THREE.Shape()
  shape.moveTo(-span / 2, 0)
  shape.lineTo(span / 2, 0)
  shape.lineTo(span / 2, .45)
  shape.lineTo(-span / 2, .45)
  shape.closePath()
  const hole = new THREE.Path()
  hole.absarc(0, .221, .162, 0, Math.PI * 2, true)
  shape.holes.push(hole)
  const panel = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, {
    depth: .015, curveSegments: 40, bevelThickness: .002, bevelSize: .002, bevelSegments: 2
  }), color)
  panel.position.set(0, .008, .472)
  den.add(panel)
  box(den, linen, 0, .05, .23, span - .034, .074, .387, .03)
  box(den, wood, 0, .472, .256, span, .026, .474)
  const post = new THREE.Mesh(new THREE.CylinderGeometry(.037, .037, .293, 24), clay)
  post.position.set(.13, .63, .17)
  den.add(post)
  for (let i = 0; i < 4; i++) {
    const x = (i % 2 ? -1 : 1) * span * .215
    const y = .789 + i * .304
    box(den, wood, x, y, .253, span * .568, .027, .418, .008)
    box(den, i % 2 ? clay : linen, x, y + .02, .253, span * .51, .013, .374, .005)
  }
  return den
}

export function addStorage(parent, room, wood, backing) {
  if (!fitted(room)) return
  const g = bay(room)
  const { width: w, height: h, depth: d, divider: split } = g
  const kit = workshop()
  const { box, bronze, dark, clay, linen } = kit
  const body = group(parent, g.left, 0, g.rear)
  body.name = 'storage'
  box(body, backing, w / 2, h / 2, .009, w, h, .018)
  box(body, wood, w / 2, h - .009, d / 2, w, .018, d)
  for (const x of [.009, split, w - .009]) box(body, wood, x, (h - .018) / 2, d / 2, .018, h - .018, d)
  box(body, wood, split / 2, .07, d / 2, split - .036, .018, d - .016)
  const shelves = group(body)
  const clothes = group(body)
  const left = split / 2, right = (w + split) / 2
  let ledge = .079
  for (const y of [.494, .972, 1.45, 1.84]) {
    box(shelves, wood, left, y, .268, split - .026, .018, .463)
    for (const dy of [.023, .069]) box(shelves, linen, left, ledge + dy, .265, split * .64, .046, .357, .019)
    ledge = y + .009
  }
  for (const [i, y] of [g.shelf, 1.245, 1.65].entries()) {
    box(clothes, wood, right, y, .27, w - split - .026, .024, .478)
    box(clothes, i % 2 ? linen : clay, right, y + .146, .26, (w - split) * .7, .268, .358, .012)
    box(clothes, bronze, right, y + .178, .44, .102, .018, .004)
  }
  const service = rack(body, g, kit, wood)
  const cart = trolley(body, g, kit)
  const pet = petFurniture(body, g, kit, wood)
  const pivot = group(body, .004, 0, d + .012)
  pivot.name = 'swing'
  box(pivot, wood, (split - .006) / 2, h / 2, 0, split - .008, h - .02, .018, .002)
  box(pivot, bronze, split - .047, .95, .022, .013, .225, .025, .003)
  tag(pivot, 'door')

  // Both panels fold towards the right jamb. The outward offset leaves a hinge gap.
  const span = (w - split - .008) / 2
  const outer = group(body, w - .004, 0, d)
  outer.name = 'bifold'
  const inner = group(outer, -span, 0, 0)
  for (const node of [outer, inner]) box(node, wood, -span / 2, h / 2, .012, span - .004, h - .02, .018, .002)
  box(inner, bronze, -span + .047, .95, .034, .013, .225, .025, .003)
  tag(outer, 'fold')
  const foot = box(body, dark, split / 2, .028, .477, split - .036, .055, .022)
  foot.userData.noCast = true

  const update = (s, settings) => {
    const empty = s.empty >= .5
    const pets = !empty && s.pet >= .5
    const devices = !empty && !pets && s.rack >= .5
    const serviceAngle = devices ? stroke(Math.max(s.filter, s.shelf), 0, .41) : 0
    const moveAngle = !empty && !pets && measure(g, settings).fits ? stroke(s.move, 0, .30) : 0
    pivot.visible = outer.visible = !s.hide
    pivot.rotation.y = -1.556 * Math.max(s.door, serviceAngle)
    outer.rotation.y = g.angle * Math.max(s.fold, moveAngle, pets ? 1 : 0)
    inner.rotation.y = -outer.rotation.y * 2
    shelves.visible = !devices && !empty
    clothes.visible = !pets && !empty
    pet.visible = pets
    cart(s, settings)
    service(s)
  }
  bind(body, update)
  update({ empty: 0, pet: 0, rack: 0, shelf: 0, filter: 0, door: 0, fold: 0, move: 0 }, {})
}
