import hashlib
import json
import os
import sys
from pathlib import Path

import numpy as np
from complexion import complexion
from curl import animate_curl
from io3d import D
from lab import activities, remove_nose_light
from model import Model
from nape import strands
from shape import controls, dress, expressions, tailor
from stride import cycle

if (
    hashlib.sha256(Path(os.environ["SRC"]).read_bytes()).hexdigest()
    != "bcb23d280d91089af680b4a46a8e49e53fb04072d6184215cf46a99457bfe4e9"
):
    raise ValueError("Use the original AI-Maid-san_light_Blender.glb.")
m = Model(Path(os.environ["SRC"]))
raw = np.load(D / "guides.npz")
tailor(m)
settings = json.loads(Path(sys.argv[2]).read_text())
complexion(m, settings.get("cheekFade", 0.42), settings.get("lipPink", 0.25))
for name in ["walk", "run"]:
    c = settings[name]
    print(name)
    p, r, knees, t = cycle(m, name, raw[name], c)
    clip = m.emit(name, p, r, 2 / c["stepsPerSecond"], c, expressions(m, name, t))
    dress(m, clip, p, r, knees, t, name == "run")
controls(m)
activities(m)
animate_curl(m, settings.get("curlSway", 0.82))
strands(m)
remove_nose_light(m)
m.save(Path(sys.argv[1]))
