"""A four-metre kitchen study. Dimensions are local to this illustrative set."""
from math import cos, sin, pi
from random import Random

import bpy


def turned(name, centre, profile, material, segments=48):
    """Turn a radial section, preserving rims, hollow interiors and foot rings."""
    vertices, faces = [], []
    for row, (radius, z) in enumerate(profile):
        for i in range(segments):
            theta = 2 * pi * i / segments
            vertices.append((radius * cos(theta), radius * sin(theta), z))
            if row:
                a = (row - 1) * segments + i
                b = (row - 1) * segments + (i + 1) % segments
                faces.append((a, b, b + segments, a + segments))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(material)
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = centre
    return obj


def wire(name, points, radius, material, curved=True):
    path = bpy.data.curves.new(name, 'CURVE')
    path.dimensions = '3D'
    path.bevel_depth = radius
    path.bevel_resolution = 3
    path.resolution_u = 8
    path.use_fill_caps = True
    if curved:
        spline = path.splines.new('BEZIER')
        spline.bezier_points.add(len(points) - 1)
        for p, xyz in zip(spline.bezier_points, points):
            p.co = xyz
            p.handle_left_type = p.handle_right_type = 'AUTO'
    else:
        spline = path.splines.new('POLY')
        spline.points.add(len(points) - 1)
        for p, xyz in zip(spline.points, points):
            p.co = (*xyz, 1)
    path.materials.append(material)
    obj = bpy.data.objects.new(name, path)
    bpy.context.collection.objects.link(obj)
    return obj


