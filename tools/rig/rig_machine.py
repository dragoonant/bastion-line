r"""Rig and animate one generated machine (Blender's Python module, bpy 4.x).

Run with the Hunyuan 2.1 venv, which has bpy:

  %USERPROFILE%\Hunyuan3D-2.1\.venv\Scripts\python.exe tools\rig\rig_machine.py <id> [--inspect] [--out <glb>]

Copied from the sibling project assembly-forge (`tools/rig/rig_machine.py`, same author) and adapted for this repo:
paths, the export frame (+X forward, HEAD_TOP units tall, as `src/scene/rigs/modelProvider.ts` expects) and the
`sockets` table (empty nodes such as `muzzle` and `nozzle_*` that ride a bone).

The meshes it rigs are made with Tencent Hunyuan3D under the Tencent Hunyuan non-commercial community licence, which
this non-commercial project satisfies (same note as the donor's NOTICE.md). Keep this note with the script.

Reads `art/models/raw/<id>/textured.glb` (git-ignored studio output) and the joint table in `tools/rig/rigs.json`.

  --inspect  only normalise and render front and side views with a grid (and the joints, if the table has them) to
             `art/models/raw/<id>/rig_*.png`, for placing joints by eye.
  default    build the skeleton, weight the mesh, key the clips and write `public/models/<id>.glb`, and update
             that chassis's entry in `public/models/manifest.json`.

Frame used for joints ("body frame"): Blender axes, the machine facing -Y, its left on +X, up +Z, the soles on z = 0,
centred between the shins, and scaled so the whole mesh (crest and weapons included) is 1.0 tall. The exported model is
rescaled so the top of the helmet (`head_top`) stands at HEAD_TOP game units, and turned so it faces +X in glTF axes
(+Y up), feet on y = 0.

Weighting is deliberately stiff, because these are armoured machines: each vertex follows its nearest bone, and blends
only with that bone's parent or child, and only inside a narrow band at the joint. Boxes in the table ("claims") hand a
region to a named bone first (a held weapon, a shield, a back unit).
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
RAW = os.path.join(REPO, 'art', 'models', 'raw')
HEAD_TOP = 4.0          # game units from the soles to the top of the helmet (scene models are about 4 units tall)
BLEND = 0.012           # width of the blend band at a joint, in body-frame units
FPS = 30

args = [a for a in sys.argv[1:]]
uid = args[0]
inspect = '--inspect' in args
out_glb = args[args.index('--out') + 1] if '--out' in args else os.path.join(REPO, 'public', 'models', uid + '.glb')
work = os.path.join(RAW, uid)
table = json.load(open(os.path.join(HERE, 'rigs.json')))
spec = table.get(uid, {})


# ---------------------------------------------------------------- load and normalise
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = FPS     # the exporter times keys by the scene rate (24 by default), so set it
src = os.path.join(work, 'textured.glb')
if inspect and not os.path.exists(src):
    src = os.path.join(work, 'shape.glb')   # joints can be placed before the paint stage has run
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in bpy.context.scene.objects:
    o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
for o in list(bpy.context.scene.objects):
    if o is not body:
        bpy.data.objects.remove(o)
body.data.transform(body.matrix_world)
body.matrix_world = Matrix.Identity(4)
body.name = uid


def verts():
    a = np.empty(len(body.data.vertices) * 3)
    body.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


def auto_yaw(v):
    """Turn so the machine faces -Y: the shins lie side by side along X, and the toes point to -Y."""
    z0, h = v[:, 2].min(), np.ptp(v[:, 2])
    shin = v[(v[:, 2] > z0 + 0.12 * h) & (v[:, 2] < z0 + 0.22 * h)][:, :2]
    c = shin - shin.mean(0)
    w, vec = np.linalg.eigh(c.T @ c)
    lateral = vec[:, 1]
    fwd = np.array([-lateral[1], lateral[0]])
    feet = v[v[:, 2] < z0 + 0.04 * h][:, :2]
    if (feet.mean(0) - shin.mean(0)) @ fwd < 0:
        fwd = -fwd
    # rotate fwd onto -Y
    return math.atan2(fwd[0], -fwd[1])


v = verts()
yaw = math.radians(spec['yaw']) if 'yaw' in spec else auto_yaw(v)
body.data.transform(Matrix.Rotation(yaw, 4, 'Z'))
v = verts()
z0, h = v[:, 2].min(), np.ptp(v[:, 2])
shin = v[(v[:, 2] > z0 + 0.12 * h) & (v[:, 2] < z0 + 0.22 * h)]
cx, cy = np.median(shin[:, 0]), np.median(shin[:, 1])
body.data.transform(Matrix.Scale(1 / h, 4) @ Matrix.Translation((-cx, -cy, -z0)))
v = verts()
print(f'{uid}: yaw {math.degrees(yaw):.0f} deg, {len(v)} vertices, x {v[:, 0].min():.2f}..{v[:, 0].max():.2f}, '
      f'y {v[:, 1].min():.2f}..{v[:, 1].max():.2f}', flush=True)


# The studio cuts the display base off without capping the cut, so the soles are open holes that show when a foot
# lifts. Put a flat plate inside each sole: the convex outline of the foot's lowest vertices, facing down, mapped to
# the darkest flat patch of the texture. (Filling the holes instead fails: the texture layout splits the mesh at every
# UV seam, so it has thousands of open edges.)
import bmesh  # noqa: E402


def outline(pts):
    """Convex hull of 2D points, counter-clockwise (monotone chain)."""
    pts = sorted(map(tuple, pts))
    def half(seq):
        h = []
        for q in seq:
            while len(h) >= 2 and (h[-1][0] - h[-2][0]) * (q[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (q[0] - h[-2][0]) <= 0:
                h.pop()
            h.append(q)
        return h[:-1]
    return half(pts) + half(reversed(pts))


def dark_uv():
    """UV of the darkest even 16 px block of the first texture (the plate's colour); the origin if there is none."""
    for img in bpy.data.images:
        w, hgt = img.size
        if w < 64 or hgt < 64:
            continue
        px = np.empty(w * hgt * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        lum = px.reshape(hgt, w, 4)[:, :, :3].mean(2)
        blocks = lum[:hgt // 16 * 16, :w // 16 * 16].reshape(hgt // 16, 16, w // 16, 16)
        score = blocks.mean((1, 3)) + 4 * blocks.std((1, 3)) + (blocks.mean((1, 3)) < 0.004) * 9   # skip unused black
        r, c = np.unravel_index(score.argmin(), score.shape)
        return ((c + 0.5) * 16 / w, (r + 0.5) * 16 / hgt)
    return (0.0, 0.0)


low = v[v[:, 2] < 0.02]
mid = np.median(v[(v[:, 2] > 0.12) & (v[:, 2] < 0.22)][:, 0]) if 'origin' not in spec else spec['origin'][0]
bm = bmesh.new()
bm.from_mesh(body.data)
uv_layer = bm.loops.layers.uv.active
plate_uv = dark_uv()
for side in (low[low[:, 0] < mid], low[low[:, 0] >= mid]):
    if len(side) < 10:
        continue
    ring = outline(np.round(side[:, :2], 4))
    corners = [bm.verts.new((x, y, 0.004)) for x, y in reversed(ring)]     # clockwise from above: the face looks down
    plate = bm.faces.new(corners)
    if uv_layer:
        for loop in plate.loops:
            loop[uv_layer].uv = plate_uv
    bmesh.ops.triangulate(bm, faces=[plate])
bm.to_mesh(body.data)
bm.free()
v = verts()

# ---------------------------------------------------------------- joints and bones
def J(name):
    p = spec['joints'][name]
    return Vector(p)


BONES = [
    # name, head joint, tail joint, parent
    ('pelvis', 'hips', 'waist', 'root'),
    ('chest', 'waist', 'neck', 'pelvis'),
    ('head', 'neck', 'head_top', 'chest'),
]
for s in 'LR':
    BONES += [
        (f'upperarm_{s}', f'shoulder_{s}', f'elbow_{s}', 'chest'),
        (f'forearm_{s}', f'elbow_{s}', f'wrist_{s}', f'upperarm_{s}'),
        (f'hand_{s}', f'wrist_{s}', f'hand_end_{s}', f'forearm_{s}'),
        (f'thigh_{s}', f'hip_{s}', f'knee_{s}', 'pelvis'),
        (f'shin_{s}', f'knee_{s}', f'ankle_{s}', f'thigh_{s}'),
        (f'foot_{s}', f'ankle_{s}', f'toe_{s}', f'shin_{s}'),
    ]


def render_views(tag, overlay=None, colours=False):
    """Orthographic front and side renders with a 0.05 grid; joints drawn on top when given."""
    from PIL import Image, ImageDraw
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'VERTEX' if colours else 'TEXTURE'
    scene.render.resolution_x = scene.render.resolution_y = 800
    cam = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    if cam.name not in scene.collection.objects:
        scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 1.3
    outs = []
    views = [('front', (0, -5, 0.5), (math.pi / 2, 0, 0)), ('side', (5, 0, 0.5), (math.pi / 2, 0, math.pi / 2))]
    if tag == 'grid':
        views.append(('top', (0, 0, 5), (0, 0, 0)))   # looking down: image right = +x, image up = +y (the back)
    for name, loc, rot in views:
        cam.location = loc
        cam.rotation_euler = rot
        path = os.path.join(work, f'rig_{tag}_{name}.png')
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        im = Image.open(path).convert('RGB')
        d = ImageDraw.Draw(im)

        def px(a, z):
            return ((a + 0.65) / 1.3 * 800, (1.15 - z) / 1.3 * 800)
        for i in range(-13, 14):
            x, _ = px(i * 0.05, 0)
            d.line([(x, 0), (x, 800)], fill=(200, 200, 255) if i % 2 else (120, 120, 255), width=1)
        for i in range(-3, 24):
            _, y = px(0, i * 0.05)
            d.line([(0, y), (800, y)], fill=(200, 200, 255) if i % 2 else (120, 120, 255), width=1)
        for i in range(-12, 13, 2):
            d.text(px(i * 0.05, 1.12), f'{i * 0.05:+.1f}', fill=(0, 0, 160))
        for i in range(0, 23, 2):
            d.text((4, px(0, i * 0.05)[1] - 6), f'{i * 0.05:.1f}', fill=(0, 0, 160))
        if overlay and name != 'top':
            ax = 0 if name == 'front' else 1
            for (_, a, b, _) in overlay:
                pa, pb = J(a), J(b)
                d.line([px(pa[ax], pa[2]), px(pb[ax], pb[2])], fill=(255, 0, 0), width=3)
            for k, p in spec['joints'].items():
                x, y = px(p[ax], p[2])
                d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(255, 255, 0), outline=(0, 0, 0))
        label = {'front': 'x (machine left +)', 'side': 'y (back +, front -)', 'top': 'x across, y up the image (back +); grid 0.0 row = y -0.5'}[name]
        d.text((200, 780), f'{uid} {name}: horizontal = {label}', fill=(0, 0, 0))
        im.save(path)
        outs.append(path)
    print('renders:', *outs, flush=True)


if inspect and 'joints' not in spec:
    render_views('grid')
    sys.exit(0)

weapons = spec.get('bones', [])  # extra bones: {name, head, tail, parent}
for w in weapons:
    spec['joints'][w['name'] + '.h'] = w['head']
    spec['joints'][w['name'] + '.t'] = w['tail']
    BONES.append((w['name'], w['name'] + '.h', w['name'] + '.t', w['parent']))

if inspect:
    render_views('joints', overlay=BONES)

arm_data = bpy.data.armatures.new('rig')
arm = bpy.data.objects.new('rig', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones
root = eb.new('root')
root.head, root.tail = (0, 0, 0), (0, 0.15, 0)
for name, a, b, parent in BONES:
    bone = eb.new(name)
    bone.head, bone.tail = J(a), J(b)
    bone.parent = eb[parent]
    bone.use_connect = False
    bone.align_roll(Vector((0, -1, 0)) if abs((J(b) - J(a)).normalized().y) < 0.9 else Vector((0, 0, 1)))
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- stiff weights
v = verts()
names = [b[0] for b in BONES]
heads = np.array([list(J(b[1])) for b in BONES])
tails = np.array([list(J(b[2])) for b in BONES])
seg = tails - heads
t = np.clip(np.einsum('vbk,bk->vb', v[:, None, :] - heads[None], seg) / np.maximum((seg * seg).sum(1), 1e-9), 0, 1)
closest = heads[None] + t[..., None] * seg[None]
dist = np.linalg.norm(v[:, None, :] - closest, axis=2)
weights = np.zeros_like(dist)
parent_of = {b[0]: b[3] for b in BONES}


def below(top_bone):
    """Indices of a bone and everything parented under it."""
    got = {top_bone}
    grew = True
    while grew:
        grew = False
        for n in names:
            if n not in got and parent_of[n] in got:
                got.add(n)
                grew = True
    return [names.index(n) for n in got]


# arm_gap: the daylight between each arm and the body, as a line per side (x at height `top`, x at height `bottom`,
# extended below). Under `top`, a vertex on the body side can never follow an arm bone and a vertex on the arm side
# can never follow a body or leg bone, however close that bone is. Without it hip armour follows the forearms.
gap = spec.get('arm_gap')
if gap:
    arm_bones = below('upperarm_R') + below('upperarm_L')
    body_bones = [i for i in range(len(names)) if i not in arm_bones]
    f = (gap['top'] - v[:, 2]) / (gap['top'] - gap['bottom'])
    x_r = gap['R'][0] + f * (gap['R'][1] - gap['R'][0])
    x_l = gap['L'][0] + f * (gap['L'][1] - gap['L'][0])
    under = (v[:, 2] < gap['top']) & (v[:, 2] > gap.get('stop', -1.0))   # 'stop': height under the hands where the rule ends
    inside = under & (v[:, 0] > x_r) & (v[:, 0] < x_l)
    dist[np.ix_(inside, arm_bones)] = 1e9
    dist[np.ix_(under & ~inside, body_bones)] = 1e9
nearest = dist.argmin(1)
claimed = np.full(len(v), -1)
for c in spec.get('claims', []):
    lo, hi = np.array(c['box'][0]), np.array(c['box'][1])
    inside = np.all((v >= lo) & (v <= hi), axis=1) & (claimed < 0)
    claimed[inside] = names.index(c['bone'])
for i in range(len(v)):
    if claimed[i] >= 0:
        weights[i, claimed[i]] = 1
        continue
    n = nearest[i]
    weights[i, n] = 1
    for j, other in enumerate(names):
        if j == n or not (parent_of[names[n]] == other or parent_of[other] == names[n]):
            continue
        gap = dist[i, j] - dist[i, n]
        if gap < 3 * BLEND:
            weights[i, j] = math.exp(-gap / BLEND)
weights /= weights.sum(1, keepdims=True)
for j, name in enumerate(names):
    vg = body.vertex_groups.new(name=name)
    for i in np.nonzero(weights[:, j] > 0.01)[0]:
        vg.add([int(i)], float(weights[i, j]), 'REPLACE')
# report triangles whose corners follow bones that are not parent and child: they stretch into slivers when posed
main_bone = weights.argmax(1)
pv = np.zeros((len(v), 3))
pv[:] = v
bad = {}
for poly in body.data.polygons:
    bs = {int(main_bone[i]) for i in poly.vertices}
    for a in bs:
        for b in bs:
            if a < b and parent_of[names[a]] != names[b] and parent_of[names[b]] != names[a]:
                bad.setdefault((names[a], names[b]), []).append(pv[list(poly.vertices)].mean(0))
for (a, b), cs in sorted(bad.items(), key=lambda kv: -len(kv[1])):
    cs = np.array(cs)
    print(f'spanning {a} / {b}: {len(cs)} triangles, x {cs[:, 0].min():+.2f}..{cs[:, 0].max():+.2f} '
          f'y {cs[:, 1].min():+.2f}..{cs[:, 1].max():+.2f} z {cs[:, 2].min():.2f}..{cs[:, 2].max():.2f}', flush=True)
# 'cut': [[bone, bone], ...] removes the triangles that span those two bones (limbs the shape stage fused together,
# e.g. a claw tip welded to a thigh). It leaves a small hole instead of a sliver that stretches across the pose.
cut = {frozenset(p) for p in spec.get('cut', [])}
if cut:
    import bmesh
    doomed = [poly.index for poly in body.data.polygons
              if any(frozenset((names[a], names[b])) in cut
                     for a in {int(main_bone[i]) for i in poly.vertices}
                     for b in {int(main_bone[i]) for i in poly.vertices} if a != b)]
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in doomed], context='FACES_ONLY')
    bm.to_mesh(body.data)
    bm.free()
    print(f'cut: removed {len(doomed)} spanning triangles', flush=True)
body.parent = arm
mod = body.modifiers.new('rig', 'ARMATURE')
mod.object = arm

if inspect:
    # colour each vertex by its main bone, for checking the split
    fixed = {'pelvis': (1, .55, 0), 'chest': (.9, .1, .1), 'head': (1, 1, .2),
             'upperarm_L': (.2, .8, .2), 'forearm_L': (.1, .3, .9), 'hand_L': (.2, .9, .9),
             'upperarm_R': (.1, .45, .1), 'forearm_R': (.05, .1, .45), 'hand_R': (.1, .5, .5),
             'thigh_L': (.7, .3, .9), 'shin_L': (1, .5, .7), 'foot_L': (1, 1, 1),
             'thigh_R': (.35, .1, .5), 'shin_R': (.55, .25, .35), 'foot_R': (.5, .5, .5)}
    pal = np.array([fixed.get(n, (.05, .05, .05)) for n in names])   # extra bones (weapons) are black
    ca = body.data.color_attributes.new('bone', 'FLOAT_COLOR', 'POINT')
    main = weights.argmax(1)
    cols = np.concatenate([pal[main], np.ones((len(v), 1))], axis=1)
    ca.data.foreach_set('color', cols.ravel())
    body.data.color_attributes.active_color = ca
    render_views('weights', colours=True)
    body.data.color_attributes.remove(ca)


# ---------------------------------------------------------------- clips
pose = arm.pose.bones
REST = {b.name: b.matrix_local.to_3x3() for b in arm_data.bones}
for pb in pose:
    pb.rotation_mode = 'QUATERNION'

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
SIDE = {'L': 1, 'R': -1}


def rot(bone, pitch=0.0, roll=0.0, yaw=0.0):
    """A local rotation from armature-space angles in degrees: pitch about +X (positive leans an upward bone forward
    and swings a downward bone back), roll about -Y (positive tips the top to the machine's left), yaw about +Z."""
    inv = REST[bone].inverted()
    q = Quaternion()
    for axis, deg in ((X, pitch), (-Y, roll), (Z, yaw)):
        if deg:
            q = Quaternion((inv @ axis).normalized(), math.radians(deg)) @ q
    return q


FLOOR_TOL = 0.015       # how far below the floor an arm or held weapon may dip before the elbow is bent to clear it
BONE_REST_INV = {b.name: b.matrix_local.inverted() for b in arm_data.bones}
V_H = np.concatenate([v, np.ones((len(v), 1))], axis=1)
MAIN_BONE = weights.argmax(1)


ARM_VERTS = {s: np.nonzero(np.isin(MAIN_BONE, below(f'upperarm_{s}')))[0] for s in 'LR'}


BONE_REST = {b.name: b.matrix_local.copy() for b in arm_data.bones}


def set_pose(pose_map, root_z, root_y):
    """Write a pose to the pose bones. No depsgraph update here: an update re-evaluates the action being built and
    throws away the values of its first key."""
    for pb in pose:
        pb.rotation_quaternion = pose_map.get(pb.name, Quaternion())
    pose['root'].location = (0, 0, 0)
    # pelvis location is in its own local frame; express a world drop/shift through its rest matrix
    pose['pelvis'].location = REST['pelvis'].inverted() @ Vector((0, root_y, root_z))


def skin_matrices():
    """Armature-space skinning matrix of every bone for the pose bones' current values (forward kinematics by hand)."""
    world = {'root': BONE_REST['root']}
    out = {}
    for n in names:     # parents come before children in BONES
        par = parent_of[n]
        local = Matrix.Translation(pose[n].location) @ pose[n].rotation_quaternion.to_matrix().to_4x4()
        world[n] = world[par] @ BONE_REST[par].inverted() @ BONE_REST[n] @ local
        out[n] = np.array(world[n] @ BONE_REST_INV[n])
    return out


def low_point(side):
    """Lowest z of one arm's vertices (weapon included) in the current pose, by linear blend skinning."""
    idx = ARM_VERTS[side]
    if not len(idx):
        return 0.0
    mats = skin_matrices()
    out = np.zeros(len(idx))
    for j, n in enumerate(names):
        w = weights[idx, j]
        if w.any():
            out += w * (V_H[idx] @ mats[n][2])
    return float(out.min())


def key(frame, pose_map, root_z=0.0, root_y=0.0, clear=True):
    pose_map = dict(pose_map)
    set_pose(pose_map, root_z, root_y)
    for s in 'LR' if clear else '':     # bend the elbow until the arm and what it holds are clear of the floor
        before = low_point(s)
        steps = 0
        while low_point(s) < -FLOOR_TOL and steps < 8:
            steps += 1
            pose_map[f'forearm_{s}'] = rot(f'forearm_{s}', pitch=-12) @ pose_map.get(f'forearm_{s}', Quaternion())
            set_pose(pose_map, root_z, root_y)
        if steps:
            print(f'  floor: {CURRENT[0]} frame {frame}, arm {s}: lowest point {before:+.3f} -> {low_point(s):+.3f} '
                  f'after bending the elbow {12 * steps} degrees', flush=True)
    for pb in pose:
        pb.keyframe_insert('rotation_quaternion', frame=frame)
    pose['pelvis'].keyframe_insert('location', frame=frame)


CURRENT = ['']
CLIPS = []      # (name, seconds, loop) for the manifest


def clip(name, frames, loop, clear=True):
    CURRENT[0] = name
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    for f, pm, *rest in frames:
        key(f, pm, *rest, clear=clear)
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
    track = arm.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, int(frames[0][0]), act)
    arm.animation_data.action = None
    CLIPS.append((name, round(frames[-1][0] / FPS, 3), loop))
    return act


