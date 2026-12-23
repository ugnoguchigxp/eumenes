"""イカ。blender --background --factory-startup --python squid.py"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from squids import *
fresh(".")
s = Sheet((256, 256), rough=0.42, normal=False)
R, swimming = squid("squid", s, dict(
    mantle=[(0, 0.0), (0.012, 0.012), (0.05, 0.028), (0.12, 0.044), (0.22, 0.056), (0.34, 0.061), (0.44, 0.059), (0.50, 0.055)],
    collar=0.50, rings=[0, 0.03, 0.10, 0.20, 0.32, 0.46, 0.60, 0.74, 0.84, 0.90, 0.955, 1.0], round=10,
    head=[(0.46, 0.030), (0.50, 0.036), (0.535, 0.040), (0.565, 0.038), (0.60, 0.030), (0.615, 0.022)], head_from=0.47, head_to=0.612, arms_from=0.590,
    fin=(0.035, 0.35, 0.145), fin_lead=0.36, fin_trail=0.44, fin_curve=(0.9, 1.0), fin_thick=0.016, fin_mesh=(6, 8),
    eye_round=9, arm_round=4, eye=0.0215, eye_at=0.545, eye_sunk=0.45, iris=(0.62, 0.60, 0.50), funnel=0.013, crown=0.0215,
    arms=[0.20, 0.235, 0.275, 0.25], arm_r=(0.0100, 0.0016), arm_mesh=7, arm_bones=2, arm_far=3,
    tentacle=0.40, tentacle_r=(0.0055, 0.0032), tentacle_mesh=10, tentacle_bones=2, club=0.0050,
    inner=0.5, suckers=16, rough=1.0, cloud=16.0, dots=150.0,
    colours=[(0.66, 0.47, 0.42), (0.80, 0.72, 0.67), (0.43, 0.24, 0.22)]))
s.finish("squid", R, [Clip("swim", 2.4, 16, swimming(1.0, 0.34, 0.42))])
