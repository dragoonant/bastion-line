"""Join the per-frame motion strips into one sheet per chassis: rows = clips, columns = frames.
   python tools/scene/montage-motion.py [chassis ...]   (run from the repo root)"""
import sys, glob, os
from PIL import Image
d = 'docs/status/scene/animation'
cl = ['idle', 'run', 'dash', 'melee', 'shoot', 'guard', 'hit', 'jump', 'launch', 'land', 'down']
for c in (sys.argv[1:] or sorted({os.path.basename(f)[len('motion-'):].rsplit('-',2)[0] for f in glob.glob(d + '/motion-*-*-0.png')})):
    rows = []
    for k in cl:
        fr = sorted(glob.glob(f'{d}/motion-{c}-{k}-[0-9].png'))
        if fr: rows.append([Image.open(f).convert('RGB').resize((240, 200)) for f in fr])
    if not rows: continue
    W = max(len(r) for r in rows) * 240
    im = Image.new('RGB', (W, 200 * len(rows)))
    for y, r in enumerate(rows):
        for x, f in enumerate(r): im.paste(f, (x * 240, y * 200))
    im.save(f'{d}/strip-{c}.png'); print(c)