main = spec.get('main_hand', 'R')
off = 'L' if main == 'R' else 'R'
shot_hand = spec.get('shot_hand', main)   # the arm that aims a ranged weapon (or thrusts, for shot 'thrust')
shot = spec.get('shot', 'arm')     # 'arm': raise the weapon arm to aim; 'mount': a shoulder or hip weapon, the torso
#                                    braces and recoils; 'thrust': no gun, a fast forward stab with shot_hand
melee = spec.get('melee', 'swing')  # 'swing': cock the arm back and cut forward; 'thrust': draw back and lunge
guard_hand = spec.get('guard_hand', 'L')

# idle: a slow breath and a small look around (2 s loop)
clip('idle', [
    (1, {'chest': rot('chest', pitch=0), 'head': rot('head', yaw=0)}),
    (30, {'chest': rot('chest', pitch=2), 'head': rot('head', yaw=6),
          'upperarm_L': rot('upperarm_L', roll=1.5), 'upperarm_R': rot('upperarm_R', roll=-1.5)}, -0.004),
    (60, {'chest': rot('chest', pitch=0), 'head': rot('head', yaw=0)}),
], True)


def stride(s_fwd):
    """One walking key: s_fwd = +1 with the left leg forward."""
    m = {}
    for s in 'LR':
        a = s_fwd if s == 'L' else -s_fwd
        m[f'thigh_{s}'] = rot(f'thigh_{s}', pitch=-24 * a)
        m[f'shin_{s}'] = rot(f'shin_{s}', pitch=6 if a > 0 else 22)
        m[f'foot_{s}'] = rot(f'foot_{s}', pitch=8 * a)
        m[f'upperarm_{s}'] = rot(f'upperarm_{s}', pitch=(14 if s == off else 6) * a)
    m['pelvis'] = rot('pelvis', yaw=6 * s_fwd)
    m['chest'] = rot('chest', yaw=-8 * s_fwd, pitch=4)
    return m


