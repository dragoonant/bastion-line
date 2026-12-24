r"""Turn one generated structure mesh (Bastion or Carrier) into a game GLB (Blender's Python module, bpy 4.x).

  %USERPROFILE%\Hunyuan3D-2.1\.venv\Scripts\python.exe tools\models\structures\build_structure.py <id> [--inspect]

Reads `art/models/raw/structures/<id>/textured.glb` (git-ignored studio output) and `structures.json` beside this
script. The meshes are made with Tencent Hunyuan3D under the Tencent Hunyuan non-commercial community licence, which
this non-commercial project satisfies (same note as `tools/rig/rig_machine.py`). Keep this note with the script.

Work frame ("build frame", what every number in structures.json uses): Blender axes, scene units, +X toward the
field (the structure's front), +Z up, +Y is the structure's right-hand side seen from the field (glTF -Z). The mesh is
turned by `yaw`, scaled so its longest horizontal extent is `length` (or less, when `max_depth` caps the X extent),
centred on x/y, lowest point on z = 0. Exported glTF axes: +X forward, +Y up, so build (x, y, z) -> glTF (x, z, -y).

  --inspect  normalise only and render top / front / side views with a unit grid to
             `art/models/raw/structures/<id>/inspect_*.png`, for reading turret, muzzle and cut positions.
  default    split the mesh into nodes, add sockets, write `public/models/structures/<id>.glb`, the damaged texture
             `<id>-damaged.jpg` and the entry in `public/models/structures/manifest.json`.

Nodes written (all children of the root `<id>`):
  hull          empty; its children `piece_0..n` are the hull broken into chunks. Together they are the whole hull:
                leave them in place for the intact model, scatter them for the collapse.
  turret_<n>    one mesh per turret, origin at the middle of its base ring, with child empties `muzzle_<n>[_<k>]`.
                Yaw it about its own +Y. `rest yaw` in the manifest says where its barrels point at rest.
  gear          tracks or leg cradle (Carriers on ground maps); hide it on orbital maps.
  sockets       empties: bridge, nozzle_<k>, thruster_<k>, catapult_start, catapult_end, launch_start_<lane>, ...

Shapes in structures.json ("remove", "gear", each turret's "take"): a list, the union of
  {"c": [x, y, r], "z": [z0, z1]}   upright cylinder        {"b": [[x0, y0, z0], [x1, y1, z1]]}   box
A triangle belongs to a shape when its centre is inside. Order: remove, then turrets, then gear, the rest is hull.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
RAW = os.path.join(REPO, 'art', 'models', 'raw', 'structures')
OUT = os.path.join(REPO, 'public', 'models', 'structures')

uid = sys.argv[1]
inspect = '--inspect' in sys.argv
work = os.path.join(RAW, uid)
spec = json.load(open(os.path.join(HERE, 'structures.json'), encoding='utf-8'))[uid]
rng = np.random.default_rng(spec.get('seed', 7))

# ---------------------------------------------------------------- load and normalise
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(work, 'textured.glb'))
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
for holder in (body, body.data):      # the studio's mesh carries a temporary file path in its custom properties
    for prop in list(holder.keys()):
        del holder[prop]


def verts(o=None):
    o = o or body
    a = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


body.data.transform(Matrix.Rotation(math.radians(spec.get('yaw', 0)), 4, 'Z'))
v = verts()
ext = np.ptp(v, axis=0)
k = spec['length'] / max(ext[0], ext[1])
if 'max_depth' in spec:
    k = min(k, spec['max_depth'] / ext[0])
if 'max_height' in spec:
    k = min(k, spec['max_height'] / ext[2])
mid = (v.max(0) + v.min(0)) / 2
body.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation((-mid[0], -mid[1], -v[:, 2].min())))
v = verts()
print(f'{uid}: {len(v)} vertices, {len(body.data.polygons)} triangles, x {v[:, 0].min():.1f}..{v[:, 0].max():.1f} '
      f'y {v[:, 1].min():.1f}..{v[:, 1].max():.1f} z 0..{v[:, 2].max():.1f}', flush=True)


# ---------------------------------------------------------------- borrowed parts
# A turret may borrow geometry the generator left out: "copy": {"from": <turret index>, "shape": [shapes],
# "yaw": degrees about the source turret's pivot, "shift": [x, y, z]} duplicates the source triangles whose
# centre lies in the shapes (UVs kept, so it wears the same paint), turns them about the source pivot,
# moves them pivot to pivot plus the shift, and gives them to this turret whatever its "take" says.
def turret_pivot(t):
    return t.get('pivot') or [t['take'][0]['c'][0], t['take'][0]['c'][1], t['take'][0]['z'][0]]


if any('copy' in t for t in spec.get('turrets', [])):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(body.data)
    force = bm.faces.layers.int.new('force')
    for i, t in enumerate(spec['turrets']):
        if 'copy' not in t:
            continue
        cp = t['copy']
        p0, p1 = Vector(turret_pivot(spec['turrets'][cp['from']])), Vector(turret_pivot(t))
        src = []
        for f in bm.faces:
            if f[force]:
                continue
            c = f.calc_center_median()
            for sh in cp['shape']:
                if 'c' in sh:
                    z0, z1 = sh.get('z', (-1e9, 1e9))
                    hit = (c.x - sh['c'][0]) ** 2 + (c.y - sh['c'][1]) ** 2 < sh['c'][2] ** 2 and z0 <= c.z <= z1
                else:
                    hit = all(sh['b'][0][a] <= c[a] <= sh['b'][1][a] for a in range(3))
                if hit:
                    src.append(f)
                    break
        dup = bmesh.ops.duplicate(bm, geom=src)['geom']
        rot = Matrix.Rotation(math.radians(cp.get('yaw', 0)), 4, 'Z')
        move = Matrix.Translation(p1 + Vector(cp.get('shift', (0, 0, 0)))) @ rot @ Matrix.Translation(-p0)
        bmesh.ops.transform(bm, matrix=move, verts=[e for e in dup if isinstance(e, bmesh.types.BMVert)])
        for e in dup:
            if isinstance(e, bmesh.types.BMFace):
                e[force] = i + 1
        print(f'turret_{i}: borrowed {len(src)} triangles from turret_{cp["from"]}', flush=True)
    bm.to_mesh(body.data)
    bm.free()
    v = verts()


def render(path, loc, rot, ortho=None, res=(1600, 1000), lens=50):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Standard'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'TEXTURE'
    scene.display.shading.show_backface_culling = False
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.film_transparent = False
    cam = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    if cam.name not in scene.collection.objects:
        scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_end = 2000
    if ortho:
        cam.data.type = 'ORTHO'
        cam.data.ortho_scale = ortho
    else:
        cam.data.type = 'PERSP'
        cam.data.lens = lens
    cam.location = loc
    cam.rotation_euler = rot
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


if inspect:
    from PIL import Image, ImageDraw
    lo, hi = v.min(0), v.max(0)
    ctr = (lo + hi) / 2
    size = float(max(hi - lo)) * 1.12
    zc = float(hi[2]) / 2
    ppu = 2000 / float(max(hi - lo) + 4)             # pixels per unit, the same in every view
    AX = 'xyz'
    json.dump({'lo': lo.tolist(), 'hi': hi.tolist(), 'ppu': ppu}, open(os.path.join(work, 'inspect_bounds.json'), 'w'))
    views = {   # name: camera offset direction, rotation, index of the axis along image right / image up
        'top': ((0, 0, 500), (0, 0, 0), 0, 1),
        'front': ((500, 0, 0), (math.pi / 2, 0, math.pi / 2), 1, 2),
        'side': ((0, -500, 0), (math.pi / 2, 0, 0), 0, 2),
    }
    for name, (off, rot, ih, iv) in views.items():
        w_u, h_u = float(hi[ih] - lo[ih]) + 4, float(hi[iv] - lo[iv]) + 4      # 2 units of margin all round
        rw, rh = int(w_u * ppu), int(h_u * ppu)
        path = os.path.join(work, f'inspect_{name}.png')
        render(path, (ctr[0] + off[0], ctr[1] + off[1], ctr[2] + off[2]), rot, ortho=max(w_u, h_u), res=(rw, rh))
        im = Image.open(path).convert('RGB')
        d = ImageDraw.Draw(im)
        X = lambda val: rw / 2 + (val - ctr[ih]) * ppu
        Y = lambda val: rh / 2 - (val - ctr[iv]) * ppu
        for kk in range(math.floor(lo[ih] - 2), math.ceil(hi[ih] + 2) + 1):
            d.line([(X(kk), 0), (X(kk), rh)], fill=(40, 40, 255) if kk % 5 == 0 else (175, 175, 255), width=1)
            if kk % 5 == 0:
                d.text((X(kk) + 2, 2), f'{AX[ih]}{kk}', fill=(0, 0, 120))
        for kk in range(math.floor(lo[iv] - 2), math.ceil(hi[iv] + 2) + 1):
            d.line([(0, Y(kk)), (rw, Y(kk))], fill=(40, 40, 255) if kk % 5 == 0 else (175, 175, 255), width=1)
            if kk % 5 == 0:
                d.text((2, Y(kk) + 1), f'{AX[iv]}{kk}', fill=(0, 0, 120))
        for t in spec.get('turrets', []):            # show what the table already says
            for sh in t.get('take', []):
                if 'c' in sh and name == 'top':
                    x, y, r = sh['c']
                    d.ellipse([X(x - r), Y(y + r), X(x + r), Y(y - r)], outline=(255, 0, 0), width=2)
                if 'b' in sh:
                    (x0, y0, z0), (x1, y1, z1) = sh['b']
                    bl, bh = (x0, y0, z0), (x1, y1, z1)
                    d.rectangle([X(bl[ih]), Y(bh[iv]), X(bh[ih]), Y(bl[iv])], outline=(255, 120, 0), width=1)
            for mz in t.get('muzzles', []):
                d.ellipse([X(mz[ih]) - 4, Y(mz[iv]) - 4, X(mz[ih]) + 4, Y(mz[iv]) + 4], fill=(255, 0, 0))
        for sname, pos in spec.get('sockets', {}).items():
            d.ellipse([X(pos[ih]) - 4, Y(pos[iv]) - 4, X(pos[ih]) + 4, Y(pos[iv]) + 4], fill=(0, 200, 0))
        d.text((8, rh - 14), f'{uid} {name}: right = +{AX[ih]}, up = +{AX[iv]}, fine lines every 1 unit', fill=(0, 0, 0))
        im.save(path)
    for i, ang in enumerate((35, 145, 215, 325)):    # perspective looks, for judging the mesh
        a = math.radians(ang)
        dist = size * 1.35
        loc = (math.cos(a) * dist, math.sin(a) * dist, zc + dist * 0.55)
        dirv = Vector((0, 0, zc)) - Vector(loc)
        render(os.path.join(work, f'inspect_persp{i}.png'), loc, dirv.to_track_quat('-Z', 'Y').to_euler(), res=(1100, 800))
    print('inspect renders written', flush=True)
    sys.exit(0)


# ---------------------------------------------------------------- triangle labels
me = body.data
nt = len(me.polygons)
tri = np.empty(nt * 3, dtype=np.int64)
me.polygons.foreach_get('vertices', tri)
tri = tri.reshape(-1, 3)
cen = v[tri].mean(1)


def inside(shapes):
    m = np.zeros(nt, dtype=bool)
    for sh in shapes:
        if 'c' in sh:
            x, y, r = sh['c']
            z0, z1 = sh.get('z', (-1e9, 1e9))
            m |= ((cen[:, 0] - x) ** 2 + (cen[:, 1] - y) ** 2 < r * r) & (cen[:, 2] >= z0) & (cen[:, 2] <= z1)
        else:
            lo, hi = np.array(sh['b'][0]), np.array(sh['b'][1])
            m |= np.all((cen >= lo) & (cen <= hi), axis=1)
    return m


REMOVE, HULL = -2, -1
label = np.full(nt, HULL)
names = {}
label[inside(spec.get('remove', []))] = REMOVE
forced = np.zeros(nt, dtype=np.int32)
if 'force' in me.attributes:
    me.attributes['force'].data.foreach_get('value', forced)
turrets = spec.get('turrets', [])
for i, t in enumerate(turrets):
    m = inside(t['take']) & (label == HULL) & (forced == 0)
    label[m] = 100 + i
    label[forced == i + 1] = 100 + i
    names[100 + i] = f'turret_{i}'
if spec.get('gear'):
    label[inside(spec['gear']) & (label == HULL)] = 50
    names[50] = 'gear'


def wobble(p, scale, seed):
    """Smooth pseudo-noise in -1..1 from sums of sines (no dependency, repeatable)."""
    r = np.random.default_rng(seed)
    out = np.zeros(len(p))
    for octave in range(4):
        part = np.ones(len(p))
        for _ in range(3):                           # a product of three waves in unrelated directions: blotches, not stripes
            d = r.normal(size=3)
            d /= np.linalg.norm(d)
            f = (2 ** octave) / scale * r.uniform(0.7, 1.3)
            part *= np.sin(p @ d * f * 2 * math.pi + r.uniform(0, 6.28))
        out += part * 1.9 / (octave + 1)
    return np.clip(out / 2.08, -1, 1)


# hull chunks: k-means on the triangle centres (stretched by `piece_weights` so Carriers break into hull sections
# along their length), with a wobble on the distance so the breaks are jagged, not flat cuts
hull = np.nonzero(label == HULL)[0]
kp = spec.get('pieces', 8)
wts = np.array(spec.get('piece_weights', (1, 1, 1)), dtype=float)
pc = cen[hull] * wts
seeds = pc[rng.choice(len(pc), kp, replace=False)]
for _ in range(25):
    d2 = ((pc[:, None, :] - seeds[None, :, :]) ** 2).sum(2)
    a = d2.argmin(1)
    seeds = np.array([pc[a == j].mean(0) if np.any(a == j) else seeds[j] for j in range(kp)])
spacing = float(np.sqrt(np.median(np.sort(((seeds[:, None] - seeds[None]) ** 2).sum(2), axis=1)[:, 1])))
d2 = ((pc[:, None, :] - seeds[None, :, :]) ** 2).sum(2)
for j in range(kp):
    d2[:, j] += (0.33 * spacing) ** 2 * wobble(cen[hull], spacing * 0.6, 100 + j)
a = d2.argmin(1)
long_axis = int(np.argmax(np.ptp(cen[hull][:, :2], axis=0)))
order = np.argsort(-seeds[:, long_axis] / wts[long_axis])   # piece_0 at the +X (or +Y) end, in order along the long axis
rank = np.empty(kp, dtype=int)
rank[order] = np.arange(kp)
label[hull] = rank[a]
for j in range(kp):
    names[j] = f'piece_{j}'
print('triangles per node:', {names[l]: int((label == l).sum()) for l in sorted(names)}, 'removed', int((label == REMOVE).sum()), flush=True)

# ---------------------------------------------------------------- damaged texture (same UVs, heavier than the concept)
img = next(i for i in bpy.data.images if i.size[0] >= 256)
W, H = img.size
px = np.empty(W * H * 4, dtype=np.float32)
img.pixels.foreach_get(px)
px = px.reshape(H, W, 4)
uv = np.empty(len(me.loops) * 2)
me.uv_layers.active.data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2)
loops = np.empty(nt * 3, dtype=np.int64)
me.polygons.foreach_get('loop_start', loops[:nt])
ls = loops[:nt]
pos = np.zeros((H, W, 3), dtype=np.float32)
cov = np.zeros((H, W), dtype=bool)
P = v[tri]
for f in range(nt):
    if label[f] == REMOVE:
        continue
    t = uv[ls[f]:ls[f] + 3] * (W, H) - 0.5
    x0, y0 = np.floor(t.min(0)).astype(int) - 1
    x1, y1 = np.ceil(t.max(0)).astype(int) + 1
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W - 1), min(y1, H - 1)
    if x1 < x0 or y1 < y0:
        continue
    gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
    den = (t[1, 1] - t[2, 1]) * (t[0, 0] - t[2, 0]) + (t[2, 0] - t[1, 0]) * (t[0, 1] - t[2, 1])
    if abs(den) < 1e-9:
        continue
    b0 = ((t[1, 1] - t[2, 1]) * (gx - t[2, 0]) + (t[2, 0] - t[1, 0]) * (gy - t[2, 1])) / den
    b1 = ((t[2, 1] - t[0, 1]) * (gx - t[2, 0]) + (t[0, 0] - t[2, 0]) * (gy - t[2, 1])) / den
    b2 = 1 - b0 - b1
    m = (b0 >= -0.15) & (b1 >= -0.15) & (b2 >= -0.15) & ~cov[y0:y1 + 1, x0:x1 + 1] | ((b0 >= 0) & (b1 >= 0) & (b2 >= 0))
    if not m.any():
        continue
    pp = b0[m, None] * P[f, 0] + b1[m, None] * P[f, 1] + b2[m, None] * P[f, 2]
    pos[y0:y1 + 1, x0:x1 + 1][m] = pp
    cov[y0:y1 + 1, x0:x1 + 1][m] = True
flat = pos.reshape(-1, 3).astype(np.float64)
# colour-match the painted texture to the concept: the paint stage comes out darker than the drawing
try:
    from PIL import Image as _Im
    cut = np.asarray(_Im.open(os.path.join(work, 'cutout.png')).convert('RGBA')).astype(np.float64) / 255
    want = cut[:, :, :3][cut[:, :, 3] > 0.5].mean()
    have = float(px[:, :, :3][cov].mean())
    gain = float(np.clip(want / have, 1.0, spec.get('max_gain', 1.45)))
except OSError:
    gain = 1.0
px[:, :, :3] = np.clip(px[:, :, :3] * gain, 0, 1)
img.pixels.foreach_set(px.ravel())
img.filepath_raw = os.path.join(work, 'base_matched.png')
img.file_format = 'PNG'
img.save()
if img.packed_file:                          # the exporter would write the studio's packed original otherwise
    img.unpack(method='REMOVE')
img.reload()
print(f'texture gain {gain:.2f} (concept mean {want:.2f}, painted {have:.2f})', flush=True)
size = float(max(np.ptp(v, axis=0)))
dmg = spec.get('damage', {})
nhit = dmg.get('hits', 14)
keep = np.nonzero(label != REMOVE)[0]
# impacts sit on the surface, more of them high up and on the field side
wgt = (0.3 + cen[keep, 2] / v[:, 2].max()) * (1.0 + 0.6 * (cen[keep, 0] > 0))
hits = cen[keep][rng.choice(len(keep), nhit, replace=False, p=wgt / wgt.sum())]
radii = rng.uniform(*dmg.get('radius', (0.07, 0.15)), nhit) * size
soot = np.zeros(len(flat))
core = np.zeros(len(flat))
for c, r in zip(hits, radii):
    d = flat - c
    dist = np.sqrt((d ** 2).sum(1))
    s = np.clip(1 - dist / r, 0, 1) ** 1.3
    below = np.clip(-d[:, 2] / (2.2 * r), 0, 1)                                   # soot streaks run down from each hit
    lateral = np.sqrt(d[:, 0] ** 2 + d[:, 1] ** 2)
    s = np.maximum(s, 0.55 * np.clip(1 - lateral / (0.45 * r), 0, 1) * (1 - below) * (d[:, 2] < 0))
    soot = 1 - (1 - soot) * (1 - s)
    core = np.maximum(core, np.clip(1 - dist / (0.42 * r), 0, 1))
n1 = wobble(flat, size * 0.05, 11)
n2 = wobble(flat, size * 0.012, 12)
n3 = wobble(flat, size * 0.2, 13)
soot = np.clip(soot * (0.8 + 0.35 * n1) + 0.10 * np.clip(n3, 0, 1), 0, 1)
crack = (np.abs(wobble(flat, size * 0.09, 14)) < 0.035) & (soot > 0.12)          # fracture lines through the scorched areas
hole = core * (0.75 + 0.4 * n1) > 0.34                                             # torn-open, black centres
rim = (core * (0.75 + 0.4 * n1) > 0.20) & ~hole                                    # bare, heat-stained metal around them
rgb = px[:, :, :3].reshape(-1, 3).astype(np.float64)
grime = 0.74 + 0.12 * n3[:, None]
out = rgb * grime * (1 - 0.93 * np.clip(soot * 1.35, 0, 1)[:, None])
out[crack] *= 0.25
out[rim] = out[rim] * 0.35 + np.array([0.30, 0.20, 0.13]) * (0.6 + 0.4 * n2[rim, None])
out[hole] = np.array([0.025, 0.022, 0.02]) * (1 + 0.6 * n2[hole, None])
ember = hole & (n2 > 0.3) & (n1 > 0.0)
out[ember] = np.array([0.95, 0.36, 0.06])
out = np.clip(out, 0, 1).reshape(H, W, 3)
covf = cov.copy()
for _ in range(6):                                  # bleed into the padding around UV islands so seams do not show
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        src_c = np.roll(covf, (dy, dx), (0, 1))
        take = src_c & ~covf
        out[take] = np.roll(out, (dy, dx), (0, 1))[take]
        covf |= take
out[~covf] = px[:, :, :3][~covf]
os.makedirs(OUT, exist_ok=True)
from PIL import Image  # noqa: E402
dmg_name = f'{uid}-damaged.jpg'
Image.fromarray((out[::-1] * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, dmg_name), quality=86)
print(f'damaged texture {dmg_name}: {nhit} hits, soot over {100 * float((soot[cov.ravel()] > 0.3).mean()):.0f}% of the surface', flush=True)

# ---------------------------------------------------------------- split into nodes
mat = me.materials[0]
if mat.use_nodes:
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Metallic'].default_value = 0.0
        bsdf.inputs['Roughness'].default_value = 0.6
mat.use_backface_culling = False           # chunks are open shells: draw both sides
mat.name = uid
used = [REMOVE] + sorted(names)
slot = {l: i for i, l in enumerate(used)}
me.materials.clear()
temp = []
for l in used:
    m2 = mat.copy()
    m2.name = f'tmp_{l}'
    temp.append(m2)
    me.materials.append(m2)
me.polygons.foreach_set('material_index', np.array([slot[l] for l in label], dtype=np.int32))
me.update()
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.separate(type='MATERIAL')
bpy.ops.object.mode_set(mode='OBJECT')
parts = {}
for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    l = int(o.data.materials[o.data.polygons[0].material_index].name.split('_')[1])
    if l == REMOVE:
        bpy.data.objects.remove(o)
        continue
    o.data.materials.clear()
    o.data.materials.append(mat)
    o.name = o.data.name = names[l]
    parts[l] = o
for m2 in temp:
    bpy.data.materials.remove(m2)

root = bpy.data.objects.new(uid, None)
hull_node = bpy.data.objects.new('hull', None)
for e in (root, hull_node):
    bpy.context.scene.collection.objects.link(e)
hull_node.parent = root
lift = spec.get('lift', 0.0)               # raise everything (a hovering hull); build-frame numbers stay as measured
if spec.get('ground_after_remove', True):
    allv = np.concatenate([verts(o) for o in parts.values()])
    lift -= float(allv[:, 2].min())


def to_gltf(p):
    return [round(float(p[0]), 2), round(float(p[2] + lift), 2), round(float(-p[1]), 2)]


def set_origin(o, p):
    o.data.transform(Matrix.Translation(-Vector(p)))
    o.location = Vector(p) + Vector((0, 0, lift))


def empty(name, p, parent):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.parent = parent
    e.location = (Vector(p) + Vector((0, 0, lift))) - (parent.location if parent is not root else Vector((0, 0, 0)))
    return e


man = {'file': uid + '.glb', 'damagedTexture': dmg_name, 'kind': spec['kind'], 'faction': spec['faction'],
       'forward': '+X', 'up': '+Y', 'origin': 'centre of the footprint, on the ground',
       'pieces': [], 'turrets': [], 'sockets': {}}
for l, o in parts.items():
    pv = verts(o)
    if l >= 100:
        t = turrets[l - 100]
        base = t.get('pivot') or [t['take'][0]['c'][0], t['take'][0]['c'][1], t['take'][0]['z'][0]]
        set_origin(o, base)
        o.parent = root
        mz_names = []
        for kk, mz in enumerate(t.get('muzzles', [])):
            nm = f'muzzle_{l - 100}' + (f'_{kk}' if len(t['muzzles']) > 1 else '')
            empty(nm, mz, o)
            mz_names.append(nm)
        aim = np.mean(t['muzzles'], axis=0) - np.array(base) if t.get('muzzles') else np.array([1.0, 0, 0])
        man['turrets'].append({'node': o.name, 'role': t.get('role', 'gun'), 'pivot': to_gltf(base), 'muzzles': mz_names,
                               'muzzlePositions': [to_gltf(mz) for mz in t.get('muzzles', [])],
                               # yaw about +Y (glTF) of the barrels at rest: 0 = toward the field (+X), positive = toward -Z
                               'restYawDeg': round(math.degrees(math.atan2(aim[1], aim[0])), 1),
                               'restPitchDeg': round(math.degrees(math.atan2(aim[2], math.hypot(aim[0], aim[1]))), 1),
                               'triangles': len(o.data.polygons)})
    else:
        c = (pv.max(0) + pv.min(0)) / 2
        set_origin(o, c)
        o.parent = root if l == 50 else hull_node
        if l == 50:
            man['gear'] = {'node': 'gear', 'what': spec.get('gear_what', 'ground gear'), 'centre': to_gltf(c),
                           'size': [round(float(x), 2) for x in np.ptp(pv, axis=0)[[0, 2, 1]]], 'triangles': len(o.data.polygons)}
        else:
            man['pieces'].append({'node': o.name, 'centre': to_gltf(c), 'size': [round(float(x), 2) for x in np.ptp(pv, axis=0)[[0, 2, 1]]],
                                  'triangles': len(o.data.polygons)})
man['pieces'].sort(key=lambda p: int(p['node'].split('_')[1]))
for sname, p in spec.get('sockets', {}).items():
    empty(sname, p, root)
    man['sockets'][sname] = to_gltf(p)

allv = np.concatenate([verts(o) + np.array(o.location) for o in parts.values()])
man['size'] = {'x': round(float(np.ptp(allv[:, 0])), 2), 'y': round(float(allv[:, 2].max()), 2), 'z': round(float(np.ptp(allv[:, 1])), 2)}
man['bounds'] = {'min': to_gltf((allv[:, 0].min(), allv[:, 1].max(), allv[:, 2].min() - lift)),
                 'max': to_gltf((allv[:, 0].max(), allv[:, 1].min(), allv[:, 2].max() - lift))}
if 'gear' in man:
    hv = np.concatenate([verts(o) + np.array(o.location) for l, o in parts.items() if l != 50])
    man['hullUnderside'] = round(float(hv[:, 2].min()), 2)      # height of the hull's lowest point with the gear hidden
man['triangles'] = int(sum(len(o.data.polygons) for o in parts.values()))
man['notes'] = spec.get('notes', '')

out_glb = os.path.join(OUT, uid + '.glb')
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out_glb, export_format='GLB', use_selection=True, export_animations=False,
                          export_extras=False, export_apply=False, export_image_format='JPEG',
                          export_jpeg_quality=spec.get('jpeg', 86))
sys.path.insert(0, os.path.join(REPO, 'tools', 'rig'))
sys.dont_write_bytecode = True
import pack_glb  # noqa: E402
pack_glb.pack(out_glb)
for f in (out_glb, os.path.join(OUT, dmg_name)):
    raw = open(f, 'rb').read().lower()
    assert b'users' not in raw and os.path.expanduser('~').lower().encode() not in raw, 'a local path leaked into ' + f
man['bytes'] = os.path.getsize(out_glb)
man['damagedTextureBytes'] = os.path.getsize(os.path.join(OUT, dmg_name))
mpath = os.path.join(OUT, 'manifest.json')
manifest = json.load(open(mpath, encoding='utf-8')) if os.path.exists(mpath) else {}
manifest['about'] = (
    'Bastion and Carrier models. Units are scene (world) units, +X toward the field, +Y up, origin at the centre of '
    'the footprint on the ground: place at scale 1 (turn side B by 180 degrees about Y). `hull` holds the hull as '
    '`piece_*` chunks: leave them in place for the intact model and scatter them (and the turrets) for the collapse; '
    '`centre` is each chunk\'s own origin. Turrets are separate meshes with their origin on the base ring: yaw them '
    'about +Y relative to `restYawDeg`. `gear` (tracks, leg cradle) is one node: hide it on orbital maps and light '
    'the `thruster_*` sockets; `hullUnderside` is the hull\'s lowest point without it. At about half health swap the '
    'material map for `damagedTexture` (same UVs, sRGB, flipY false like any glTF texture). All positions are in '
    'the model\'s own frame as [x, y, z].')
manifest.setdefault('structures', {})[uid] = man
manifest['structures'] = dict(sorted(manifest['structures'].items()))
with open(mpath, 'w', encoding='utf-8', newline='\n') as f:
    json.dump(manifest, f, indent=1)
    f.write('\n')
print(f'{uid}: wrote {out_glb} ({man["bytes"] / 1e6:.2f} MB), damaged texture {man["damagedTextureBytes"] / 1e6:.2f} MB, '
      f'size {man["size"]}', flush=True)
