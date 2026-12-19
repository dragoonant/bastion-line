"""Write a rigs.json entry for a roughly symmetric machine from a few measurements (system Python, no Blender):

    python tools/rig/template.py <params.json>

params.json is {"<id>": {...}}. Read the numbers off `look.sh` (grid sheet and cross-sections), in the rig frame
(machine faces -y, left is +x, soles at z 0, 1.0 tall). Offsets called dx are distances from the centre line cx.

  cx, cy            centre line between the feet, and the y of the leg centres
  z                 [hips, waist, neck, helmet top]
  sh, el            shoulder and elbow as [dx, z]
  wr, he            wrist and hand end as [dx, y, z]
  leg               [hip dx, knee dx, ankle dx]  (ankle dx is the foot centre)
  gap               [top z, bottom z, dx at top, dx at bottom]: the daylight between arm and body (see arm_gap)
  head              [half width, z from, y back limit]
  chest_z           everything above this height follows the chest (shoulder armour, back units, shoulder weapons)
  core, pelvis      half widths of the torso core (chest_z-0.1 .. chest_z) and of the hip block (below it)
  crotch            half width of the block between the thighs
  back              y behind which the back unit starts (follows the chest down to chest_z-0.14)
  nozzle            [dx, y, z] of the thrusters
Any other key (main_hand, shot, bones, sockets, notes, yaw ...) is copied as is. `joints` overrides single joints,
`claims` are put in front of the generated ones (first match wins).
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE_KEYS = {'arm_gap', 'cx', 'cy', 'z', 'sh', 'el', 'wr', 'he', 'leg', 'gap', 'head', 'chest_z', 'core', 'pelvis', 'crotch',
                 'back', 'nozzle'}


def r3(x):
    return round(x, 4)


def build(p):
    cx, cy = p['cx'], p['cy']
    zh, zw, zn, zt = p['z']
    j = {'hips': [cx, cy, zh], 'waist': [cx, cy, zw], 'neck': [cx, cy, zn], 'head_top': [cx, cy - 0.02, zt]}
    for s, k in (('R', -1), ('L', 1)):
        j[f'shoulder_{s}'] = [r3(cx + k * p['sh'][0]), cy + 0.03, p['sh'][1]]
        j[f'elbow_{s}'] = [r3(cx + k * p['el'][0]), cy + 0.03, p['el'][1]]
        j[f'wrist_{s}'] = [r3(cx + k * p['wr'][0]), p['wr'][1], p['wr'][2]]
        j[f'hand_end_{s}'] = [r3(cx + k * p['he'][0]), p['he'][1], p['he'][2]]
        j[f'hip_{s}'] = [r3(cx + k * p['leg'][0]), cy, zh + 0.02]
        j[f'knee_{s}'] = [r3(cx + k * p['leg'][1]), cy - 0.02, 0.22]
        j[f'ankle_{s}'] = [r3(cx + k * p['leg'][2] - k * 0.02), cy + 0.02, 0.08]
        j[f'toe_{s}'] = [r3(cx + k * p['leg'][2]), cy - 0.13, 0.02]
    j.update(p.get('joints', {}))
    top, bottom, d_top, d_bottom = p['gap']
    cz = p['chest_z']
    hw, hz, hy = p['head']
    claims = list(p.get('claims', []))
    claims += [
        {'bone': 'head', 'box': [[r3(cx - hw), -0.6, hz], [r3(cx + hw), hy, 1.05]]},
        {'bone': 'chest', 'box': [[-0.95, -0.7, cz], [0.95, 0.7, 1.05]]},
        {'bone': 'chest', 'box': [[r3(cx - p['pelvis']), p['back'], cz - 0.14], [r3(cx + p['pelvis']), 0.7, cz]]},
        {'bone': 'chest', 'box': [[r3(cx - p['core']), -0.5, cz - 0.1], [r3(cx + p['core']), 0.7, cz]]},
        {'bone': 'pelvis', 'box': [[r3(cx - p['pelvis']), -0.5, zh], [r3(cx + p['pelvis']), 0.7, cz - 0.1]]},
        {'bone': 'pelvis', 'box': [[r3(cx - p['crotch']), -0.3, 0.2], [r3(cx + p['crotch']), 0.4, zh + 0.04]]},
    ]
    nz = p['nozzle']
    sockets = {'nozzle_R': {'bone': 'chest', 'pos': [r3(cx - nz[0]), nz[1], nz[2]]},
               'nozzle_L': {'bone': 'chest', 'pos': [r3(cx + nz[0]), nz[1], nz[2]]}}
    sockets.update(p.get('sockets', {}))
    out = {k: v for k, v in p.items() if k not in TEMPLATE_KEYS and k not in ('joints', 'claims', 'sockets')}
    out.setdefault('yaw', 0)
    out.setdefault('bones', [])
    out['origin'] = [cx, cy]
    gap = {'top': top, 'bottom': bottom, 'stop': r3(p['he'][2] - 0.08),
           'R': [r3(cx - d_top), r3(cx - d_bottom)], 'L': [r3(cx + d_top), r3(cx + d_bottom)]}
    gap.update(p.get('arm_gap', {}))      # e.g. {"R": [x at top, x at bottom]} when one side differs
    out['arm_gap'] = gap
    out['joints'] = j
    out['claims'] = claims
    out['sockets'] = sockets
    return out


if __name__ == '__main__':
    path = os.path.join(HERE, 'rigs.json')
    rigs = json.load(open(path, encoding='utf-8'))
    for uid, p in json.load(open(sys.argv[1], encoding='utf-8')).items():
        rigs[uid] = build(p)
        print('wrote entry', uid)
    json.dump(rigs, open(path, 'w', encoding='utf-8', newline='\n'), indent=1)