def passing(s_up):
    m = {}
    for s in 'LR':
        lift = s == s_up
        m[f'thigh_{s}'] = rot(f'thigh_{s}', pitch=-10 if lift else 4)
        m[f'shin_{s}'] = rot(f'shin_{s}', pitch=40 if lift else 4)
    m['chest'] = rot('chest', pitch=4)
    return m


# walk: one stride cycle (0.8 s loop)
clip('walk', [
    (1, stride(1), -0.012), (7, passing('R'), 0.004), (13, stride(-1), -0.012), (19, passing('L'), 0.004), (25, stride(1), -0.012),
], True)


def crouch(depth):
    m = {}
    for s in 'LR':
        m[f'thigh_{s}'] = rot(f'thigh_{s}', pitch=-30 * depth)
        m[f'shin_{s}'] = rot(f'shin_{s}', pitch=55 * depth)
        m[f'foot_{s}'] = rot(f'foot_{s}', pitch=-25 * depth)
        m[f'upperarm_{s}'] = rot(f'upperarm_{s}', pitch=12 * depth)
    m['chest'] = rot('chest', pitch=12 * depth)
    return m


def tuck():
    m = {}
    for s in 'LR':
        m[f'thigh_{s}'] = rot(f'thigh_{s}', pitch=-40)
        m[f'shin_{s}'] = rot(f'shin_{s}', pitch=60)
        m[f'foot_{s}'] = rot(f'foot_{s}', pitch=15)
        m[f'upperarm_{s}'] = rot(f'upperarm_{s}', pitch=-20, roll=18 * SIDE[s])
    m['chest'] = rot('chest', pitch=-4)
    return m


