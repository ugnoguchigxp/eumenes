"""python3 -B dry.py [ID…] : Blender を起動せずに、形と動きの計算が最後まで通るかを確かめる（順番待ちをしないため）。"""
import sys, types, math
import numpy as np
class Quaternion:
    def __init__(self, a=(1, 0, 0, 0), angle=None):
        if angle is None: self.q = np.array(a, float)
        else: v = np.array(a, float); v /= np.linalg.norm(v); self.q = np.r_[math.cos(angle / 2), v * math.sin(angle / 2)]
    def __matmul__(self, o):
        a, b = self.q, o.q; return Quaternion(np.r_[a[0]*b[0] - a[1:] @ b[1:], a[0]*b[1:] + b[0]*a[1:] + np.cross(a[1:], b[1:])])
    def inverted(self): return Quaternion(self.q * [1, -1, -1, -1])
    def copy(self): return Quaternion(self.q)
    def __iter__(self): return iter(self.q)
bpy, mathutils = types.ModuleType("bpy"), types.ModuleType("mathutils"); mathutils.Quaternion = Quaternion; mathutils.Vector = lambda v: np.array(v, float)
sys.modules.update(bpy=bpy, mathutils=mathutils)
ids = sys.argv[1:]; sys.argv = ["dry", "--", *ids]
import kit, birds, ground
def armature(name, bones, clips, objects):
    names = {b[0] for b in bones}
    for _, w in objects:
        assert np.isfinite(np.array(w.p, float)).all(), "形に数でない値"
        for held in w.w: assert set(held) <= names and sum(held.values()) > .5, f"重み {held}"
    for c in clips:
        for tracks in (c.turns, c.moves, c.sizes):
            for n, keys in tracks.items():
                assert n in names, f"{c.name}: 骨 {n} がない"
                t = [k[0] for k in keys]; assert all(b > a for a, b in zip(t, t[1:])), f"{c.name}/{n}: 時刻が前後する {t}"
                assert abs(t[0]) < 1e-9 and abs(t[-1] - c.seconds) < 1e-6, f"{c.name}/{n}: 端がそろわない"
                a, b = (np.array(list(keys[i][1])) for i in (0, -1)); assert min(abs(a - b).max(), abs(a + b).max()) < 1e-3, f"{c.name}/{n}: 最初と最後が違う"
for m in (birds, ground):
    m.fresh = m.write = lambda *a: None; m.material = lambda *a: None; m.armature = armature
kit.Weave.object = lambda self, *a: None
import builtins, io; real = builtins.open
builtins.open = lambda f, mode="r", *a, **k: io.StringIO() if "w" in mode else real(f, mode, *a, **k)
bad = 0
for n in ids or [*birds.BIRDS, *ground.GROUND]:
    try: (ground.make_ground if n in ground.GROUND else birds.make)(n)
    except (SystemExit, Exception) as e: bad += 1; print(f"✗ {n}: {type(e).__name__} {e}")
sys.exit(bad)
