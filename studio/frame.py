"""Render a validated, visible Room Canvas interior with Blender 4.5 Cycles."""
import argparse
import base64
import json
import math
import os
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector
import numpy as np


# Three.js stores column-major matrices in a Y-up world. Both cameras look along -Z.
Y_UP = Matrix.Rotation(math.pi / 2, 4, 'X')


def world(matrix):
    return Y_UP @ Matrix(np.asarray(matrix).reshape(4, 4).T.tolist())


def put(name, data):
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def set_view(scene, frame):
    projection = frame['proj']
    aspect = projection[5] / projection[0]
    cam = bpy.data.cameras.new('Current frame')
    cam.sensor_fit = 'VERTICAL'
    if frame.get('overview'):
        cam.type = 'ORTHO'
        cam.ortho_scale = 2 / projection[5]
        cam.clip_start, cam.clip_end = .01, 20000.
    else:
        cam.lens = cam.sensor_height * projection[5] / 2
        cam.shift_x = projection[8] * aspect / 2
        cam.shift_y = projection[9] / 2
        cam.clip_start = projection[14] / (projection[10] - 1)
        if projection[10] < -1:
            cam.clip_end = projection[14] / (projection[10] + 1)
    scene.camera = put('View', cam)
    scene.camera.matrix_world = world(frame['camera'])
    render = scene.render
    render.resolution_percentage = 100
    render.resolution_x = frame['width']
    render.resolution_y = frame['height']
    # Preserve the two projection axes even after rounding the output size.
    ratio = aspect * frame['height'] / frame['width']
    render.pixel_aspect_x = max(1., ratio)
    render.pixel_aspect_y = max(1., 1 / ratio)


def unpack(data, dtype='<f4'):
    a = np.frombuffer(base64.b64decode(data, validate=True), dtype)
    if not np.isfinite(a).all():
        raise ValueError('Invalid mesh attribute')
    return a


