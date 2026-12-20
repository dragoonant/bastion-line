r"""Contact sheet of the packed structure GLBs, rendered from the files the game will load (bpy 4.x).

  %USERPROFILE%\Hunyuan3D-2.1\.venv\Scripts\python.exe tools\models\structures\sheet.py [<id> ...]

Per structure, one row: four turnaround views (front-right, back-right, back-left, front-left; sockets drawn as
dots: red = muzzles, green = other sockets), the damaged texture, and the collapse set pulled apart (hull chunks,
turrets, gear). Writes `art/models/raw/structures/<id>/row.png` for each and, with no ids given, the whole sheet to
`docs/status/models/structures-turnaround.png`.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
OUT = os.path.join(REPO, 'public', 'models', 'structures')
RAW = os.path.join(REPO, 'art', 'models', 'raw', 'structures')
manifest = json.load(open(os.path.join(OUT, 'manifest.json'), encoding='utf-8'))['structures']
ids = [a for a in sys.argv[1:] if not a.startswith('-')] or sorted(manifest, key=lambda s: (s.split('-')[1], s))
CW, CH = 640, 460


def shot(path, ang, size, zc, elev=0.5):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Standard'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'TEXTURE'
    scene.display.shading.show_backface_culling = False
    scene.render.resolution_x, scene.render.resolution_y = CW, CH
    cam = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    if cam.name not in scene.collection.objects:
        scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_end = 3000
    cam.data.lens = 60
    a = math.radians(ang)
    dist = size * 1.55
    # glTF import: model +X stays +X, model +Z becomes Blender -Y
    loc = Vector((math.cos(a) * dist, -math.sin(a) * dist, zc + dist * elev))
    cam.location = loc
    cam.rotation_euler = (Vector((0, 0, zc)) - loc).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return Image.open(path).convert('RGB')


rows = []
for uid in ids:
    man = manifest[uid]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, man['file']))
    objs = {o.name: o for o in bpy.context.scene.objects}
    size = 0.8 * math.sqrt(man['size']['x'] ** 2 + man['size']['z'] ** 2 + (1.5 * man['size']['y']) ** 2)
    zc = man['size']['y'] * 0.45
    work = os.path.join(RAW, uid)
    os.makedirs(work, exist_ok=True)
    # socket dots
    dots = []
    for name, o in objs.items():
        if o.type != 'EMPTY' or name in (uid, 'hull'):
            continue
        bpy.ops.mesh.primitive_ico_sphere_add(radius=size * 0.008, location=o.matrix_world.translation)
        dot = bpy.context.active_object
        m = bpy.data.materials.new('dot')
        m.diffuse_color = (1, 0.05, 0.05, 1) if name.startswith('muzzle') else (0.1, 1, 0.2, 1)
        dot.data.materials.append(m)
        dots.append(dot)
    cells = [shot(os.path.join(work, f'turn{i}.png'), ang, size, zc) for i, ang in enumerate((35, 145, 215, 325))]
    for dot in dots:
        bpy.data.objects.remove(dot)
    # damaged texture on the same UVs
    dimg = bpy.data.images.load(os.path.join(OUT, man['damagedTexture']))
    for mat in bpy.data.materials:
        if mat.use_nodes:
            for n in mat.node_tree.nodes:
                if n.type == 'TEX_IMAGE':
                    n.image = dimg
    cells.append(shot(os.path.join(work, 'damaged.png'), 35, size, zc))
    # collapse set pulled apart
    for name, o in objs.items():
        if o.type != 'MESH':
            continue
        w = o.matrix_world.translation.copy()
        if name.startswith('piece_'):
            push = Vector((w.x, w.y, 0)) * 0.55 + Vector((0, 0, w.z * 0.25))
        elif name.startswith('turret_'):
            push = Vector((w.x * 0.3, w.y * 0.3, man['size']['y'] * 0.7))
        else:
            push = Vector((0, 0, -man['size']['y'] * 0.0)) + Vector((w.x, w.y, 0)) * 0.9 + Vector((0, size * 0.0, 0))
        o.matrix_world.translation = w + push
    bpy.context.view_layer.update()
    cells.append(shot(os.path.join(work, 'apart.png'), 35, size * 1.6, zc * 1.6))
    row = Image.new('RGB', (CW * len(cells), CH + 22), (20, 22, 28))
    d = ImageDraw.Draw(row)
    d.text((6, 5), f"{uid}   {man['bytes'] / 1e6:.2f} MB   {man['triangles']} triangles   {man['size']['x']} x {man['size']['y']} x {man['size']['z']} "
                   f"(x, height, z)   {len(man['pieces'])} chunks, {len(man['turrets'])} turrets"
                   f"{', gear' if 'gear' in man else ''}   |   views 35, 145, 215, 325 deg, damaged texture, collapse set", fill=(230, 230, 230))
    for i, c in enumerate(cells):
        row.paste(c, (i * CW, 22))
    row.save(os.path.join(work, 'row.png'))
    rows.append(row)
    print('row', uid, flush=True)
if len(sys.argv) == 1:
    sheet = Image.new('RGB', (rows[0].width, sum(r.height for r in rows)))
    y = 0
    for r in rows:
        sheet.paste(r, (0, y))
        y += r.height
    sheet = sheet.resize((sheet.width * 3 // 4, sheet.height * 3 // 4), Image.LANCZOS)
    dest = os.path.join(REPO, 'docs', 'status', 'models', 'structures-turnaround.png')
    sheet.save(dest)
    print('wrote', dest, sheet.size)
