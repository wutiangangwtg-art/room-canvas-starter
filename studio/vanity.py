"""A freestanding washroom study, in metres."""

from math import cos, sin, pi
import bpy


def _mesh(name, points, faces, material):
    geo = bpy.data.meshes.new(name)
    geo.from_pydata(points, [], faces)
    geo.materials.append(material)
    geo.update()
    obj = bpy.data.objects.new(name, geo)
    bpy.context.collection.objects.link(obj)
    return obj


def _line(name, points, radius, material):
    path = bpy.data.curves.new(name, "CURVE")
    path.dimensions = '3D'
    path.bevel_depth = radius
    path.bevel_resolution = 4
    path.use_fill_caps = True
    poly = path.splines.new('POLY')
    poly.points.add(len(points) - 1)
    for vertex, point in zip(poly.points, points):
        vertex.co = (*point, 1)
    path.materials.append(material)
    obj = bpy.data.objects.new(name, path)
    bpy.context.collection.objects.link(obj)
    return obj


def _basin(stone):
    # A continuous carved slab. Each loop is defined by its centre, width,
    # depth, corner radius and elevation, from the underside down to the drain.
    loops = [
        (.305, -.308, 1.842, .554, .009, .727),
        (.305, -.308, 1.850, .562, .012, .731),
        (.305, -.308, 1.850, .562, .012, .864),
        (.305, -.308, 1.846, .558, .011, .868),
        (.305, -.308, 1.840, .552, .010, .870),
        (.238, -.327, .744, .366, .061, .870),
        (.238, -.327, .738, .360, .058, .868),
        (.238, -.327, .734, .356, .056, .865),
        (.238, -.327, .706, .328, .056, .785),
        (.238, -.327, .696, .318, .053, .775),
        (.238, -.327, .678, .300, .048, .768),
        (.238, -.327, .650, .272, .044, .765),
        (.238, -.327, .073, .073, .036, .751),
        (.238, -.327, .067, .067, .033, .746),
    ]
    points, faces = [], []
    n = 52
    for cx, cy, width, depth, r, z in loops:
        for i, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for j in range(13):
                angle = pi * (i + j / 12) / 2
                points.append((cx + sx * (width / 2 - r) + r * cos(angle),
                               cy + sy * (depth / 2 - r) + r * sin(angle), z))
    for k in range(len(loops) - 1):
        for i in range(n):
            a, b = k * n + i, k * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    faces.extend((tuple(reversed(range(n))), tuple(range(len(points) - n, len(points)))))
    obj = _mesh('Honed monolith', points, faces, stone)
    for i, face in enumerate(obj.data.polygons):
        face.use_smooth = (i // n) in (2, 5, 6, 8, 9, 10)


def _hand_towel(cotton, border):
    # A folded hand towel turns over the bullnose and hangs clear of the fronts.
    path = [(-.289 - .287 * j / 14, .875, 0) for j in range(15)]
    for j in range(1, 13):
        a = pi * j / 24
        path.append((-.576 - .022 * sin(a), .853 + .022 * cos(a), a))
    for drop in [.018, .043, .075, .103, .137, .142, .150, .152, .178, .181]:
        path.append((-.598 - .024 * drop, .853 - drop, pi / 2))
    points, faces = [], []
    n = 48
    for j, (y, z, angle) in enumerate(path):
        t = j / (len(path) - 1)
        for i in range(n + 1):
            u = i / n
            wave = (.0015 + .003 * t) * (1 + sin(19 * u + 2 * t) + .4 * cos(29 * u - 3 * t))
            x = -.347 + .243 * (u - .5) + .008 * t
            points.append((x, y - sin(angle) * wave,
                           z + cos(angle) * wave + .003 * sin(angle) * sin(7 * u)))
            if i and j:
                a = len(points) - 1
                faces.append((a - n - 2, a - 1, a, a - n - 1))
    cloth = _mesh('Hand towel', points, faces, cotton)
    cloth.data.materials.append(border)
    for poly in cloth.data.polygons:
        poly.use_smooth = True
        if poly.index // n in (len(path) - 6, len(path) - 4):
            poly.material_index = 1
    cloth.modifiers.new('Folded edge', 'SOLIDIFY').thickness = .004


def build(s):
    box, cyl = s.box, s.cyl
    tile = s.stone('Limestone', s.wall_color)
    vein = s.stone('Honed travertine', '#ede1cd', 'travertine')
    grain = s.wood('Tall grain', s.wood_color, 'z')
    dark = s.wood('Smoked timber', '#3e3029', 'x')
    reveal = s.mat('Shadow line', '#282420', .62)
    trim = s.mat('Blackened bronze', '#34302d', .31, .75)
    bronze = s.mat('Brushed champagne', '#b69c79', .28, .9)
    mirror = s.mat('Silvered glass', '#f8faf9', .017, 1)
    cotton = s.mat('Unbleached cotton', '#f4eee1', .93)
    stripe = s.mat('Woven stripe', '#9c8d7b', .94)
    amber = s.mat('Amber glaze', '#593624', .13)
    porcelain = s.mat('Biscuit', '#e4dac8', .39)
    led = s.glow('Warm cove', '#ffdfb6', 3.4)
    warm = '#ffdbaf'

    if cotton.use_nodes:
        graph = cotton.node_tree
        bsdf = next((node for node in graph.nodes if node.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            weave = graph.nodes.new('ShaderNodeTexNoise')
            weave.inputs['Scale'].default_value = 150
            bump = graph.nodes.new('ShaderNodeBump')
            bump.inputs['Strength'].default_value = .38
            bump.inputs['Distance'].default_value = .0013
            graph.links.new(weave.outputs['Fac'], bump.inputs['Height'])
            graph.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

    # Full-height tile courses with a quiet, recessed joint.
    grout = s.mat('Mineral joint', '#afa697', .9)
    box('Substrate', (0, .018, 1.425), (3.2, .04, 2.85), grout, 0)
    cuts = [-1.6, -.64, .29, 1.22, 1.6]
    for a, b in zip(cuts, cuts[1:]):
        for lo, hi in [(0, 1.14), (1.14, 2.85)]:
            box('Wall panel', ((a+b)/2, -.014, (lo+hi)/2),
                (b-a-.002, .025, hi-lo-.002), tile, .0008)

    # Relief on the limestone border and a few small field tiles.
    vertices, faces = [], []
    def flute(start, end, lower, upper):
        count = round((end-start)/.012)
        for n in range(1+count*8):
            x = start + (end-start)*n/(count*8)
            y = -.0266 - .0021*(1 + cos(n*pi/4))
            k = len(vertices)
            vertices.extend([(x,y,lower), (x,y,upper)])
            if n:
                faces.append((k-2,k,k+1,k-1))
    for x in (-1.6, 1.231):
        for j in range(10):
            if j not in (2, 6):
                flute(x+.001,x+.368,.285*j+.001,.285*(j+1)-.001)
    for x in (-.63,.93):
        flute(x,x+.29,.87,1.139)
    relief = _mesh('Fluted border', vertices, faces, tile)
    for face in relief.data.polygons:
        face.use_smooth = True

    # Narrow framed mirror with a concealed wash light.
    box('Backing', (.305, -.062, 1.933), (1.841, .075, 1.584), reveal, .004)
    box('Frame', (.305, -.102, 1.933), (1.85, .018, 1.59), trim, .003)
    box('Mirror', (.305, -.113, 1.933), (1.833, .006, 1.573), mirror, .0015)
    box('Diffuser', (.305, -.077, 1.139), (1.786, .016, .006), led, .001)
    s.area('Wash', (.305, -.078, 1.132), (.305, -.025, .94),
           9 if not s.night else 6, 1.73, warm, .024)

    # Two flush drawer courses behind a dark, finger-width rebate.
    box('Carcass', (.305, -.278, .502), (1.814, .503, .438), reveal, .003)
    for x in (-.589, 1.199):
        box('End panel', (x, -.291, .501), (.024, .533, .438), dark, .002)
    for x in (-.151, .761):
        for z, height in ((.389, .212), (.6075, .201)):
            box('Drawer', (x, -.548, z), (.908, .038, height), dark, .002)
    box('Plinth light', (.305, -.134, .282), (1.714, .014, .004), led, .001)
    s.area('Floor wash', (.305, -.135, .278), (.305, -.08, 0),
           6 if not s.night else 4, 1.702, warm, .025)
    _basin(vein)
    cyl('Drain recess', (.238, -.327, .749), .033, .005, reveal, .001)
    cyl('Drain cover', (.238, -.327, .753), .029, .005, bronze, .001)
    _hand_towel(cotton, stripe)

    def facing(name, x, y, z, r, length, material):
        obj = cyl(name, (x, y, z), r, length, material, .001)
        obj.rotation_euler.x = pi / 2
        return obj

    # Wall-mounted spout and separate control.
    for x in (.238, .402):
        facing('Escutcheon', x, -.034, 1.024, .032, .014, bronze)
    arc = [(.238, -.038, 1.024), (.238, -.246, 1.024)]
    for j in range(1, 17):
        angle = pi * j / 32
        arc.append((.238, -.246 - .029*sin(angle), .995 + .029*cos(angle)))
    arc.append((.238, -.275, .974))
    _line('Spout', arc, .012, bronze)
    cyl('Aerator', (.238, -.275, .973), .0102, .004, trim)
    facing('Valve', .402, -.067, 1.024, .021, .055, bronze)
    facing('Collar', .402, -.07, 1.024, .0215, .0018, trim)
    _line('Lever', [(.409, -.086, 1.037), (.43, -.086, 1.099)], .0048, bronze)

    # An unlabelled pump bottle and a small lidded jar on a recessed stone tray.
    box('Tray', (.914, -.305, .882), (.315, .167, .024), tile, .01)
    cyl('Soap', (.85, -.303, .962), .039, .135, amber, .008)
    cyl('Neck', (.85, -.303, 1.034), .019, .025, amber, .004)
    cyl('Cap', (.85, -.303, 1.048), .021, .021, trim, .002)
    cyl('Stem', (.85, -.303, 1.065), .0075, .018, trim)
    box('Pump', (.833, -.308, 1.077), (.063, .017, .009), trim, .003)
    cyl('Jar', (.987, -.317, .921), .048, .055, porcelain, .005)
    cyl('Lid', (.987, -.317, .954), .049, .009, bronze, .003)

    # Recessed storage tower. Shelves terminate short of the hinged fronts.
    xc = -.947
    box('Niche back', (xc, -.045, 1.425), (.558, .037, 2.85), grain, .001)
    for x in (xc-.266, xc+.266):
        box('Gable', (x, -.254, 1.425), (.026, .455, 2.85), grain, .002)
    for z in (.731, 1.146, 1.561, 1.976):
        box('Shelf', (xc, -.27, z), (.506, .417, .029), grain, .002)
        if z > .8:
            box('Shelf strip', (xc, -.368, z-.015), (.47, .012, .003), led, .001)
            s.area('Shelf wash', (xc, -.37, z-.022), (xc, -.157, z-.31),
                   1.7 if not s.night else 1.15, .452, warm, .015)
    for lo, hi in [(.084, .712), (1.996, 2.843)]:
        box('Door reveal', (xc, -.463, (lo+hi)/2), (.509, .035, hi-lo+.008), reveal, .001)
        box('Door', (xc, -.493, (lo+hi)/2), (.552, .024, hi-lo), grain, .002)
    box('Toe kick', (xc, -.382, .043), (.531, .035, .086), reveal, .001)
    for i, across in enumerate((.351, .343, .349)):
        box('Linen', (xc-.018 + .003*i, -.298, .783+.072*i), (across, .27, .074), cotton, .032)
    cyl('Scent', (xc-.045, -.276, 1.221), .052, .121, amber, .009)
    cyl('Scent rim', (xc-.045, -.276, 1.285), .029, .034, bronze, .002)
    for i, end in enumerate((-.151, -.097, -.026, .052, .114)):
        _line('Reed', [(xc-.046 + .003*i, -.276, 1.298),
                       (xc + end, -.26 + .044*sin(i*3), 1.481+.023*cos(i*4))],
              .0015, reveal)
    for x, r, height in [(xc+.081, .071, .153), (xc-.081, .063, .105)]:
        cyl('Storage', (x, -.282, 1.576+height/2), r, height, porcelain, .009)
        cyl('Cover', (x, -.282, 1.578+height), r+.001, .012, grain, .002)

    # Behind the camera, the mirror sees a flush door, a high window and a
    # plaster return. The image stays a true reflection at any viewing angle.
    wall = s.mat('Return plaster', s.wall_color, .88)
    box('Opposite wall', (0, -4.78, 1.425), (3.2, .06, 2.85), wall, .001)
    box('Door opening', (.36, -4.739, 1.195), (1.002, .024, 2.39), reveal, .002)
    box('Flush door', (.36, -4.717, 1.192), (.983, .029, 2.37), grain, .002)
    facing('Handle rose', -.044, -4.697, 1.012, .026, .012, trim)
    facing('Spindle', -.044, -4.673, 1.012, .009, .046, trim)
    box('Door lever', (.011, -4.647, 1.012), (.133, .015, .016), trim, .004)
    box('Window reveal', (-.956, -4.706, 1.72), (1.017, .095, 1.95), trim, .004)
    glass = s.glow('Diffuse sky', '#c4d2e1' if s.night else '#fcfbf2', .07 if s.night else 2.8)
    box('Frosted pane', (-.956, -4.651, 1.72), (.967, .017, 1.9), glass, .002)
    box('Window rail', (-.809, -4.625, 1.72), (.019, .034, 1.909), trim, .002)
    box('Sill', (-.956, -4.645, .74), (1.077, .201, .038), vein, .003)
    for x in (-.42, .795):
        cyl('Downlight trim', (x, -2.56, 2.843), .047, .013, trim)
        cyl('Downlight lens', (x, -2.56, 2.835), .033, .005, led)
