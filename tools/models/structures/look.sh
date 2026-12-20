#!/usr/bin/env bash
# Inspect renders of one structure (Git Bash):  bash tools/models/structures/look.sh <id>
# Writes art/models/raw/structures/<id>/inspect_{top,front,side,persp0..3}.png and one tiled inspect.png.
PY="$USERPROFILE/Hunyuan3D-2.1/.venv/Scripts/python.exe"
id=$1
PYTHONIOENCODING=utf-8 "$PY" tools/models/structures/build_structure.py "$id" --inspect 2>&1 | grep -E "^$id|Traceback|Error|^  File|inspect"
python - "$id" <<'PYEOF'
import sys
from PIL import Image
d = f'art/models/raw/structures/{sys.argv[1]}/'
p = [Image.open(d + f'inspect_persp{i}.png') for i in range(4)]
s = Image.new('RGB', (2200, 1600))
for i, im in enumerate(p):
    s.paste(im, ((i % 2) * 1100, (i // 2) * 800))
s.save(d + 'inspect_persp.png')
PYEOF