def geometry(g):
    # Bulk transfer indexed triangles. Each instance shares this mesh and UVs.
    vertices = unpack(g['p']).reshape(-1, 3)
    indices = unpack(g['i'], '<i4') if g.get('i') else np.arange(len(vertices), dtype=np.int32)
    if not len(indices) or len(indices) % 3 or indices.min() < 0 or indices.max() >= len(vertices):
        raise ValueError('Invalid triangles')
    mesh = bpy.data.meshes.new('Geometry')
    mesh.vertices.add(len(vertices))
    mesh.vertices.foreach_set('co', vertices.ravel())
    mesh.loops.add(len(indices))
    mesh.loops.foreach_set('vertex_index', indices)
    mesh.polygons.add(len(indices) // 3)
    mesh.polygons.foreach_set('loop_start', np.arange(0, len(indices), 3, dtype=np.int32))
    mesh.update(calc_edges=True)
    if g.get('n'):
        mesh.shade_smooth()
        mesh.normals_split_custom_set_from_vertices(unpack(g['n']).reshape(len(vertices), 3))
    if g.get('uv'):
        uv = unpack(g['uv']).reshape(len(vertices), 2)
        mesh.uv_layers.new().data.foreach_set('uv', uv[indices].ravel())
    if g.get('c'):
        color = unpack(g['c']).reshape(len(vertices), -1)
        if color.shape[1] == 3:
            color = np.column_stack((color, np.ones(len(vertices), dtype=np.float32)))
        mesh.color_attributes.new(name='Tint', domain='POINT', type='FLOAT_COLOR').data.foreach_set(
            'color', color.reshape(len(vertices), 4).ravel())
    mesh.materials.append(None)
    return mesh


class Finish:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.graph = self.mat.node_tree
        self.bs = self.graph.nodes['Principled BSDF'].inputs

    def node(self, kind):
        return self.graph.nodes.new('ShaderNode' + kind)

    def set(self, socket, value):
        if isinstance(value, bpy.types.NodeSocket):
            self.graph.links.new(value, socket)
        else:
            socket.default_value = value

    def multiply(self, a, b):
        mix = self.node('MixRGB')
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 1.
        self.set(mix.inputs[1], a)
        self.set(mix.inputs[2], b)
        return mix.outputs[0]

    def calc(self, operation, a, b):
        math_node = self.node('Math')
        math_node.operation = operation
        self.set(math_node.inputs[0], a)
        self.set(math_node.inputs[1], b)
        return math_node.outputs[0]

    def relief(self, height, distance, strength, invert=False):
        bump = self.node('Bump')
        bump.invert = invert
        self.set(bump.inputs['Height'], height)
        self.set(bump.inputs['Distance'], distance)
        self.set(bump.inputs['Strength'], strength)
        normal = self.bs['Normal']
        if normal.is_linked:
            self.set(bump.inputs['Normal'], normal.links[0].from_socket)
        self.set(normal, bump.outputs[0])

    def texture(self, folder, spec):
        number = spec['id']
        if type(number) is not int or number < 0:
            raise ValueError('Invalid texture number')
        source = folder / f'tex-{number}.png'
        if source.is_symlink() or not source.is_file():
            raise ValueError('Missing texture')
        image = self.node('TexImage')
        image.image = bpy.data.images.load(str(source), check_existing=True)
        if not spec['srgb']:
            image.image.colorspace_settings.name = 'Non-Color'
        u, v = spec['repeat']
        scale = self.node('VectorMath')
        scale.operation = 'MULTIPLY'
        self.set(scale.inputs[0], self.node('TexCoord').outputs['UV'])
        self.set(scale.inputs[1], (u, v if spec['flip'] else -v, 1.))
        self.set(image.inputs[0], scale.outputs[0])
        return image.outputs[0]

    def joints(self, surface, room):
        # The viewer uses global floor UVs and room-relative wall UVs.
        uv = self.node('SeparateXYZ')
        self.set(uv.inputs[0], self.node('TexCoord').outputs['UV'])
        seams = []
        for axis, (origin, pitch) in enumerate([('x', 1.2), ('z', .6)]):
            floor = surface == 'floor'
            meters = self.calc('MULTIPLY', uv.outputs[axis], 2 if floor else 1.8)
            pos = self.calc('SUBTRACT', meters, .05 + (room[origin] if floor else 0))
            distance = self.calc('PINGPONG', pos, pitch / 2)
            seams.append(self.calc('LESS_THAN', distance, .0011))
        return self.calc('MAXIMUM', *seams)


def material(folder, p, room, day, role):
    kind = p['kind']
    f = Finish(kind)
    bs = f.bs
    color = (*p['color'], 1.)
    surface = p.get('surface')
    rough = p.get('rough', .68)
    metal = p.get('metal', 0)
    if p.get('map'):
        image = f.texture(folder, p['map'])
        color = f.multiply(color, image)
        if p.get('bump'):
            f.relief(image, .0016, .38)
            if surface in ('wood', 'floor'):
                rough = .435
            if rough > .88:
                f.set(bs['Sheen Weight'], .26)
    if p.get('vertex') and kind != 'cloth':
        tint = f.node('VertexColor')
        tint.layer_name = 'Tint'
        color = f.multiply(color, tint.outputs[0])
    if p.get('tile'):
        joint = f.joints(surface, room)
        color = f.multiply(color, f.calc('SUBTRACT', 1., f.calc('MULTIPLY', joint, .39)))
        f.relief(joint, .001, .47, invert=True)
        rough = .395
    if surface or (rough > .90 and (p.get('bump') or p.get('vertex'))):
        noise = f.node('TexNoise')
        f.set(noise.inputs['Vector'], f.node('NewGeometry').outputs['Position'])
        f.set(noise.inputs['Scale'], 218 if surface else 592)
        f.set(noise.inputs['Detail'], 2.9)
        grain = noise.outputs['Fac']
        if surface:
            f.relief(grain, .00068, .23)
            rough = f.calc('ADD', rough - .115, f.calc('MULTIPLY', grain, .23))
        else:
            f.relief(grain, .0013, .53)
            color = f.multiply(color, f.calc('ADD', .63, f.calc('MULTIPLY', grain, .75)))

    glow = None
    if kind == 'mirror':
        color, metal, rough = (.938, .952, .945, 1.), 1., .016
    elif kind == 'glass':
        color, rough = (.967, .995, .991, 1.), .018
        f.set(bs['IOR'], 1.47)
        f.set(bs['Transmission Weight'], 1.)
    elif kind == 'cloth':
        f.set(bs['Sheen Weight'], .38)
        if p.get('sheer'):
            f.set(bs['Alpha'], .22)
            glow = (.88, .91, .96, 1.), .68 if day else .06
    elif kind == 'sky':
        tint = (.90, .94, 1.02, 1.) if room['kind'] == 'work' else (.78, .907, 1.14, 1.)
        strength = {'work': 5.2, 'bath': 7}.get(room['kind'], 6.5) if day else 1.8
        glow = f.multiply(color, tint), strength
        color = (.01, .012, .013, 1.)
    elif kind == 'display':
        glow = color, 1.49 if day else 1.
        color = (.01, .012, .013, 1.)
    elif kind == 'lamp':
        tint = color if role == 'ceiling' else (1., .61, .307, 1.)
        strengths = {'ceiling': (1.3, 7.), 'shelf': (20., 22.), 'accent': (6.3, 6.4)}
        glow = (tint if day else (1., .701, .462, 1.), strengths[role][0 if day else 1])
    elif p.get('emissive') and not day:
        glow = f.multiply(color, (1., .57, .21, 1.)), 4.
    elif metal > .4:
        metal, rough = .91, .183
    if glow:
        f.set(bs['Emission Color'], glow[0])
        f.set(bs['Emission Strength'], glow[1])
    f.set(bs['Base Color'], color)
    f.set(bs['Metallic'], metal)
    f.set(bs['Roughness'], rough)
    return f.mat


def lamp(name, position, target, energy, color, size):
    data = bpy.data.lights.new(name, 'SUN' if name == 'Sun' else 'AREA')
    data.energy = energy
    data.color = color
    if data.type == 'AREA':
        data.shape = 'RECTANGLE'
        data.size, data.size_y = size
    else:
        data.angle = size
    source = put(name, data)
    source.location = Y_UP @ Vector(position)
    source.rotation_euler = (Y_UP @ Vector(target) - source.location).to_track_quat('-Z', 'Y').to_euler()


def room_lights(room, day, window):
    # Ample fill in internal rooms without exposing the model to an artificial sun.
    kind = room['kind']
    w, h, d = room['width'], room['height'], room['depth']
    x, z = room['x'], room['z']

    def ceiling(u, v, aim_u, aim_v, power, tint):
        area = min(1., w, d)
        energy = power * min(4., max(.15, (h / 2.8) ** 2)) * area * area
        lamp('Ceiling', (x + w * u, h - .21, z + d * v), (x + w * aim_u, h * .2, z + d * aim_v),
             energy, tint, (min(.82, w * .59), min(.67, d * .5)))

    if kind == 'work':
        ceiling(.47, .81, .52, .14, 11 if day and window else 22, (1., .85, .72))
    elif kind == 'bath':
        ceiling(.48, .63, .42, .15, 19 if day and window else 26, (1., .86, .74))
    elif kind == 'lounge':
        if not day or not window:
            ceiling(.28, .77, .40, .30, 11, (1., .88, .763))
            ceiling(.44, .26, .40, .20, 19, (1., .855, .732))
    elif kind == 'balcony' and day and window:
        return
    else:
        watts = {'empty': 6, 'entry': 7, 'dining': 19, 'balcony': 8}.get(kind, 21)
        if day and window:
            watts *= .34
        ceiling(.46, .50, .45, .46, watts, (1., .88, .75))


def build(frame, folder, day):
    meshes = {k: geometry(g) for k, g in frame['geometries'].items()}
    finishes = {}
    windows = set()
    shelves = {}
    for item in frame['objects']:
        index = item['room']
        room = frame['rooms'][index]
        p = frame['materials'][str(item['mat'])]
        kind = p['kind']
        obj = put(kind, meshes[str(item['geo'])])
        obj.matrix_world = world(item['matrix'])
        if item.get('backing') or kind in ('sky', 'glass') or p.get('sheer'):
            obj.visible_shadow = False
        if kind == 'sky':
            windows.add(index)
        role = None
        if kind == 'lamp':
            x, y, z = item['matrix'][12:15]
            role = 'ceiling' if y > room['height'] - .14 else 'accent'
            if role == 'accent' and room['kind'] == 'work':
                role = 'shelf'
                if index not in shelves or shelves[index][1] > y:
                    shelves[index] = (x, y, z)
        if p.get('emissive') and not day and frame.get('lamps',True):
            center = obj.matrix_world @ (sum((Vector(pt) for pt in obj.bound_box), Vector()) / 8)
            x, y, z = Y_UP.inverted() @ center
            for sign in (-1, 1):
                lamp('Reading', (x, y + sign * .08, z), (x, y + sign, z),
                     3.5, (1., .623, .375), (.12, .12))
        key = (item['mat'], role, index if p.get('tile') or kind == 'sky' else None)
        if key not in finishes:
            finishes[key] = material(folder, p, room, day, role)
        if not frame.get('lamps', True) and (kind == 'lamp' or p.get('emissive')):
            bs = finishes[key].node_tree.nodes.get('Principled BSDF')
            if bs:
                bs.inputs['Emission Strength'].default_value = 0.
        slot = obj.material_slots[0]
        slot.link = 'OBJECT'
        slot.material = finishes[key]
    if frame.get('overview'):
        # The display plinth is lit by the same side light as the open rooms.
        bpy.ops.mesh.primitive_plane_add(size=9000, location=(0,0,-.145))
        ground = bpy.data.materials.new('Plinth')
        ground.diffuse_color = (.82, .79, .72, 1.)
        bpy.context.object.data.materials.append(ground)
        if day:
            lamp('Sun', frame['key'], (0,0,0), 4.75, (1., .894, .782), .16)
            return
    if day and windows:
        kind = frame['rooms'][0]['kind']
        energy, angle = {'bath': (6.5, .032), 'work': (8.2, .016)}.get(kind, (9.6, .041))
        lamp('Sun', frame['key'], (0, 0, 0), energy, (1., .864, .692), angle)
    if not frame.get('lamps', True):
        return
    if not day:
        for index, (x, y, z) in shelves.items():
            span = min(1.98, frame['rooms'][index]['width'] * .8)
            lamp('Desk', (x, y - .025, z), (x, y * .5, z + .2), 2.35 * span, (1., .722, .497), (span, .032))
    for index, room in enumerate(frame['rooms']):
        room_lights(room, day, index in windows or (bool(windows) and room['kind'] == 'lounge'))


def use_gpu():
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        supported = {entry[0] for entry in prefs.get_device_types(bpy.context)}
    except (AttributeError, KeyError, RuntimeError, TypeError):
        return False
    for backend in ('METAL', 'OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
        if backend not in supported:
            continue
        try:
            prefs.compute_device_type = backend
            devices = prefs.get_devices_for_type(backend)
            for device in devices:
                device.use = device.type == backend
            if any(device.use for device in devices):
                return True
        except (TypeError, AttributeError, RuntimeError):
            continue
    return False


def render(frame, folder, output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    day = frame['light'] == 'day'
    level = ('eco', 'standard', 'high').index(frame['quality'])
    scene.render.engine = 'CYCLES'
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = max(1, min((3, 6, 10)[level], (os.cpu_count() or 2) - 1))
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.use_stamp = False
    scene.render.filepath = str(output)
    scene.cycles.max_bounces = (5, 7, 8)[level]
    scene.cycles.diffuse_bounces = (3, 4, 5)[level]
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 6
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = (.05, .027, .017)[level]
    scene.cycles.sample_clamp_indirect = 8
    scene.cycles.blur_glossy = .5
    scene.world = bpy.data.worlds.new('Ambient')
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (.82, .89, 1., 1.)
    bg.inputs[1].default_value = .25 if day else .045
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    kind = frame['rooms'][0]['kind']
    scene.view_settings.exposure = {'work': -.55, 'bath': -.99}.get(kind, -.65) if day else (
        {'work': -.415, 'bath': -.96}.get(kind, -.45))
    if frame.get('overview') and day:
        bg.inputs[1].default_value = .81
        scene.view_settings.exposure = .0
    set_view(scene, frame)
    build(frame, folder, day)
    bpy.context.view_layer.update()
    if use_gpu():
        scene.cycles.device = 'GPU'
        scene.cycles.samples = (16, 40, 64)[level]
        try:
            if 'FINISHED' in bpy.ops.render.render(write_still=True) and output.is_file():
                return
        except RuntimeError:
            pass  # A listed GPU may not have the available memory to render this frame.
    scene.cycles.device = 'CPU'
    scene.cycles.samples = (10, 20, 32)[level]
    if 'FINISHED' not in bpy.ops.render.render(write_still=True) or not output.is_file():
        raise RuntimeError('Frame rendering failed')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    if args.input.name != 'scene.json' or args.output != args.input.with_name('frame.png'):
        raise ValueError('Unexpected frame files')
    if args.output.exists() or args.output.is_symlink() or args.input.is_symlink():
        raise ValueError('Expected a fresh render directory')
    frame = json.loads(args.input.read_text(encoding='utf-8'))
    render(frame, args.input.parent, args.output)


if __name__ == '__main__':
    main()
