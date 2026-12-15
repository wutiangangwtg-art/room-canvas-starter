"""Linen upholstery, veneered joinery and handmade objects for the lounge study."""
from math import sin, cos, exp, sqrt, pi, tau
from random import Random

import bpy
from mathutils import Vector
from kitchen import turned, wire


def mesh(name, vertices, faces, mat, smooth=True):
    geo = bpy.data.meshes.new(name)
    geo.from_pydata(vertices, [], faces)
    geo.materials.append(mat)
    geo.update()
    if smooth:
        for poly in geo.polygons:
            poly.use_smooth = True
    ob = bpy.data.objects.new(name, geo)
    bpy.context.collection.objects.link(ob)
    return ob


def fabric(s, color):
    m = s.mat('Linen weave', color, .86)
    a = s.noise(m, (580, 510, 760), 3, .15)
    b = s.noise(m, (136, 120, 25), 3, .25)
    mix = m.node_tree.nodes.new('ShaderNodeMixRGB')
    mix.inputs[0].default_value = .24
    m.node_tree.links.new(a, mix.inputs[1])
    m.node_tree.links.new(b, mix.inputs[2])
    s.surface(m, color, mix.outputs[0], .38, .0011, .82)
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Sheen Weight'].default_value = .18
    bs.inputs['Sheen Roughness'].default_value = .72
    return m


def soft(name, centre, size, material, radius, loft, phase, upright=False, rotation=(0, 0, 0)):
    # Panels meet along shared vertices. Displace a rounded core by fabric tension
    # and taper the folds away from each seam.
    half = [v / 2 for v in size]
    counts = [min(66, max(14, round(v * 61))) for v in size]
    depth = 1 if upright else 2
    pts, faces, index = [], [], {}

    def add(ijk):
        key = tuple(ijk)
        if key in index:
            return index[key]
        unit = [2 * ix / n - 1 for ix, n in zip(ijk, counts)]
        v = [a * b for a, b in zip(unit, half)]
        core = [max(radius - a, min(a - radius, x)) for x, a in zip(v, half)]
        delta = [a - b for a, b in zip(v, core)]
        f = radius / sqrt(sum(d * d for d in delta))
        p = [a + f * b for a, b in zip(core, delta)]
        u, t, z = unit[0], unit[3 - depth], unit[depth]
        bulge = (1 - u**4) * (1 - t**4)
        along = sin(6 * u + 2 * t + phase) + .4 * cos(15 * u - 3 * t + phase)
        scale = .94 + .067 * along + .035 * cos(7 * t)
        crease = sin(u * size[0] * 54 + t * 5 + phase + 1.6 * cos(19 * u)) * exp(-6 * (1 - abs(t)))
        crease += .75 * cos(24 * t + 5 * u + phase) * exp(-6 * (1 - abs(u)))
        p[depth] += loft * z * (bulge * scale + .111 * crease)
        p[0] += .11 * loft * u * sin(5 * t + phase) * (1 - t * t)
        p[2] += loft * .112 * (sin(7 * u + phase) - .4) * (1 - u * u)
        index[key] = len(pts)
        pts.append(p)
        return len(pts) - 1

    for axis in range(3):
        a, b = (axis + 1) % 3, (axis + 2) % 3
        for sign in (0, 1):
            ijk = [0, 0, 0]
            ijk[axis] = sign * counts[axis]
            for i in range(counts[a]):
                for j in range(counts[b]):
                    poly = []
                    for ii, jj in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                        ijk[a], ijk[b] = ii, jj
                        poly.append(add(ijk))
                    faces.append(poly if sign else poly[::-1])
    ob = mesh(name, pts, faces, material)
    ob.location = centre
    ob.rotation_euler = rotation
    return ob


