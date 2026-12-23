#!/bin/sh
# The maid's own clothes: one GLB of clothes for each outfit, worn over web/public/avatars/maid.glb.
#   sh build.sh knit|duffle [tailor|moves|rig]     from this step on; all of them without the second
# tailor cuts the clothes in Blender, moves lets the cloth fall in each motion, rig binds both to her
# bones, light thins the points where the eye loses nothing, check wears them in every clip, a quarter
# of the clips in each of four at once. The result is work/maid-<outfit>.glb; copy it yourself.
# PYTHON needs numpy and scipy.
set -eu
cd "$(dirname "$0")"
export PYTHONDONTWRITEBYTECODE=1
py=${PYTHON:-python3}
outfit=${1:-}
from=${2:-tailor}
case "$outfit" in knit|duffle) ;; *) echo "knit or duffle" >&2; exit 2;; esac
case "$from" in tailor|moves|rig) ;; *) echo "tailor, moves or rig" >&2; exit 2;; esac
mkdir -p work
maid=work/$outfit-maid.glb
bun open.ts ../../../../web/public/avatars/maid.glb "$maid"
if [ "$from" = tailor ]; then
	OUTFIT=$outfit W="$PWD/work" bun ../../tools/blender.ts --background --factory-startup --python-exit-code 1 --python tailor.py
	from=moves
fi
if [ "$from" = moves ]; then
	"$py" moves.py "$maid" "work/$outfit.npz" "work/$outfit-moves.npz"
fi
"$py" rig.py "$maid" "work/$outfit.npz" "work/$outfit-moves.npz" "work/$outfit-rig.glb"
bun light.ts "work/$outfit-rig.glb" "work/$outfit-light.glb" "$maid"
bun open.ts ../../../../web/public/avatars/cockpit.glb work/cockpit.glb
running=
for share in 0/4 1/4 2/4 3/4; do
	"$py" check.py "$maid" "work/$outfit-light.glb" "work/$outfit.npz" work/cockpit.glb "$share" &
	running="$running $!"
done
bad=0
for one in $running; do wait "$one" || bad=1; done
[ "$bad" = 0 ] || exit 1
bun pack.ts "work/$outfit-light.glb" "work/maid-$outfit.glb"
