#!/bin/sh
# The pilot's seat, the projector, and the maid with her 38 motions and the ten of the pilot.
#   sh build.sh [props|maid]     both without an argument; what is made lies in work/
# Reads ../maid/gait/AI-Maid-san.glb. PYTHON needs numpy and scipy.
set -eu
cd "$(dirname "$0")"
export PYTHONDONTWRITEBYTECODE=1
py=${PYTHON:-python3}
run() { bun ../tools/blender.ts --background "$@"; }
mkdir -p work
run --factory-startup --python-exit-code 1 --python source/station.py
bun source/pack.ts --unpack
"$py" source/pilot.py
bun source/pack.ts
if [ "${1:-props}" = props ]; then
	run Cockpit.blend --python-exit-code 1 --python source/mini_geometry.py
	bun source/mini-pair.ts
	echo "work/Cockpit-mini.glb work/Hologram-Base-mini.glb: web/public/avatars/cockpit.glb hologram-base.glb"
fi
if [ "${1:-maid}" = maid ]; then
	bun source/motion-pack.ts
	bun source/thin.ts
	cp work/AI-Maid-san-r56-thin.glb work/AI-Maid-san-Pilot-thin.glb .
	bun source/check-thin.ts
	"$py" source/shared-grip.py
	bun source/shared.ts
	echo "work/AI-Maid-san-48.glb: web/public/avatars/maid.glb"
fi