# jump: crouch, spring, tuck, land (1 s, once). The game moves the machine through the air; the clip only poses it.
clip('jump', [
    (1, {}), (6, crouch(1), -0.09), (10, {k: rot(k, pitch=-8) if k.startswith('thigh') else Quaternion() for k in names}, 0.0),
    (16, tuck()), (24, tuck()), (27, crouch(0.8), -0.07), (31, {}),
], False)

# fly: lean into a boost with the legs trailing and the arms swept back, so held weapons trail too (0.6 s loop)
fly = {}
for s in 'LR':
    fly[f'thigh_{s}'] = rot(f'thigh_{s}', pitch=14)
    fly[f'shin_{s}'] = rot(f'shin_{s}', pitch=32)
    fly[f'foot_{s}'] = rot(f'foot_{s}', pitch=30)
    fly[f'upperarm_{s}'] = rot(f'upperarm_{s}', pitch=spec.get('fly_sweep', 42), roll=-12 * SIDE[s])
    fly[f'forearm_{s}'] = rot(f'forearm_{s}', pitch=-14)
fly['pelvis'] = rot('pelvis', pitch=28)
fly['chest'] = rot('chest', pitch=10)
fly['head'] = rot('head', pitch=-32)
fly2 = dict(fly)
fly2['chest'] = rot('chest', pitch=13)
fly2['thigh_L'] = rot('thigh_L', pitch=20)
fly2['thigh_R'] = rot('thigh_R', pitch=10)
clip('fly', [(1, fly, 0.02), (10, fly2, 0.035), (19, fly, 0.02)], True, clear=False)    # airborne: no floor


