#!/usr/bin/env bash
# Bake, pack and screenshot chassis (Git Bash):  bash tools/rig/bake.sh <id> [<id> ...]
PY="$USERPROFILE/Hunyuan3D-2.1/.venv/Scripts/python.exe"
for id in "$@"; do
  PYTHONIOENCODING=utf-8 "$PY" tools/rig/rig_machine.py "$id" 2>&1 | grep -E "^$id: wrote|Traceback|^  File|Error:.*[^B]$|spanning|floor|leaked"
  node tools/models/shoot.mjs "$id" 2>&1 | grep -i -E "error|triangles" | cut -c1-160
  python tools/models/combine.py review "$id" > /dev/null
  if grep -a -q -i -E "users|appdata" "public/models/$id.glb"; then echo "$id: LOCAL PATH IN GLB"; fi
done
