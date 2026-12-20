"""Copies the chassis concept images into public/art/chassis/ as 512 px WebP, with a manifest.

Run from the repo root:  python src/client/tools/build_chassis_art.py
Reads art/concepts/<chassis>.png for every chassis named in src/data/cards/rigs.json (nothing else in
that folder is copied) and writes public/art/chassis/<chassis>.webp plus manifest.json. Needs Pillow.
"""
import json
import os
import sys

from PIL import Image

SIZE = 512
root = os.getcwd()
src = os.path.join(root, 'art', 'concepts')
out = os.path.join(root, 'public', 'art', 'chassis')
os.makedirs(out, exist_ok=True)
with open(os.path.join(root, 'src', 'data', 'cards', 'rigs.json'), encoding='utf-8') as f:
    chassis = sorted({r['chassis'] for r in json.load(f)})
manifest = {}
missing = []
for name in chassis:
    path = os.path.join(src, name + '.png')
    if not os.path.exists(path):
        missing.append(name)
        continue
    im = Image.open(path).convert('RGB')
    im.thumbnail((SIZE, SIZE), Image.LANCZOS)
    im.save(os.path.join(out, name + '.webp'), 'WEBP', quality=82, method=6)
    manifest[name] = name + '.webp'
with open(os.path.join(out, 'manifest.json'), 'w', encoding='utf-8', newline='\n') as f:
    json.dump(manifest, f, indent=1)
    f.write('\n')
print(f'{len(manifest)} chassis images written to public/art/chassis' + (f'; no concept for: {", ".join(missing)}' if missing else ''))
sys.exit(1 if missing else 0)