def swing_poses(hand):
    """Cock the arm back under the shoulder armour and turn the chest away, then cut forward across the body."""
    other = 'L' if hand == 'R' else 'R'
    up = {f'upperarm_{hand}': rot(f'upperarm_{hand}', pitch=spec.get('windup', 40), roll=-16 * SIDE[hand]),
          f'forearm_{hand}': rot(f'forearm_{hand}', pitch=-55),
          'chest': rot('chest', yaw=32 * SIDE[hand], pitch=-6),
          f'thigh_{other}': rot(f'thigh_{other}', pitch=-18), f'shin_{other}': rot(f'shin_{other}', pitch=10)}
    hit = {f'upperarm_{hand}': rot(f'upperarm_{hand}', pitch=-spec.get('melee_lift', 70)),
           f'forearm_{hand}': rot(f'forearm_{hand}', pitch=-12),
           'chest': rot('chest', yaw=-28 * SIDE[hand], pitch=14),
           f'thigh_{other}': rot(f'thigh_{other}', pitch=-30), f'shin_{other}': rot(f'shin_{other}', pitch=20),
           f'thigh_{hand}': rot(f'thigh_{hand}', pitch=12)}
    return up, hit


def thrust_poses(hand, lift):
    """Draw the arm back, then drive it straight forward with a step: a stab, a punch, a drill or lance lunge."""
    other = 'L' if hand == 'R' else 'R'
    up = {f'upperarm_{hand}': rot(f'upperarm_{hand}', pitch=32),
          f'forearm_{hand}': rot(f'forearm_{hand}', pitch=-40),
          'chest': rot('chest', yaw=26 * SIDE[hand], pitch=-4),
          f'thigh_{other}': rot(f'thigh_{other}', pitch=-10)}
    hit = {f'upperarm_{hand}': rot(f'upperarm_{hand}', pitch=-lift),
           f'forearm_{hand}': rot(f'forearm_{hand}', pitch=-6),
           'chest': rot('chest', yaw=-24 * SIDE[hand], pitch=16),
           f'thigh_{other}': rot(f'thigh_{other}', pitch=-32), f'shin_{other}': rot(f'shin_{other}', pitch=22),
           f'thigh_{hand}': rot(f'thigh_{hand}', pitch=14)}
    return up, hit


