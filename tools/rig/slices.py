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


def frame(pts):
    """glTF (x, y up, z) -> Blender (x, -z, y), then the chassis yaw."""
    pts = np.stack([pts[:, 0], -pts[:, 2], pts[:, 1]], axis=1)
    a = math.radians(spec.get('yaw', 0))
    c, s = math.cos(a), math.sin(a)
    return np.stack([c * pts[:, 0] - s * pts[:, 1], s * pts[:, 0] + c * pts[:, 1], pts[:, 2]], axis=1)


# centre and scale exactly as rig_machine.py does: from the mesh VERTICES (the median of the shin band). Using
# surface samples for this shifts the frame by several hundredths, and every joint read off the printout with it.
mv = frame(np.asarray(m.vertices))
z0, h = mv[:, 2].min(), np.ptp(mv[:, 2])
shin = mv[(mv[:, 2] > z0 + 0.12 * h) & (mv[:, 2] < z0 + 0.22 * h)]
centre = np.array([np.median(shin[:, 0]), np.median(shin[:, 1]), z0])
# sample the surface so thin, large triangles still show up in every band
pts, _ = trimesh.sample.sample_surface(m, 400000, seed=1)
v = (frame(np.asarray(pts)) - centre) / h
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
