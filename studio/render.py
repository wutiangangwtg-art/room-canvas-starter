"""Render three local, fixed composition finish studies in Blender 4.5 Cycles."""
import argparse
import importlib
import math
from pathlib import Path
import random
import re
import sys
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True


def rgb(code):
    if not re.fullmatch(r'#[0-9A-Fa-f]{6}', code):
        raise ValueError('Expected an sRGB hex colour')
    def linear(c):
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return tuple(linear(int(code[i:i+2], 16) / 255) for i in [1, 3, 5])


def orient(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def node(mat, shader):
    return mat.node_tree.nodes.new('ShaderNode' + shader)


def link(mat, start, end):
    mat.node_tree.links.new(start, end)


class Studio:
    def __init__(self, args):
        self.wall_color = args.wall
        self.wood_color = args.wood
        self.floor_color = args.floor
        self.night = args.light == 'night'

    def mat(self, name, hex, rough=.55, metal=0):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        bs = m.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value = (*rgb(hex), 1)
        bs.inputs['Roughness'].default_value = rough
        bs.inputs['Metallic'].default_value = metal
        return m

    def glow(self, name, hex, strength):
        m = self.mat(name, hex)
        bs = m.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Emission Color'].default_value = (*rgb(hex), 1)
        bs.inputs['Emission Strength'].default_value = strength
        return m

    def noise(self, mat, scale, detail=4, warp=.16):
        tex = node(mat, 'TexCoord')
        mapping = node(mat, 'VectorMath')
        mapping.operation = 'MULTIPLY'
        mapping.inputs[1].default_value = scale
        link(mat, tex.outputs['Object'], mapping.inputs[0])
        noise = node(mat, 'TexNoise')
        noise.inputs['Scale'].default_value = 1.
        noise.inputs['Detail'].default_value = detail
        noise.inputs['Roughness'].default_value = .62
        noise.inputs['Distortion'].default_value = warp
        link(mat, mapping.outputs[0], noise.inputs['Vector'])
        return noise.outputs['Fac']

    def surface(self, mat, hex, values, amplitude, depth, rough):
        bs = mat.node_tree.nodes.get('Principled BSDF')
        ramp = node(mat, 'ValToRGB')
        for stop, v, strength in zip(ramp.color_ramp.elements, (.25, .75), (1-amplitude, 1+amplitude)):
            stop.position = v
            stop.color = (*[min(1.0, c*strength) for c in rgb(hex)], 1)
        link(mat, values, ramp.inputs[0])
        link(mat, ramp.outputs[0], bs.inputs['Base Color'])
        bump = node(mat, 'Bump')
        bump.inputs['Strength'].default_value = .35
        bump.inputs['Distance'].default_value = depth
        link(mat, values, bump.inputs['Height'])
        link(mat, bump.outputs['Normal'], bs.inputs['Normal'])
        vary = node(mat, 'MapRange')
        vary.inputs['To Min'].default_value = rough-.16
        vary.inputs['To Max'].default_value = rough+.16
        link(mat, values, vary.inputs[0])
        link(mat, vary.outputs[0], bs.inputs['Roughness'])
        return mat

    def wood(self, name, hex, axis='x'):
        m = self.mat(name, hex)
        # Triplanar projection in local metres for cabinets of different sizes.
        tex = node(m, 'TexCoord')
        tr = node(m, 'Mapping')
        tr.inputs['Location'].default_value = (.31, .26, .47)
        tr.inputs['Scale'].default_value = (.64, .72, .72)
        tr.inputs['Rotation'].default_value[1] = math.pi / 2 if axis == 'x' else 0
        if axis == 'y':
            tr.inputs['Rotation'].default_value[2] = math.pi / 2
        link(m, tex.outputs['Object'], tr.inputs['Vector'])
        image = node(m, 'TexImage')
        image.image = bpy.data.images.load(str(HERE.parent / 'textures/oak_veneer_01.jpg'), check_existing=True)
        image.projection = 'BOX'
        image.projection_blend = .12
        # Give each sheet its own cut from the same veneer.
        offset = node(m, 'VectorMath')
        offset.operation = 'ADD'
        link(m, tr.outputs[0], offset.inputs[0])
        link(m, node(m, 'ObjectInfo').outputs['Random'], offset.inputs[1])
        link(m, offset.outputs[0], image.inputs['Vector'])
        tone = node(m, 'RGBToBW')
        link(m, image.outputs['Color'], tone.inputs[0])
        levels = node(m, 'MapRange')
        levels.inputs['From Min'].default_value = .05
        levels.inputs['From Max'].default_value = .42
        link(m, tone.outputs[0], levels.inputs[0])
        mix = node(m, 'MixRGB')
        mix.inputs[0].default_value = .33
        link(m, levels.outputs[0], mix.inputs[1])
        freq = (3, 205, 220) if axis == 'x' else ((204, 3, 205) if axis == 'y' else (205, 204, 3))
        link(m, self.noise(m, freq, 4, .45), mix.inputs[2])
        return self.surface(m, hex, mix.outputs[0], .38, .00086, .46)

    def stone(self, name, hex, kind='stone'):
        m = self.mat(name, hex)
        trav = kind == 'travertine'
        base = self.noise(m, (2.1, 7, 42) if trav else (4, 4, 4), 6, .36)
        sand = self.noise(m, (250, 260, 370), 2)
        mix = node(m, 'MixRGB')
        mix.inputs[0].default_value = .45
        link(m, base, mix.inputs[1])
        link(m, sand, mix.inputs[2])
        if trav:
            holes = node(m, 'ValToRGB')
            holes.color_ramp.elements[0].position = .26
            holes.color_ramp.elements[0].color = (.10,.10,.10,1)
            holes.color_ramp.elements[1].position = .355
            link(m, self.noise(m, (100, 160, 280), 2), holes.inputs[0])
            pits = node(m, 'MixRGB')
            pits.blend_type = 'MULTIPLY'
            pits.inputs[0].default_value = .72
            link(m, mix.outputs[0], pits.inputs[1])
            link(m, holes.outputs[0], pits.inputs[2])
            mix = pits
        return self.surface(m, hex, mix.outputs[0], .46 if trav else .24, .0025 if trav else .0017, .62)

    def finish(self, obj, name, mat, bevel):
        obj.name = name
        if mat is not None:
            obj.data.materials.append(mat)
        if bevel:
            edge = obj.modifiers.new('Arris', 'BEVEL')
            edge.width = min(bevel, min(obj.dimensions)*.46)
            edge.segments = 4 if edge.width >= .004 else 2
            edge.harden_normals = True
            mod = obj.modifiers.new('Face weighting','WEIGHTED_NORMAL')
            mod.keep_sharp = True
        return obj

    def box(self, name, loc, dims, mat, bevel=.002):
        bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
        ob = bpy.context.object
        for v in ob.data.vertices:
            v.co.x *= dims[0]
            v.co.y *= dims[1]
            v.co.z *= dims[2]
        ob.data.update()
        return self.finish(ob, name, mat, bevel)

    def cyl(self, name, loc, radius, height, mat, bevel=.001, vertices=48):
        bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=height, location=loc)
        ob = bpy.context.object
        for poly in ob.data.polygons:
            poly.use_smooth = len(poly.vertices) == 4
        return self.finish(ob, name, mat, bevel)

    def area(self, name, loc, target, power, size, color='#ffecd4', size_y=None):
        data = bpy.data.lights.new(name, 'AREA')
        data.energy = power
        data.color = rgb(color)
        data.shape = 'RECTANGLE' if size_y else 'DISK'
        data.size = size
        if size_y:
            data.size_y = size_y
        lamp = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(lamp)
        lamp.visible_glossy = False
        lamp.location = loc
        orient(lamp, target)
        return lamp


