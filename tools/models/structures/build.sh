#!/usr/bin/env bash
# Build structures and their contact rows (Git Bash):  bash tools/models/structures/build.sh <id> [...]
PY="$USERPROFILE/Hunyuan3D-2.1/.venv/Scripts/python.exe"
for id in "$@"; do
  PYTHONIOENCODING=utf-8 "$PY" tools/models/structures/build_structure.py "$id" 2>&1 | grep -E "^$id|triangles per node|texture gain|damaged texture|Traceback|Error:|^  File|assert"
  PYTHONIOENCODING=utf-8 "$PY" tools/models/structures/sheet.py "$id" 2>&1 | grep -E "Traceback|Error:|^  File"
  python - "$id" <<'PYEOF'
import sys
from PIL import Image
d = f'art/models/raw/structures/{sys.argv[1]}/'
names = ['turn0', 'turn2', 'damaged', 'apart']
s = Image.new('RGB', (1280, 920))
for i, n in enumerate(names):
    s.paste(Image.open(d + n + '.png'), ((i % 2) * 640, (i // 2) * 460))
s.save(d + 'check.png')
PYEOF
done