# melee: wind up, strike, recover (0.9 s, once)
if melee == 'thrust':
    up, hitm = thrust_poses(main, spec.get('melee_lift', 60))
    clip('melee', [(1, {}), (9, up, -0.01, 0.02), (14, hitm, -0.035, -0.06), (20, hitm, -0.035, -0.06), (27, {})], False)
else:
    up, hitm = swing_poses(main)
    clip('melee', [(1, {}), (9, up, -0.01), (14, hitm, -0.04), (20, hitm, -0.04), (27, {})], False)

# shoot: aim, fire with recoil, lower (0.7 s, once)
if shot == 'arm':
    lift = spec.get('aim_lift', 80)     # degrees the weapon arm swings forward to aim
    aim = {f'upperarm_{shot_hand}': rot(f'upperarm_{shot_hand}', pitch=-lift, roll=-12 * SIDE[shot_hand]),
           f'forearm_{shot_hand}': rot(f'forearm_{shot_hand}', pitch=-5),
           'chest': rot('chest', yaw=12 * SIDE[shot_hand])}
    kick = dict(aim)
    # the chest rocks back 5 degrees with the shot; the arm gives a little so the barrel stays near level
    kick[f'upperarm_{shot_hand}'] = rot(f'upperarm_{shot_hand}', pitch=-lift + spec.get('kick_dip', 3), roll=-12 * SIDE[shot_hand])
    kick['chest'] = rot('chest', yaw=12 * SIDE[shot_hand], pitch=-5)
    clip('shoot', [(1, {}), (7, aim), (10, kick, 0, 0.02), (14, aim), (21, {})], False)
elif shot == 'mount':
    aim = {'chest': rot('chest', pitch=-4), 'thigh_L': rot('thigh_L', pitch=-10), 'thigh_R': rot('thigh_R', pitch=6),
           'shin_L': rot('shin_L', pitch=10)}
    kick = dict(aim)
    kick['chest'] = rot('chest', pitch=-14)
    kick['head'] = rot('head', pitch=8)
    clip('shoot', [(1, {}), (7, aim), (10, kick, -0.01, 0.03), (14, aim), (21, {})], False)
