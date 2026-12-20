#!/usr/bin/env bash
# Stage and commit the model pipeline's own paths (Git Bash):  bash tools/models/commit.sh "<subject>"
# Runs the privacy checks first and refuses to commit if either finds something.
P="tools/rig tools/models public/models docs/status/models.md"
git add $P
git add docs/status/models/*-*.png docs/status/models/*-info.json 2>/dev/null
git reset -q -- docs/status/models/all-turnarounds.png 2>/dev/null   # not this pipeline's file
if git diff --cached -- $P docs/status/models | grep -iE "an""tho|C:\\\\Us""ers|C:/Us""ers"; then echo "PRIVACY: staged text"; exit 1; fi
if grep -a -l -i -E "users|appdata|an""tho" public/models/*.glb public/models/manifest.json public/models/structures/*; then echo "PRIVACY: model file"; exit 1; fi
git commit -q -m "$1" -m "Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>" -- $P docs/status/models && git log --oneline -1