def pillow(centre, dims, angles, mat, phase):
    # Two stuffed panels meet on a piped perimeter with softly flared corners.
    w, h, thick = dims
    pts, faces, seam = [], [], []
    n = 48

    def panel(u, v, side):
        x = w * .5 * u * (.96 + .055 * v**4 - .06 * v**12 * u**12)
        z = h * .5 * v * (.97 + .044 * u**4 - .06 * v**12 * u**12)
        z -= .013 * exp(-((u - .24) * 7)**2) * max(v, 0) ** 3
        x += .007 * v * sin(2 * v + phase)
        pressure = max(0, (1 - u * u) * (1 - v * v)) ** .36
        wrinkles = sin(u * 31 + v * 3 + phase) * exp(-7 * (1 - abs(v)))
        wrinkles += sin(v * 20 + 4 * u + phase) * exp(-5 * (1 - abs(u)))
        tuck = .027 * u * v + .011 * cos(5 * u + phase) + .005 * sin(4 * v + phase)
        y = tuck + side * pressure * (thick * .5 + .017 * wrinkles + .006 * sin(6 * u + v))
        return (x, y, z)

    for side in (-1, 1):
        for j in range(n + 1):
            for i in range(n + 1):
                u, v = i * 2 / n - 1, j * 2 / n - 1
                pts.append(panel(u, v, side))
                if i and j:
                    k = len(pts) - 1
                    face = (k - n - 2, k - n - 1, k, k - 1)
                    faces.append(face if side == -1 else face[::-1])
    for i in range(n):
        seam.append(panel(-1 + 2 * i / n, -1, 0))
    for i in range(n):
        seam.append(panel(1, -1 + 2 * i / n, 0))
    for i in range(n):
        seam.append(panel(1 - 2 * i / n, 1, 0))
    for i in range(n):
        seam.append(panel(-1, 1 - 2 * i / n, 0))
    item = mesh('Loose linen cushion', pts, faces, mat)
    item.location, item.rotation_euler = centre, angles
    border = wire('Pillow seam', seam + seam[:1], .0024, mat, False)
    border.parent = item


def upholstery(s, wood, foot):
    linen = fabric(s, '#d7c9b4')
    cord = fabric(s, '#beae97')
    coffee = fabric(s, '#805d46')
    cocoa = fabric(s, '#50453e')
    oatmeal = fabric(s, '#e3d8c6')
    x = -.10
    s.box('Floating kick', (x, -.623, .044), (2.86, .862, .088), foot, .012)
    s.box('Edge band', (x, -.62, .096), (3.026, 1.024, .034), wood, .008)
    soft('Upholstered base', (x, -.63, .18), (3.088, 1.102, .161), linen, .048, .004, 1)
    soft('Back rail', (x, -.196, .513), (3.061, .206, .705), cord, .069, .015, 2, True)
    for side in (-1, 1):
        u = x + side * .622
        soft('Armrest', (x + side * 1.393, -.719, .43),
             (.297, .929, .452), linen, .074, .013, side * 2)
        soft('Seat', (u, -.715, .367), (1.239, .93, .229), linen, .067, .018, side * 3)
        soft('Lounge back', (u, -.412, .721), (1.24, .257, .591),
             linen, .091, .061, side, True, (-.193, side * .015, .009 * side))
        # Piping follows the scooped front edge around each corner.
        for cx, front, span, z, r in [(u, -1.18, 1.239, .421, .067),
                                        (x + side * 1.393, -1.1835, .297, .583, .074)]:
            line = []
            for sign in (-1, 1):
                for i in range(13):
                    a = pi * .5 * (i / 12 if sign < 0 else 1 - i / 12)
                    line.append((cx + sign * (span / 2 - r + r * cos(a)),
                                 front + r - r * sin(a), z))
            wire('Top stitch', line, .0024, cord, False)
    pillow((x - 1.01, -.644, .696), (.49, .489, .207), (-.28, -.16, -.26), coffee, .8)
    pillow((x - .646, -.855, .62), (.535, .313, .19), (-.275, .075, -.11), oatmeal, 2.7)
    pillow((x + 1.012, -.657, .685), (.486, .476, .215), (-.281, .185, .313), cocoa, 4.1)


def print_study(s, frame):
    # Layered translucent-looking mineral tones on tactile paper.
    x, z = -.096, 1.734
    paper = s.mat('Deckle', '#eee7d9')
    s.surface(paper, '#eee7d9', s.noise(paper, (500, 300, 540), 2), .16, .00048, .82)
    s.box('Ash frame', (x, -.031, z), (1.646, .047, 1.053), frame, .002)
    s.box('Cotton paper', (x, -.055, z), (1.624, .003, 1.031), paper, .0004)
    s.box('Linen ground', (x, -.057, z), (1.41, .001, .809), s.mat('Ground', '#dcd5c7'), .0001)
    s.cyl('Sun', (x + .295, -.0581, z + .088), .071, .0008,
          s.mat('Clay ink', '#bb8455'), .0001, 72).rotation_euler.x = pi / 2
    rng = Random(489)
    for i, tint in enumerate(['#c3baa9', '#b5ab94', '#908f7b', '#697063', '#454c42', '#272b27']):
        cloth = s.mat('Ink', tint)
        s.surface(cloth, tint, s.noise(cloth, (98, 36, 210), 3), .16, .00018, .8)
        pts, faces, r = [], [], 0
        y = -.059 - i * .00042
        for j in range(401):
            t = j / 400
            r = .84 * r + .0048 * rng.uniform(-1, 1)
            top = .04 - .056 * i + .076 * cos(5 * t + .74 * i) + .018 * sin(13 * t + 3 * i)
            top += .012 * cos(34 * t + i) + .008 * sin(75 * t + i) + r
            pts.extend([(x + (t - .5) * 1.41, y, z + k) for k in (-.404, top)])
            if j:
                faces.append((2 * j - 2, 2 * j, 2 * j + 1, 2 * j - 1))
        mesh('Ink wash', pts, faces, cloth, False)


