import ctypes as ct
import json
import os
import sys
from pathlib import Path

import numpy as np
from model import COLLECTIONS, Model, morph_weights

lib = ct.CDLL(os.environ["COLLISION_LIB"])
pt = ct.c_void_p
lib.init.argtypes = [ct.c_int, pt, pt]
lib.init.restype = pt
lib.refit.argtypes = [pt, pt]
lib.refit.restype = None
lib.release.argtypes = [pt]
lib.release.restype = None
lib.gap.argtypes = [pt, pt, pt]
lib.gap.restype = ct.c_double


class Surface:
    def __init__(self, mesh):
        self.mesh = mesh
        self.positions = np.ascontiguousarray(mesh.v, dtype=np.float64)
        self.h = lib.init(
            len(mesh.tri),
            mesh.tri.ctypes.data,
            self.positions.ctypes.data,
        )

    def update(self, M, weights=None):
        self.pts = self.mesh.skin(M, weights)
        lib.refit(self.h, self.pts.ctypes.data)

    def info(self, i):
        tri = self.mesh.tri[i]
        return [int(self.mesh.k[tri[0]]), self.mesh.v[tri].mean(0).round(1).tolist()]

    def close(self):
        lib.release(self.h)

    def gap(self, other):
        ix = np.zeros(3, dtype="int32")
        d = lib.gap(self.h, other.h, ix.ctypes.data)
        return round(d, 5), int(ix[2]), self.info(ix[0]), other.info(ix[1])


def check(m, frames=None, pairs=None):
    if pairs is None:
        pairs = [
            "arms skirt",
            "tails skirt",
            "loops skirt",
            "legs skirt",
            "arms tails",
            "arms loops",
            "shoeL shoeR",
            "legL legR",
            "shoeL legR",
            "shoeR legL",
            "knot skirt",
        ]
    meshes = {k: Surface(m.mesh(COLLECTIONS[k])) for k in set(" ".join(pairs).split())}
    shoes = m.mesh(COLLECTIONS["shoes"])
    results = {}
    for clip in m.g["animations"]:
        if clip["name"] not in {"motion_walk", "motion_run"} and not clip["name"].startswith("motion_lab_"):
            continue
        length = max(m.g["accessors"][s["input"]]["max"][0] for s in clip["samplers"])
        n = frames or round(length * (48 if clip["name"].startswith("motion_lab_") else 192))
        t = np.arange(n) * length / n
        world = m.read_clip(clip, t)
        result = {k: [] for k in pairs}
        floor = []
        for M, weights in zip(m.matrices(world), morph_weights(m, clip, t)):
            for s in meshes.values():
                s.update(M, weights)
            for k in pairs:
                a, b = k.split()
                result[k].append(meshes[a].gap(meshes[b]))
            v = shoes.skin(M)
            floor.append([v[shoes.v[:, 0] * s > 0, 1].min() for s in [1, -1]])
        print(clip["name"], "samples", n)
        for k, rows in result.items():
            i = np.argmin([r[0] for r in rows])
            print(
                k,
                "min",
                rows[i][0],
                "at",
                i,
                "touches",
                sum(r[1] > 0 for r in rows),
                "closest",
                rows[i][2:],
            )
        height = world["Hips"][0][:, 1]
        print(
            "hip range",
            round(np.ptp(height), 3),
            "shoe min/max",
            np.round([np.min(floor), np.max(np.min(floor, axis=-1))], 3),
            "both airborne %",
            round(100 * np.mean(np.min(floor, axis=-1) > 2)),
        )
        results[clip["name"]] = {
            "samples": n,
            "hip_mm": height.round(3).tolist(),
            "floor_mm": np.round(floor, 4).tolist(),
            "pairs": result,
        }
    for s in meshes.values():
        s.close()
    return results


if __name__ == "__main__":
    path = Path(sys.argv[1])
    m = Model(path)
    result = check(m, int(sys.argv[2]) if len(sys.argv) > 2 else None)
    for mode, item in result.items():
        for pair, rows in item["pairs"].items():
            if any(count or d <= 0 for d, count, *_ in rows):
                raise ValueError(f"{mode} — {pair} collision")
        if min(min(v) for v in item["floor_mm"]) < -0.6:
            raise ValueError(f"{mode} floor")
        if mode == "motion_walk" and max(min(v) for v in item["floor_mm"]) > 0.6:
            raise ValueError("Walk lost support")
        if mode == "motion_run" and max(min(v) for v in item["floor_mm"]) < 4:
            raise ValueError("Missing flight phase")
    if len(sys.argv) > 3:
        Path(sys.argv[3]).write_text(json.dumps(result))
