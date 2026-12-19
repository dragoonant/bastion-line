r"""Print cross-sections of a raw model in the rig body frame, to help place joints.

  %USERPROFILE%\Hunyuan3D-2.1\.venv\Scripts\python.exe tools\rig\slices.py <id>

For each height band it lists the x intervals the mesh occupies (gaps wider than 0.02 split them) with the y range
of each, in the same frame as the grid renders of `rig_machine.py --inspect` (needs `yaw` in rigs.json).
"""
import json
import math
import os
import sys

import numpy as np
import trimesh

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
uid = sys.argv[1]
spec = json.load(open(os.path.join(HERE, 'rigs.json'))).get(uid, {})
m = trimesh.load(os.path.join(REPO, 'art', 'models', 'raw', uid, 'textured.glb'), force='mesh')
# sample the surface so thin, large triangles still show up in every band
pts, _ = trimesh.sample.sample_surface(m, 400000, seed=1)
v = np.asarray(pts)
v = np.stack([v[:, 0], -v[:, 2], v[:, 1]], axis=1)          # glTF (x, y up, z) -> Blender (x, -z, y)
a = math.radians(spec.get('yaw', 0))
c, s = math.cos(a), math.sin(a)
v = np.stack([c * v[:, 0] - s * v[:, 1], s * v[:, 0] + c * v[:, 1], v[:, 2]], axis=1)
z0, h = v[:, 2].min(), np.ptp(v[:, 2])
shin = v[(v[:, 2] > z0 + 0.12 * h) & (v[:, 2] < z0 + 0.22 * h)]
v = (v - [np.median(shin[:, 0]), np.median(shin[:, 1]), z0]) / h
step = float(sys.argv[2]) if len(sys.argv) > 2 else 0.04
for lo in np.arange(0, 1.0, step):
    band = v[(v[:, 2] >= lo) & (v[:, 2] < lo + step)]
    if not len(band):
        continue
    xs = np.sort(band[:, 0])
    cuts = np.nonzero(np.diff(xs) > 0.02)[0]
    edges = [xs[0]] + [e for i in cuts for e in (xs[i], xs[i + 1])] + [xs[-1]]
    parts = []
    for i in range(0, len(edges), 2):
        seg = band[(band[:, 0] >= edges[i]) & (band[:, 0] <= edges[i + 1])]
        parts.append(f'x {edges[i]:+.2f}..{edges[i + 1]:+.2f} (y {seg[:, 1].min():+.2f}..{seg[:, 1].max():+.2f})')
    print(f'z {lo:.2f}-{lo + step:.2f}: ' + ' | '.join(parts))