def occasional(s, wood, dark, ivory):
    stone = s.stone('Ivory travertine', '#dbcbb7', 'travertine')
    ceramic = s.mat('Black ceramic', '#302b28', .28)
    bronze = s.mat('Bronze reveal', '#604532', .36, .51)
    x, y = .149, -1.867
    for name, dims, high, mat, radius in [
        ('Plinth', (.94, .46, .06), .03, dark, .012),
        ('Veneer apron', (1.04, .561, .215), .162, wood, .043),
        ('Inset', (1.124, .62, .009), .272, bronze, .002),
        ('Floating top', (1.224, .719, .05), .299, wood, .011)
    ]:
        s.box(name, (x, y, high), dims, mat, radius).rotation_euler.z = -.04
    for h, dx, dy, mat, yaw in [(.343, .32, .236, dark, -.083), (.376, .259, .21, ivory, .079)]:
        s.box('Monograph', (-.104, -1.877, h), (dx, dy, .032), mat, .002).rotation_euler.z = yaw
        s.box('Paper block', (-.100, -1.880, h), (dx - .011, dy - .003, .026),
              ivory, .001).rotation_euler.z = yaw
    turned('Hand thrown bowl', (.381, -1.812, .324),
           [(0, 0), (.038, 0), (.042, .009), (.098, .017), (.136, .04), (.153, .067),
            (.154, .073), (.149, .074), (.13, .046), (.095, .023), (.04, .013), (0, .012)], ceramic)
    turned('Travertine table', (-.729, -1.963, 0),
           [(0, 0), (.162, 0), (.174, .012), (.174, .354), (.237, .354),
            (.251, .366), (.251, .391), (.243, .397), (0, .397)], stone, 80)
    turned('Espresso', (-.765, -1.974, .397),
           [(0, 0), (.035, 0), (.045, .011), (.044, .059), (.041, .065),
            (.037, .065), (.036, .01), (0, .009)], ceramic)


def olive(s):
    rng = Random(21)
    x, y = -1.929, -.687
    bark = s.mat('Bark', '#63503a', .86)
    pot = s.stone('Bisque', '#bfb29a')
    turned('Pot', (x, y, 0), [(0, 0), (.136, 0), (.176, .023), (.204, .087),
           (.203, .204), (.18, .284), (.169, .285), (.158, .256), (.15, .16), (0, .145)], pot)
    s.cyl('Compost', (x, y, .241), .164, .017, s.mat('Earth', '#31251e'))
    leaves = [s.mat('Olive', c, .52) for c in ('#455631', '#646c41', '#65754b', '#394726')]
    data = [([], []) for _ in leaves]

    def twig(start, end, size):
        middle = start.lerp(end, .49) + Vector((rng.uniform(-.041, .041), .027, .031))
        obj = wire('Branch', [start, middle, end], size, bark)
        for i, point in enumerate(obj.data.splines[0].bezier_points):
            point.radius = (1, .77, .31)[i]

    def leaf(p, angle):
        verts, faces = rng.choice(data)
        start = len(verts)
        d = Vector((cos(angle), sin(angle), rng.uniform(-.07, .64))) * rng.uniform(.071, .126)
        across = Vector((-sin(angle), cos(angle), rng.uniform(-.62, .62))) * rng.uniform(.009, .021)
        for j in range(7):
            t = j / 6
            center = p + d * t + Vector((0, 0, .013 * sin(pi * t)))
            for k in (-1, 0, 1):
                verts.append(center + across * (k * sin(pi * t)) + Vector((0, 0, .004 * abs(k) * sin(pi*t))))
            if j:
                for k in (0, 1):
                    a = start + 3 * j + k
                    faces.append((a - 3, a, a + 1, a - 2))

    base = Vector((x, y, .24))
    peak = Vector((x + .064, y + .021, 1.99))
    twig(base, peak, .016)
    for i in range(12):
        start = base.lerp(peak, .28 + .059 * i)
        a = i * 2.4
        reach = rng.uniform(.12, .245)
        end = start + Vector((cos(a) * reach, sin(a) * reach, rng.uniform(.20, .358)))
        twig(start, end, .0054)
        for j in range(4):
            q = start.lerp(end, .32 + .215 * j)
            b = a + (-1) ** j * 1.07
            tip = q + Vector((cos(b) * .096, sin(b) * .094, rng.uniform(.066, .161)))
            twig(q, tip, .0023)
            for k in range(8):
                leaf(q.lerp(tip, .22 + k * .108), b + (-1) ** k * rng.uniform(.4, 1.82))
    for (verts, faces), mat in zip(data, leaves):
        mesh('Foliage', verts, faces, mat)


