#!/bin/sh
# The butler, from the drawing's measures to the file Eumenes shows.
#   sh build.sh [figure|light|rig|expressions]     from this step on; all of them without an argument
# Each step reads what the one before left: batler.blend, light/batler_light.blend, rig/batler_animated.blend,
# expressions/batler_expressions.blend. What is made on the way lies in work/, which `expressions` needs
# from a run of `rig`. PYTHON needs numpy.
set -eu
cd "$(dirname "$0")"
export PYTHONDONTWRITEBYTECODE=1
py=${PYTHON:-python3}
run() { bun ../tools/blender.ts --background "$@"; }
mkdir -p work
from=${1:-figure}
case "$from" in figure|light|rig|expressions) ;; *) echo "figure, light, rig or expressions" >&2; exit 2;; esac
if [ "$from" = figure ]; then
	# Needs the drawings beside the scripts: source/front.png side.png back.png.
	DETAIL=2 FINAL=1 BLEND_OUT="$PWD/batler.blend" run --factory-startup --python-exit-code 1 --python source/build.py
	from=light
fi
if [ "$from" = light ]; then
	rm -f work/batler_light.blend
	run batler.blend --python-exit-code 1 --python light/reduce_batler.py -- work/batler_light.blend
	mv work/batler_light.blend light/
	from=rig
fi
if [ "$from" = rig ]; then
	# The bones and the ten motions come from the figure before him: rig/Midnight-r46-Idle.glb.
	bun rig/read-midnight.ts rig/Midnight-r46-Idle.glb work/midnight-motion.json
	run light/batler_light.blend --python-exit-code 1 --python rig/rig_batler.py -- work/midnight-motion.json source work/fitted.blend
	run work/fitted.blend --python-exit-code 1 --python rig/finalize.py -- rig/batler_animated.blend
	run rig/batler_animated.blend --python-exit-code 1 --python rig/verify_rig.py -- work/midnight-motion.json work/rig.json
	BATLER_EXPORT=skin run rig/batler_animated.blend --python-exit-code 1 --python rig/export_batler.py -- work/rig-skin.glb
	BATLER_EXPORT=curves run rig/batler_animated.blend --python-exit-code 1 --python rig/export_batler.py -- work/rig-curves.glb
	"$py" rig/join_glb.py work/rig-skin.glb work/rig-curves.glb work/midnight-motion.json work/rig-raw.glb work/rig-controls.json
fi
run rig/batler_animated.blend --python-exit-code 1 --python expressions/sculpt-mouth.py -- expressions/batler_expressions.blend
BATLER_EXPORT=skin run expressions/batler_expressions.blend --python-exit-code 1 --python rig/export_batler.py -- work/skin.glb
run expressions/batler_expressions.blend --python-exit-code 1 --python rig/curves_direct.py -- work/curves.json
"$py" expressions/join-expressions.py -- work/skin.glb work/rig-raw.glb work/curves.json work/midnight-motion.json work/batler-raw.glb work/batler-controls.json
bun ../tools/pack-glb.ts work/batler-raw.glb --controls work/batler-controls.json --out work/batler.glb
echo "work/batler.glb: web/public/avatars/batler.glb"