def dapple(side):
    rng = random.Random(145)
    verts, faces = [], []
    for i in range(32):
        y, z = rng.uniform(-5.4, -2.05), rng.uniform(1.5, 5)
        for j in range(24):
            a = rng.uniform(0, math.tau)
            r = rng.uniform(.03, .14)
            py, pz = rng.gauss(y, .23), rng.gauss(z, .18)
            idx = len(verts)
            for k in range(8):
                t = math.tau * k / 8
                b, c = math.sin(t)*r, math.cos(t)*r*.45
                verts.append((side*3.7, py+b*math.cos(a)+c*math.sin(a), pz-b*math.sin(a)+c*math.cos(a)))
            faces.append(tuple(range(idx,idx+8)))
    mesh = bpy.data.meshes.new('Dapple')
    mesh.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new('Solar screen', mesh)
    bpy.context.collection.objects.link(obj)
    obj.visible_camera = False
    obj.visible_glossy = False
    obj.visible_diffuse = False


def stage(s, key, w, h):
    wall = s.mat('Lime',s.wall_color,.87)
    ceiling = s.mat('Ceiling','#ede8e0',.85)
    side = 1 if key == 'kitchen' else -1
    s.box('Ceiling',(0,-2.5,h+.04),(w+.2,5.25,.08),ceiling)
    s.box('Return',(-side*(w/2+.035),-2.5,h/2),(.07,5,h),wall)
    if key != 'vanity':
        s.box('Behind camera',(0,-5,1.5),(w,.08,3.2),wall)
    floor = s.stone('Honed limestone',s.floor_color)
    if key == 'lounge':
        floor = s.wood('Floor boards',s.floor_color,'y')
        for i in range(24):
            s.box('Oak',(i*.2-2.3,-2.5,-.025),(.1993,5,.05),floor,.0008)
    else:
        s.box('Fine joints',(0,-2.5,-.04),(w+.05,5,.055),s.mat('Joint','#9d9080'))
        for i in range(-2,3):
            for j in range(5):
                s.box('Slab',(i*1.12,-.56-j*1.12,-.024),(1.119,1.119,.048),floor,.0006)
    x = side*(w/2+.035)
    for y,dy in [(-.16,.32),(-4.42,1.25)]:
        s.box('Reveal',(x,y,h/2),(.07,dy,h),wall)
    s.box('Lintel',(x,-2,h-.07),(.08,4.0,.14),wall)
    metal = s.mat('Metal','#524940',.32,.68)
    for y in [-.34,-1.64,-2.93,-3.8]:
        s.box('Jamb',(x,y,h*.46),(.08,.034,h*.92),metal)
    outdoors = s.glow('Sky','#eff6ff' if not s.night else '#425275',2.4 if not s.night else .32)
    sky = s.box('Daylight',(x+side*.3,-2,h/2),(.03,5,4),outdoors,0)
    sky.visible_shadow = False
    sky.visible_diffuse = False
    sky.visible_glossy = True
    if key == 'lounge':
        # The sheer softens the skylight but lets direct rays pass between folds.
        voile = s.glow('Silk gauze', '#fdfbf4' if not s.night else '#768299', 2.75 if not s.night else .12)
        for j in range(40):
            ob = s.cyl('Sheer drape', (x+.055,-.26-j*.09,1.39),.057,2.77,voile,0,20)
            ob.visible_shadow = False
            ob.visible_diffuse = False
        # Quiet woven curtains either side of the light.
        fabric = s.mat('Linen','#e1d9cb',.93)
        fabric.node_tree.nodes['Principled BSDF'].inputs['Subsurface Weight'].default_value = .07
        for pos, span in [(-.20, .87),(-2.86, .96)]:
            v, f = [], []
            for j in range(12):
                for i in range(141):
                    phase = i/140*math.tau*8
                    v.append((x+.15+.04*math.sin(phase+.025*j+.15*math.cos(phase*1.4)),pos-span*i/140,.016+(h-.024)*j/11))
                    n=len(v)-1
                    if j and i:
                        f.append((n-142,n-141,n,n-1))
            mesh=bpy.data.meshes.new('Linen folds')
            mesh.from_pydata(v,[],f)
            for poly in mesh.polygons:poly.use_smooth=True
            ob=bpy.data.objects.new('Linen folds',mesh)
            bpy.context.collection.objects.link(ob)
            mesh.materials.append(fabric)
    if not s.night:
        dapple(side)
        data = bpy.data.lights.new('Sunlight','SUN')
        if key == 'kitchen':
            # Narrow band of sunlight through exterior horizontal sun-breakers.
            for lo, hi in [(0, 1.11), (1.34, 1.38), (1.64, 1.72), (1.78, 3.8)]:
                s.box('Louvre', (2.12,-2.15,(lo+hi)/2), (.045,4.4,hi-lo),metal,0)
        data.energy = 22 if key == 'kitchen' else 5.2
        data.angle = math.radians(1.12 if key == 'kitchen' else 2.45)
        data.color = rgb('#ffe3bf')
        ob = bpy.data.objects.new('Sunlight',data)
        bpy.context.collection.objects.link(ob)
        ob.location = (side*4, -4, 5)
        ob.rotation_euler = Vector((-side,.73 if key=='kitchen' else .51,-.61)).to_track_quat('-Z','Y').to_euler()
    s.area('Window',(x+side*.10,-2.02,1.56),(0,-.8,1.12),5 if s.night else (86 if key == 'kitchen' else 124),2.4,'#adc7ff' if s.night else '#f7faff',2.7)
    if key == 'kitchen':
        s.area('Side return',(1.83,-1.62,1.29),(-.28,0,1.1),
               6 if s.night else 45, 1.65, '#ffdfb9' if s.night else '#fcfcff',1.72)
        s.area('Canopy spill',(0,-.202,1.552),(0,-.025,.93),
               6 if s.night else 1.42, 3.8, '#fff1db', .055)
    s.area('Bounce',(-.34,-3.67,2.56),(0,0,1.18),28 if s.night else (34 if key == 'kitchen' else 24),2.8,'#ffdebe' if s.night else '#fff2e4',1.45)
    led = s.glow('Downlight','#fff2d6',5.0)
    for xx in [-w*.20,w*.20]:
        s.cyl('Trim',(xx,-1.04,h-.006),.044,.012,metal)
        s.cyl('Diffuser',(xx,-1.04,h-.014),.038,.005,led)
        s.area('Pool',(xx,-1.05,h-.035),(xx,-.18,.88),21 if s.night else 5,.26,'#ffdfb7')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--scene', choices=['kitchen','vanity','lounge'],required=True)
    parser.add_argument('--light', choices=['day','night'],default='day')
    parser.add_argument('--wall',default='#e9e2d5')
    parser.add_argument('--wood',default='#996c4e')
    parser.add_argument('--floor',default='#d5ccba')
    parser.add_argument('--output',required=True)
    parser.add_argument('--width',type=int,default=1440)
    parser.add_argument('--samples',type=int,default=28)
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    for c in [args.wall,args.wood,args.floor]: rgb(c)
    dest = Path(args.output).resolve()
    if dest.exists() or dest.suffix.lower() != '.png':
        raise ValueError('Choose a new PNG path')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = min(128,max(2,args.samples))
    scene.cycles.max_bounces = 7
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = .027
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = 7
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGB'
    scene.render.use_stamp=False
    scene.world=bpy.data.worlds.new('World')
    scene.world.use_nodes=True
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.85,.88,1,1)
    scene.world.node_tree.nodes.get('Background').inputs[1].default_value=.06 if args.light=='night' else .38
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    scene.view_settings.exposure = -1.0 if args.light == 'night' else {'lounge': -1.2, 'kitchen': -1.48, 'vanity': -1.7}[args.scene]
    s=Studio(args)
    dims={'kitchen':(4.,2.85,4.,1.042,3.34,.885), 'vanity':(3.2,2.85,3.8,1.32,3.23,.9),
          'lounge':(4.8,2.8,4.25,1.05,7.19,1.61)}
    w,h,dist,z,span,aspect=dims[args.scene]
    stage(s,args.scene,w,h)
    importlib.import_module(args.scene).build(s)
    camera=bpy.data.cameras.new('Interior')
    camera.lens=dist*36/span
    camera.sensor_fit='HORIZONTAL'
    ob=bpy.data.objects.new('View',camera)
    bpy.context.collection.objects.link(ob)
    ob.location=(0,-dist,z)
    orient(ob,(0,0,z))
    scene.camera=ob
    scene.render.resolution_x=max(320,min(3200,args.width))
    scene.render.resolution_y=round(scene.render.resolution_x/aspect)
    scene.render.resolution_percentage=100
    scene.render.filepath=str(dest)
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main()