def build(s):
    box, cyl = s.box, s.cyl
    rng = Random(87)
    enamel = s.mat('Linen lacquer', s.wall_color, .42)
    wood = s.wood('Horizontal veneer', s.wood_color, 'x')
    walnut = s.wood('Fumed walnut', '#604532', 'z')
    endgrain = s.wood('Oiled beech', '#bb8957', 'z')
    oak = s.wood('Edge grain', '#946444', 'x')
    coal = s.mat('Powder coat', '#262522', .36, .27)
    cast = s.mat('Cast iron', '#252526', .53, .42)
    bronze = s.mat('Bronze', '#856443', .29, .74)
    glass = s.mat('Smoked glass', '#16191b', .135, .30)
    steel = s.mat('Satin steel', '#bdbbb6', .26, .84)
    chrome = s.mat('Polished edge', '#dad8d3', .20, .87)
    graphite = s.stone('Graphite slab', '#363532')
    ivory = s.mat('Ivory ceramic', '#e2d9c8', .28)
    biscuit = s.mat('Sand glaze', '#b19b7c', .39)
    ash = s.mat('Wood ash glaze', '#69665c', .27)
    porcelain = s.mat('Off white enamel', '#c5c2ad', .235)
    warm = s.glow('Recessed diffusers', '#ffe4be', 3.2 if s.night else .55)
    joint = s.mat('Dark reveal', '#25231f', .81)

    # Narrow charcoal fingers with a slightly convex glaze and uneven seating.
    grout = s.mat('Slate grout', '#78736a', .82)
    box('Backing', (0, .027, 1.425), (4, .060, 2.85), grout, 0)
    tiles = []
    for i, tone in enumerate(('#343432', '#302f2e', '#383836', '#3b3a38', '#323433')):
        tile = s.mat('Smoke glaze ' + str(i), tone, .245 + i * .017)
        tile.use_nodes = True
        nodes, links = tile.node_tree.nodes, tile.node_tree.links
        bs = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
        coord = nodes.new('ShaderNodeNewGeometry')
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 22
        noise.inputs['Detail'].default_value = 2
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = .43
        bump.inputs['Distance'].default_value = .00135
        links.new(coord.outputs['Position'], noise.inputs['Vector'])
        links.new(noise.outputs['Fac'], bump.inputs['Height'])
        links.new(bump.outputs['Normal'], bs.inputs['Normal'])
        tiles.append(tile)
    # Share the bevel geometry between all 400 tiles, keeping independent transforms.
    prototypes = {}
    for i in range(80):
        for j in range(5):
            position = (-1.975 + i * .05, -.009 + rng.uniform(-.0008, .0008), .971 + j * .157)
            glaze = rng.choice(tiles)
            if glaze.name in prototypes:
                item = prototypes[glaze.name].copy()
                item.location = position
                bpy.context.collection.objects.link(item)
            else:
                item = box('Finger tile', position, (.0478, .014, .155), glaze, .0021)
                prototypes[glaze.name] = item
            item.rotation_euler.z = rng.uniform(-.016, .016)

    # Deep warm floor units and their recessed pulls.
    box('Recessed plinth', (0, -.27, .053), (3.99, .53, .106), joint)
    box('Cabinet gaps', (0, -.296, .486), (3.992, .589, .772), joint)
    box('Slab', (0, -.339, .888), (3.999, .65, .036), graphite, .003)
    box('Upstand', (0, -.034, .929), (3.999, .034, .047), graphite)
    for left, right, steps in [
        (-1.997, -1.237, [.101, .51, .686, .866]),
        (-1.237, -.654, [.101, .866]),
        (-.654, .254, [.101, .393, .692, .866]),
        (.254, .856, [.101, .866]),
        (.856, 1.997, [.101, .49, .686, .866]),
    ]:
        x = (left + right) / 2
        for low, high in zip(steps, steps[1:]):
            box('Veneer', (x, -.604, (low + high) / 2),
                (right - left - .004, .024, high - low - .004), wood, .0017)
            span = (right - left) * .59
            for sign in (-1, 1):
                box('Pull mount', (x + sign * (span / 2 - .012), -.631, high - .049),
                    (.009, .032, .01), coal)
            box('Pull', (x, -.65, high - .049), (span, .012, .012), coal, .0028)

    # Upper bank with a walnut niche, thin shelf edges and a concealed light channel.
    for left, right in [(-1.999, .892), (1.51, 1.999)]:
        box('Upper carcass', ((left + right) / 2, -.172, 2.2), (right - left, .34, 1.24), joint)
        box('Lower return', ((left + right) / 2, -.172, 1.584), (right - left, .342, .015), enamel)
        box('Undercabinet light', ((left + right) / 2, -.258, 1.575), (right - left, .016, .004), warm)
    for l, r, bottom in [(-1.999, -1.326, 1.565), (-1.326, -.654, 1.565),
                         (-.654, -.2, 1.795), (-.2, .254, 1.795),
                         (.254, .892, 1.565), (1.51, 1.999, 1.565)]:
        box('Lacquered door', ((l + r) / 2, -.354, (bottom + 2.819) / 2),
            (r - l - .0035, .023, 2.819 - bottom), enamel, .0016)
    box('Niche back', (1.201, -.023, 2.198), (.618, .019, 1.24), walnut)
    for x in (.901, 1.501):
        box('Niche gable', (x, -.19, 2.196), (.018, .347, 1.244), walnut)
    for h in (1.585, 1.981, 2.383, 2.81):
        box('Shelf', (1.201, -.19, h), (.584, .347, .021), walnut)
    box('Filler', (0, -.177, 2.833), (4, .35, .033), enamel)

    # Flush dark extractor with a folded lower edge and a glass fascia.
    box('Extractor recess', (-.2, -.36, 1.678), (.903, .10, .225), coal)
    box('Glass fascia', (-.2, -.411, 1.695), (.891, .012, .168), glass, .003)
    box('Lower canopy', (-.2, -.283, 1.583), (.904, .519, .052), cast, .004)
    box('Steel hem', (-.2, -.547, 1.601), (.895, .008, .004), steel, .001)
    for i in range(5):
        x = .069 + i * .027
        cyl('Switch', (x, -.421, 1.663), .0065, .007, steel).rotation_euler.x = pi / 2
    for x in (-.545, .145):
        cyl('Recess', (x, -.41, 1.555), .036, .005, steel)
        cyl('Lens', (x, -.41, 1.551), .032, .004, warm)

    # Glass hob with concentric metal rings, grates and two turned steel controls.
    base = .906
    box('Inset surround', (-.2, -.339, .91), (.802, .459, .009), steel, .003)
    box('Hob glass', (-.2, -.339, .918), (.806, .463, .012), glass, .005)
    for x in (-.422, .022):
        for r, h, z, mat in [(.114, .005, .927, steel), (.098, .007, .933, cast),
                              (.065, .018, .944, steel), (.069, .006, .956, coal)]:
            cyl('Burner', (x, -.299, z), r, h, mat)
        turned('Grate ring', (x, -.299, .924),
               [(.126, 0), (.137, 0), (.137, .011), (.126, .011), (.126, 0)], cast)
        for i in range(4):
            a = (i + .5) * pi / 2
            box('Grate', (x + .128 * cos(a), -.299 + .128 * sin(a), .949),
                (.012, .013, .045), cast)
            box('Grate lip', (x + .10 * cos(a), -.299 + .10 * sin(a), .971),
                (.086, .013, .012), cast).rotation_euler.z = a
        dial = -.2 + (.057 if x > -.2 else -.057)
        cyl('Dial', (dial, -.499, .944), .027, .036, steel, .004)
        box('Indicator', (dial, -.484, .962), (.0025, .016, .0015), coal, .0007)

    # Shallow lidded enamel pan.
    x, y = -.422, -.299
    turned('Casserole', (x, y, .977),
           [(0, 0), (.089, 0), (.099, .002), (.107, .008), (.111, .018),
            (.115, .085), (.116, .092), (.111, .096), (0, .096)], porcelain)
    cyl('Lip', (x, y, 1.073), .117, .005, cast)
    turned('Lid', (x, y, 1.075),
           [(0, 0), (.115, 0), (.116, .006), (.109, .01), (.08, .016), (.023, .022), (0, .022)], porcelain)
    cyl('Lid knob', (x, y, 1.105), .014, .018, bronze)
    cyl('Grip', (x, y, 1.116), .024, .009, bronze, .003)
    for sign in (-1, 1):
        wire('Loop', [(x + sign * .106, y - .035, 1.04), (x + sign * .142, y - .037, 1.046),
                      (x + sign * .142, y + .037, 1.046), (x + sign * .106, y + .035, 1.04)],
             .007, porcelain)

    # Hanging ladles, curved hooks and a separate rail.
    for x in (.347, 1.292):
        cyl('Wall boss', (x, -.029, 1.435), .021, .021, coal).rotation_euler.x = pi / 2
        cyl('Stand-off', (x, -.072, 1.435), .007, .077, steel).rotation_euler.x = pi / 2
    cyl('Rail', (.821, -.111, 1.435), .008, 1.044, steel).rotation_euler.y = pi / 2
    for i, x in enumerate([.424, .526, .65]):
        z = [1.124, 1.142, 1.104][i]
        wire('S hook', [(x, -.096, 1.423), (x, -.109, 1.448), (x, -.126, 1.436),
                        (x, -.129, 1.393), (x, -.146, 1.391), (x, -.152, 1.407)], .0027, chrome)
        cyl('Stem', (x, -.137, (1.384 + z) / 2), .0055, 1.384 - z, steel)
        cyl('Grip', (x, -.137, 1.325), .009, .111, endgrain if i == 1 else steel, .004)
        ladle = turned('Spoon', (x, -.14, z),
                        [(0, 0), (.018, .003), (.03, .009), (.04, .021), (.043, .033),
                         (.041, .033), (.038, .022), (.027, .011), (.013, .0035), (0, .002)], steel)
        ladle.rotation_euler = (pi / 2, .04, -.5 + .47 * i)
        ladle.scale = (.84, 1.16, .6) if i == 1 else (1, 1, 1)

    # Stagger the boards so that each rim catches the side light.
    back = box('Board', (1.17, -.116, 1.13), (.256, .03, .447), walnut, .014)
    back.rotation_euler = (-.21, 0, .04)
    disc = cyl('Round board', (.98, -.181, 1.071), .167, .027, endgrain, .006, 80)
    disc.rotation_euler.x = pi / 2 - .16
    box('Board handle', (.98, -.153, 1.253), (.047, .026, .14), endgrain, .012).rotation_euler.x = -.16
    cyl('Eyelet', (.98, -.162, 1.3), .007, .002, walnut).rotation_euler.x = pi / 2 - .16

    def bowl(x, y, z, radius, glaze):
        return turned('Wheel thrown', (x, y, z),
                      [(radius * a, radius * b) for a, b in
                       [(0, 0), (.36, 0), (.39, .07), (.62, .18), (.86, .35), (1, .63),
                        (.96, .65), (.82, .40), (.54, .215), (.30, .13), (0, .11)]], glaze)

    def canister(x, y, z, radius, height, glaze):
        cyl('Crock', (x, y, z + height / 2), radius, height, glaze, .009)
        cyl('Lip', (x, y, z + height), radius * .9, .004, joint)
        cyl('Lid', (x, y, z + height + .009), radius, .014, oak, .003)

    # Storage and worktop still life.
    for i in range(4):
        bowl(1.074, -.21, 1.596 + i * .019, .123, ivory)
    canister(1.316, -.2, 1.596, .076, .186, ash)
    canister(1.021, -.187, 1.992, .082, .227, ivory)
    canister(1.18, -.19, 1.992, .064, .165, biscuit)
    for i in range(3):
        bowl(1.36, -.194, 1.992 + .016 * i, .085, ash)
    for i in range(4):
        bowl(1.21, -.19, 2.394 + .018 * i, .147, porcelain)
    box('Small tray', (-1.177, -.246, .919), (.607, .312, .026), walnut, .01)
    canister(-1.353, -.212, .932, .091, .203, ivory)
    canister(-1.166, -.202, .932, .075, .14, biscuit)
    for i, X in enumerate([-.995, -.914]):
        mill = turned('Pepper mill', (X, -.239, .932),
                      [(0, 0), (.037, 0), (.038, .01), (.034, .025), (.02, .108),
                       (.024, .142), (.033, .157), (.033, .164), (.029, .167), (.036, .178),
                       (.037, .196), (.031, .208), (.014, .218), (.004, .218), (0, .22)],
                      oak if i else coal)
        mill.scale.z = .83 if i else 1.08
    bowl(.54, -.308, base, .112, ash)
    bowl(1.357, -.317, base, .133, ivory)