def joinery(s, dark, ivory):
    veneer = s.wood('Bookmatched finish', s.wood_color, 'z')
    inset = s.wood('Shaded veneer', '#493629', 'z')
    light = s.glow('Shelf strips', '#ffdfac', 3.4 if s.night else .55)
    s.box('Case back', (2.375, -1.95, 1.4), (.05, 3.9, 2.8), inset)
    for z, h in [(.348, .664), (2.268, 1.064)]:
        s.box('Cabinet core', (2.218, -1.95, z), (.316, 3.9, h), dark)
        for j in range(8):
            s.box('Veneer', (2.048, -.244 - j * .4875, z), (.025, .484, h - .004), veneer)
    for end in (-.03, -3.88):
        s.box('End panel', (2.2, end, 1.205), (.335, .031, 1.064), veneer)
    for z in (.681, 1.213, 1.743):
        s.box('Shadow shelf', (2.196, -1.95, z), (.355, 3.89, .026), dark)
        if z > 1:
            s.box('Light', (2.06, -1.95, z - .015), (.014, 3.8, .006), light)
            s.area('Shelf wash', (2.093, -1.94, z - .027), (2.355, -1.94, z - .34),
                   12 if s.night else 4, 3.48, '#ffd0a1', .045)
    for i, height in enumerate([.224, .197, .25, .251, .168]):
        s.box('Book', (2.17, -.345 - .043 * i, .695 + height / 2),
              (.174, .042, height), [ivory, inset, ivory, ivory, dark][i])
    turned('Bowl', (2.18, -.84, 1.227), [(0, 0), (.04, 0), (.047, .013),
           (.101, .035), (.131, .07), (.124, .071), (.093, .04), (.039, .017), (0, .015)], ivory)
    turned('Ceramic', (2.186, -1.44, .695), [(0, 0), (.078, 0), (.102, .066),
           (.08, .162), (.044, .211), (.041, .27), (.036, .27), (.035, .211), (0, .15)], ivory)


def floor_light(s, bronze):
    x, y = 1.728, -.661
    s.cyl('Lamp foot', (x, y, .02), .158, .04, bronze, .009)
    s.cyl('Lamp stem', (x, y, .807), .009, 1.582, bronze)
    s.cyl('Socket', (x, y, 1.471), .032, .095, bronze, .005)
    shade = s.glow('Pleated silk', '#ecdfc8', .75 if s.night else .025)
    pts, faces = [], []
    for i in range(144):
        a = tau * i / 144
        for r, z in [(.23, 1.421), (.147, 1.735)]:
            p = r + .005 * (-1) ** i
            pts.append((x + p * cos(a), y + p * sin(a), z))
        j, k = i * 2, ((i + 1) % 144) * 2
        faces.append((j, k, k + 1, j + 1))
    mesh('Lampshade', pts, faces, shade, False)
    for r, z in [(.23, 1.421), (.147, 1.735)]:
        wire('Binding', [(x + r * cos(i * tau / 96), y + r * sin(i * tau / 96), z)
                         for i in range(97)], .0028, shade, False)
    if s.night:
        s.area('Lamp pool', (x, y, 1.414), (x, -.425, .587), 16, .295, '#ffc58f')
        s.area('Lamp bounce', (x, y, 1.737), (x, -.215, 2.38), 8, .211, '#ffcea3')


def build(s):
    wall = s.mat('Wall finish', s.wall_color, .86)
    s.surface(wall, s.wall_color, s.noise(wall, (278, 262, 280), 3), .046, .00032, .84)
    wood = s.wood('Table grain', s.wood_color, 'x')
    dark = s.mat('Black ash', '#28231f', .49)
    bronze = s.mat('Patinated bronze', '#644b34', .34, .64)
    ivory = s.mat('Porcelain', '#e3dcd1', .42)
    s.box('Back wall', (0, .044, 1.4), (4.812, .088, 2.8), wall)
    s.box('Skirting', (0, -.009, .041), (4.78, .018, .082), ivory)
    print_study(s, dark)
    upholstery(s, wood, dark)
    occasional(s, wood, dark, ivory)
    joinery(s, dark, ivory)
    olive(s)
    floor_light(s, bronze)
