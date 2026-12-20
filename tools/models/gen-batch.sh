#!/usr/bin/env bash
# Run several chassis through the studio one after another (Git Bash):  bash tools/models/gen-batch.sh mistral gannet ...
# Before each job it checks free Windows commit charge and waits (up to 30 minutes) while it is under MIN_COMMIT_GB,
# instead of forcing a shape stage that would run out of memory. A chassis that already has textured.glb is skipped.
MIN_COMMIT_GB=${MIN_COMMIT_GB:-30}
for id in "$@"; do
  if [ -f "art/models/raw/$id/textured.glb" ]; then echo "== $id: already generated, skipped"; continue; fi
  for try in $(seq 1 30); do
    free=$(powershell -NoProfile -Command "[int]((Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory/1MB)" | tr -d '\r')
    if [ "$free" -ge "$MIN_COMMIT_GB" ]; then break; fi
    echo "== $id: only $free GB commit free, waiting (try $try)"; sleep 60
  done
  if [ "$free" -lt "$MIN_COMMIT_GB" ]; then echo "== $id: SKIPPED, commit charge stayed under $MIN_COMMIT_GB GB"; continue; fi
  echo "== $id: start $(date +%H:%M:%S), $free GB commit free, GPU $(nvidia-smi --query-gpu=memory.used --format=csv,noheader)"
  node tools/models/gen-model.mjs "$id" || echo "== $id: FAILED"
done
echo "== batch done $(date +%H:%M:%S)"