elif shot == 'check':
    # shoulder check, for a machine with no ranged weapon: turn the shot-hand shoulder forward, drop and drive in
    k = SIDE[shot_hand]
    other = 'L' if shot_hand == 'R' else 'R'
    load = {'chest': rot('chest', yaw=20 * k, pitch=-4), f'upperarm_{shot_hand}': rot(f'upperarm_{shot_hand}', pitch=14),
            f'forearm_{shot_hand}': rot(f'forearm_{shot_hand}', pitch=-50), f'thigh_{other}': rot(f'thigh_{other}', pitch=-8)}
    ram = {'chest': rot('chest', yaw=-38 * k, pitch=20), 'head': rot('head', pitch=-10),
           f'upperarm_{shot_hand}': rot(f'upperarm_{shot_hand}', pitch=10, roll=8 * k),
           f'forearm_{shot_hand}': rot(f'forearm_{shot_hand}', pitch=-70),
           f'upperarm_{other}': rot(f'upperarm_{other}', pitch=30),
           f'thigh_{shot_hand}': rot(f'thigh_{shot_hand}', pitch=-34), f'shin_{shot_hand}': rot(f'shin_{shot_hand}', pitch=24),
           f'thigh_{other}': rot(f'thigh_{other}', pitch=16)}
    clip('shoot', [(1, {}), (6, load, -0.02, 0.02), (10, ram, -0.04, -0.07), (14, ram, -0.04, -0.07), (21, {})], False)
else:
    up, stab = thrust_poses(shot_hand, spec.get('shot_lift', spec.get('melee_lift', 60)))
    clip('shoot', [(1, {}), (6, up, -0.01, 0.015), (10, stab, -0.03, -0.045), (14, stab, -0.03, -0.045), (21, {})], False)

# hit: knocked back and recover (0.45 s, once)
clip('hit', [(1, {}), (4, {'chest': rot('chest', pitch=-12, roll=6), 'head': rot('head', pitch=6),
                           'upperarm_L': rot('upperarm_L', pitch=20), 'upperarm_R': rot('upperarm_R', pitch=20)}, 0, 0.03),
             (14, {})], False)

# guard: bring the guard arm (a shield, or a forearm block) up in front of the chest, brace, lower (0.87 s, once;
# the game can hold it between 0.2 s and 0.6 s)
g = guard_hand
block = dict(crouch(0.25))
block[f'upperarm_{g}'] = rot(f'upperarm_{g}', pitch=-spec.get('guard_lift', 50), roll=spec.get('guard_roll', 14) * SIDE[g])
block[f'forearm_{g}'] = rot(f'forearm_{g}', pitch=-spec.get('guard_bend', 55))
guard_yaw = spec.get('guard_yaw', 16)   # chest turn that brings the guard shoulder forward; a big shield wants more
block['chest'] = rot('chest', yaw=-guard_yaw * SIDE[g], pitch=6)
block['head'] = rot('head', pitch=6)
brace = dict(block)
brace['chest'] = rot('chest', yaw=-guard_yaw * SIDE[g], pitch=1)
clip('guard', [(1, {}), (6, block, -0.02), (10, brace, -0.02, 0.02), (18, block, -0.02), (26, {})], False)

# destroyed: the knees go, the body slumps forward (1.2 s, once; the game topples the whole machine)
slump = {'chest': rot('chest', pitch=30, roll=10), 'head': rot('head', pitch=25, roll=12)}
for s in 'LR':
    slump[f'thigh_{s}'] = rot(f'thigh_{s}', pitch=-45)
    slump[f'shin_{s}'] = rot(f'shin_{s}', pitch=80)
    slump[f'foot_{s}'] = rot(f'foot_{s}', pitch=-30)
    slump[f'upperarm_{s}'] = rot(f'upperarm_{s}', pitch=8, roll=-12 * SIDE[s])
    slump[f'forearm_{s}'] = rot(f'forearm_{s}', pitch=-30)
clip('destroyed', [(1, {}), (12, crouch(0.6), -0.06), (30, slump, -0.2), (36, slump, -0.2)], False)

if inspect:
    # pose tests: render the key poses
    for name, frame in (('walk', 1), ('jump', 16), ('fly', 1), ('melee', 9), ('melee', 14), ('shoot', 10), ('guard', 6), ('destroyed', 36)):
        arm.animation_data.action = bpy.data.actions[name]
        for tr in arm.animation_data.nla_tracks:
            tr.mute = True
        bpy.context.scene.frame_set(frame)
        render_views(f'pose_{name}{frame}')
    sys.exit(0)

# ---------------------------------------------------------------- export at game scale
k = HEAD_TOP / spec['joints']['head_top'][2]
arm.scale = (k, k, k)
arm.rotation_euler = (0, 0, math.pi / 2)     # body frame faces -Y; after this it faces Blender +X = glTF +X
ox, oy = spec.get('origin', (0.0, 0.0))      # body-frame point between the feet that becomes the model origin
arm.location = (k * oy, -k * ox, 0)
for pb in pose:                              # back to the rest pose before sockets are placed
    pb.rotation_quaternion = Quaternion()
    pb.location = (0, 0, 0)
bpy.context.view_layer.update()
# sockets: empty nodes that ride a bone (the scene reads `muzzle` and `nozzle_*` by name)
for sname, sk in spec.get('sockets', {}).items():
    e = bpy.data.objects.new(sname, None)
    bpy.context.scene.collection.objects.link(e)
    e.parent = arm
    e.parent_type = 'BONE'
    e.parent_bone = sk['bone']
    bpy.context.view_layer.update()
    e.matrix_world = arm.matrix_world @ Matrix.Translation(Vector(sk['pos']))
for m in body.data.materials:
    if m and m.use_nodes:
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        if bsdf:
            bsdf.inputs['Metallic'].default_value = 0.0
            bsdf.inputs['Roughness'].default_value = 0.5
