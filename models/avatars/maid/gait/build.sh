#!/bin/sh
# Build a new GLB. Existing files are left intact. PYTHON needs numpy and scipy.
set -eu
[ "$#" -ge 1 ] && [ "$#" -le 2 ] || { echo 'sh build.sh OUTPUT.glb [settings.json]' >&2; exit 2; }
case "$1" in *.glb) ;; *) echo 'Use a new .glb file.' >&2; exit 2;; esac
[ ! -e "$1" ] && [ ! -L "$1" ] || { echo 'Choose an unused output name.' >&2; exit 2; }
src=$(cd "$(dirname "$0")" && pwd)
export SRC="$src/../rig/AI-Maid-san_light_Blender.glb"
export PYTHONDONTWRITEBYTECODE=1
py=${PYTHON:-python3}
tmp=$(mktemp -d "${TMPDIR:-/tmp}/maid-motion.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
trap 'exit 130' HUP INT TERM
export COLLISION_LIB="$tmp/triangles.so"
"$py" "$src/bake.py" "$tmp/baked.glb" "${2:-$src/settings.json}"
if [ "$(uname -s)" = Darwin ] && [ -d /Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk ]; then
 export SDKROOT=/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk
fi
"${CXX:-c++}" -std=c++17 -O3 -shared -fPIC "$src/distance.cpp" -o "$COLLISION_LIB"
"$py" "$src/clearance.py" "$tmp/baked.glb"
if [ "${BLENDER:-0}" = 1 ]; then
 cp -n "$tmp/baked.glb" "$1"
else
 bun "$src/pack.ts" "$tmp/baked.glb" "$tmp/verified.glb"
 cp -n "$tmp/verified.glb" "$1"
fi
