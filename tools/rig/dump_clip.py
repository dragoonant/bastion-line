r"""Print the rotation keys of one bone in one clip of a packed GLB (plain Python + numpy), for debugging a bake.

  python tools/rig/dump_clip.py public/models/kestrel.glb walk thigh_L
"""
import json
import struct
import sys

import numpy as np

path, clip, bone = sys.argv[1:4]
b = open(path, 'rb').read()
n = struct.unpack_from('<I', b, 12)[0]
j = json.loads(b[20:20 + n])
off = 20 + n + 8


def acc(i):
    a = j['accessors'][i]
    bv = j['bufferViews'][a['bufferView']]
    k = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
    return np.frombuffer(b, np.float32, a['count'] * k, off + bv.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(a['count'], k)


for an in j['animations']:
    if an['name'] != clip:
        continue
    for ch in an['channels']:
        if j['nodes'][ch['target']['node']]['name'] == bone:
            s = an['samplers'][ch['sampler']]
            print(ch['target']['path'], s.get('interpolation'))
            for t, q in zip(acc(s['input']).ravel(), acc(s['output'])):
                print(f'  {t:.3f}', np.round(q, 3).tolist())