# Texture retouch, from the table:  "retouch": {"dehighlight": 0.42, "regreen": ["shield_L"]}
#   dehighlight: the paint stage bakes cool white glare into the map; texels brighter than this and not warm (bone and
#                brass are warm) are repainted in the map's own median armour colour, keeping a little of their shading.
#   regreen:     on triangles carried by these bones, dark warm texels (a brown the paint stage invented for a face
#                the concept never showed) take the armour colour too; bright warm texels (bone trim) are kept.
if spec.get('retouch'):
    from PIL import Image as _PIm, ImageDraw as _PDraw
    rt = spec['retouch']
    img = next(i for i in bpy.data.images if i.size[0] >= 64)
    w, hgt = img.size
    px = np.empty(w * hgt * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(hgt, w, 4)
    rgb = px[:, :, :3]
    lum = rgb.mean(2)
    warm = rgb[:, :, 0] - rgb[:, :, 2]
    armour = (rgb[:, :, 1] > rgb[:, :, 0]) & (lum > 0.12) & (lum < 0.4)
    base = np.median(rgb[armour], axis=0)
    done = {}
    if rt.get('dehighlight'):
        th = rt['dehighlight']
        m = (lum > th) & (warm < 0.05)
        soft = np.clip((lum - th) / 0.08, 0, 1)[m][:, None]
        shade = (0.95 + 0.5 * np.clip(lum[m] - th, 0, 0.5))[:, None]
        rgb[m] = rgb[m] * (1 - soft) + base[None] * shade * soft
        done['dehighlight'] = int(m.sum())
    if rt.get('regreen'):
        me_ = body.data
        gi = {body.vertex_groups[n].index for n in rt['regreen']}
        top = np.array([max(vv.groups, key=lambda g: g.weight).group if vv.groups else -1 for vv in me_.vertices])
        uvl = me_.uv_layers.active.data
        mask = _PIm.new('L', (w, hgt), 0)
        dr = _PDraw.Draw(mask)
        for poly in me_.polygons:
            if all(top[vi] in gi for vi in poly.vertices):
                dr.polygon([(uvl[li].uv[0] * w, uvl[li].uv[1] * hgt) for li in poly.loop_indices], fill=255, outline=255)
        m = (np.asarray(mask) > 0) & (warm > 0.02) & (lum < 0.4) & (lum > 0.02)
        rgb[m] = base[None] * (lum[m] / base.mean())[:, None] * 1.25
        done['regreen'] = int(m.sum())
    px[:, :, :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = os.path.join(work, 'retouched.png')
    img.file_format = 'PNG'
    img.save()
    if img.packed_file:                      # the exporter would write the studio's packed original otherwise
        img.unpack(method='REMOVE')
    img.reload()
    print(f'retouch: {done}, armour colour {np.round(base, 3).tolist()}', flush=True)
# the studio's mesh carries the path of a temporary file in its custom properties: never export it (privacy)
for holder in (body, body.data):
    for prop in list(holder.keys()):
        del holder[prop]
for tr in arm.animation_data.nla_tracks:
    tr.mute = False
bpy.context.scene.frame_set(1)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath=out_glb, export_format='GLB', use_selection=True, export_animations=True,
    export_animation_mode='NLA_TRACKS', export_skins=True, export_def_bones=False, export_extras=False,
    export_apply=False, export_image_format='JPEG', export_jpeg_quality=88, export_optimize_animation_size=True)
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True   # no __pycache__ in the repo (it would hold a local path)
import pack_glb  # noqa: E402
pack_glb.pack(out_glb)
_raw = open(out_glb, 'rb').read().lower()
assert b'users' not in _raw and os.path.expanduser('~').lower().encode() not in _raw, 'a local path leaked into the GLB'
# manifest: what the game needs to load this model without hard-coding (one entry per chassis, others kept)
if out_glb == os.path.join(REPO, 'public', 'models', uid + '.glb'):
    mpath = os.path.join(REPO, 'public', 'models', 'manifest.json')
    manifest = json.load(open(mpath, encoding='utf-8')) if os.path.exists(mpath) else {}
    manifest.setdefault('models', {})
    manifest['about'] = ('Rigged machine models. Units are scene units; `height` is the top of the helmet and '
                         '`topHeight` the highest point (crest, antenna or shoulder weapon). Clip durations in seconds. '
                         'Copy a skinned model with SkeletonUtils.clone.')
    manifest['models'][uid] = {
        'file': uid + '.glb',
        'forward': '+X', 'up': '+Y', 'origin': 'between the feet, on the floor',
        'height': HEAD_TOP, 'topHeight': round(float(v[:, 2].max()) * k, 2),
        'clips': [{'name': n, 'duration': d, 'loop': lp} for n, d, lp in CLIPS],
        'sockets': sorted(spec.get('sockets', {})),
        'bones': ['root'] + names,
        'mainHand': main, 'shotHand': shot_hand, 'guardHand': guard_hand, 'shoot': shot, 'melee': melee,
        'closeupSide': {'L': 'left', 'R': 'right'}[spec.get('closeup_side', shot_hand if shot in ('arm', 'thrust') else main)],
        'notes': spec.get('notes', ''),
        'bytes': os.path.getsize(out_glb),
    }
    manifest['models'] = dict(sorted(manifest['models'].items()))
    with open(mpath, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(manifest, f, indent=1)
        f.write('\n')
arm.scale = (1, 1, 1)
arm.rotation_euler = (0, 0, 0)
arm.location = (0, 0, 0)
print(f'{uid}: wrote {out_glb} ({os.path.getsize(out_glb) / 1e6:.2f} MB)', flush=True)
