#!/usr/bin/env bash
# One look at a chassis while placing joints (Git Bash):  bash tools/rig/look.sh <id> [yaw]
# Sets yaw in rigs.json when given, renders the inspect views, tiles them and prints the cross-sections.
PY="$USERPROFILE/Hunyuan3D-2.1/.venv/Scripts/python.exe"
id=$1
if [ -n "$2" ]; then
  python - "$id" "$2" <<'PYEOF'
import json, sys
p = 'tools/rig/rigs.json'
r = json.load(open(p))
r.setdefault(sys.argv[1], {})['yaw'] = float(sys.argv[2])
json.dump(r, open(p, 'w', newline='\n'), indent=1)
PYEOF
fi
PYTHONIOENCODING=utf-8 "$PY" tools/rig/rig_machine.py "$id" --inspect 2>&1 | grep -E "^$id|Traceback|Error:|^  File|spanning|floor"
"$PY" tools/rig/sheet.py "$id" > /dev/null
"$PY" tools/rig/slices.py "$id" ${3:-0.03}
