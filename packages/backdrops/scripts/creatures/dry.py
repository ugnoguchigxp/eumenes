"""python3 dry.py <ID> : Blender を起動せずに、つないで作る体（finish.py を使う物）の式を少ない点で動かして調べる。
make.ts が Blender の前に必ず通す。調べること：部品の寸法と数でない値、点数を2倍にした時のメモリーの伸び（n×n の表を見つける）。"""
import sys, os, types, tracemalloc, importlib.util
from unittest.mock import MagicMock
import numpy as np
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
os.environ.setdefault("UNDERSEA_LIMIT_GB", "1.5")
for n in ("bpy", "bmesh", "mathutils", "mathutils.kdtree", "mathutils.bvhtree"):
    sys.modules[n] = MagicMock()
import lib
class Made:
    def __init__(self, name, verts): self.name = name; self.v = np.asarray(verts, float); self.data = types.SimpleNamespace(vertices=verts)
lib.new_object = lambda name, verts, faces, closed=False: Made(name, verts)
lib.positions = lambda o: o.v
lib.fresh = lambda *_: None
import finish
bad = []
def check(name, stage, parts, coarse, fine, paint, chart, uv, rig, weights, clips, near, far, voxel=0.0019, glow=None, **_):
    v = np.concatenate([o.v for o, a, k in parts]); attr = np.concatenate([a for o, a, k in parts])
    part = np.concatenate([np.full(len(o.v), k) for o, a, k in parts])
    if len(attr) != len(v): bad.append("部品の点と attr の数が合わない"); return
    if not np.isfinite(v).all(): bad.append("部品に数でない値がある"); return
    size = v.max(axis=0) - v.min(axis=0)
    if size.max() >= 2.0 or voxel < 0.0015: bad.append(f"大きさ {size} かボクセル {voxel} が想定の外"); return
    rng = np.random.default_rng(1)
    calls = {"coarse": coarse, "fine": fine, "paint": paint, "weights": weights}
    if glow: calls["glow"] = glow
    for label, f in calls.items():
        peak = []
        for n in (1000, 2000):
            i = rng.choice(len(v), n); p = v[i] + rng.normal(0, 1e-4, (n, 3))
            tracemalloc.start()
            try: out = f(p, part[i], attr[i])
            except Exception as e: bad.append(f"{label}: {type(e).__name__}: {str(e)[:160]}"); tracemalloc.stop(); break
            peak.append(tracemalloc.get_traced_memory()[1]); tracemalloc.stop()
            shape = np.shape(out) if label != "weights" else None
            if label in ("coarse", "fine") and shape not in ((n,), ()): bad.append(f"{label} の形 {shape} が ({n},) でない"); break
            if label in ("paint", "glow") and shape != (n, 3): bad.append(f"{label} の形 {shape} が ({n}, 3) でない"); break
        if len(peak) == 2 and peak[1] > 3 * peak[0] and peak[1] > 8e6: bad.append(f"{label}: 点数2倍でメモリーが {peak[1] / peak[0]:.1f}倍（n×n の表を作っている）")
finish.finish = check
ID = sys.argv[1]; sys.argv = [ID + ".py", "--", "full"]
if "import finish" in open(os.path.join(HERE, ID + ".py")).read():
    spec = importlib.util.spec_from_file_location("dry_" + ID.replace("-", "_"), os.path.join(HERE, ID + ".py"))
    spec.loader.exec_module(importlib.util.module_from_spec(spec))
for b in bad: print("[dry] ✗", b)
sys.exit(1 if bad else 0)
