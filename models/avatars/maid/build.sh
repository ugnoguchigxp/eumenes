#!/bin/sh
# The maid, from the drawing's measures to the model with her 38 motions (gait/AI-Maid-san.glb).
#   sh build.sh [figure|light|rig|gait]     from this step on; all of them without an argument
# Each step reads what the one before left: AI-Maid-san.blend, light/, rig/AI-Maid-san_light_Blender.glb.
# Afterwards ../cockpit/build.sh maid adds the pilot's ten motions and makes the file Eumenes shows.
# What is made on the way lies in work/. PYTHON needs numpy and scipy, the gait a C++ compiler.
set -eu
cd "$(dirname "$0")"
here=$PWD
export PYTHONDONTWRITEBYTECODE=1
py=${PYTHON:-python3}
run() { bun ../tools/blender.ts --background "$@"; }
mkdir -p work
from=${1:-figure}
case "$from" in figure|light|rig|gait) ;; *) echo "figure, light, rig or gait" >&2; exit 2;; esac
if [ "$from" = figure ]; then
	# Needs the drawings in references/.
	rm -f work/AI-Maid-san.blend
	W="$here/work" FINAL=1 BLEND_OUT="$here/work/AI-Maid-san.blend" run --factory-startup --python-exit-code 1 --python source/build.py
	W="$here/work" run work/AI-Maid-san.blend --disable-autoexec --python-exit-code 1 --python source/verify.py
	mv work/AI-Maid-san.blend .
	from=light
fi
if [ "$from" = light ]; then
	rm -f work/AI-Maid-san_light.blend work/raw.glb
	run AI-Maid-san.blend --disable-autoexec --python-exit-code 1 --python light/reduce_maid.py -- work/AI-Maid-san_light.blend
	mv work/AI-Maid-san_light.blend light/
	S="$here/source" W="$here/work" GLB_OUT="$here/work/raw.glb" run light/AI-Maid-san_light.blend --disable-autoexec --python-exit-code 1 --python light/export_maid.py
	"$py" source/web_poses.py work/raw.glb work/animated.glb work/controls.json
	bun --preload ./light/fine.ts ../tools/pack-glb.ts work/animated.glb --out light/AI-Maid-san_light.glb --controls work/controls.json
	from=rig
fi
if [ "$from" = rig ]; then
	# The bones and the ten motions come from the figure before her: rig/AI-Maid-san-V12.glb.
	export J="$here/work" OLD="$here/rig/AI-Maid-san-V12.glb" SRC="$here/light/AI-Maid-san_light.glb"
	run light/AI-Maid-san_light.blend --disable-autoexec --python-exit-code 1 --python rig/landmarks.py
	bun rig/codec.ts
	"$py" rig/skin.py
	"$py" rig/move.py work/stage.glb
	"$py" rig/audit.py work/stage.glb work/skin.json
	cp work/stage.glb rig/AI-Maid-san_light_Blender.glb
fi
rm -f work/AI-Maid-san.glb
sh gait/build.sh work/AI-Maid-san.glb "$here/gait/settings.json"
mv work/AI-Maid-san.glb gait/
echo "gait/AI-Maid-san.glb; now ../cockpit/build.sh maid"
