"""ダイオウイカ。blender --background --factory-startup --python giantsquid.py"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from squids import *
fresh(".")
s = Sheet((512, 512), (256, 256), rough=0.38)
R, swimming = squid("giantsquid", s, dict(
    mantle=[(0, 0.0), (0.008, 0.007), (0.03, 0.016), (0.08, 0.029), (0.14, 0.038), (0.21, 0.042), (0.27, 0.040), (0.31, 0.037)],
    collar=0.31, rings=[0, 0.02, 0.06, 0.12, 0.20, 0.29, 0.39, 0.50, 0.61, 0.72, 0.82, 0.90, 0.955, 1.0], round=18,
    head=[(0.285, 0.020), (0.31, 0.027), (0.335, 0.031), (0.365, 0.031), (0.395, 0.026), (0.41, 0.020)], head_from=0.29, head_to=0.408, arms_from=0.392,
    fin=(0.010, 0.165, 0.078), fin_lead=0.34, fin_trail=0.42, fin_curve=(0.75, 0.85), fin_thick=0.010, fin_mesh=(8, 12),
    eye_round=18, arm_round=5, eye=0.0215, eye_at=0.348, eye_sunk=0.42, iris=(0.60, 0.57, 0.42), funnel=0.0105, crown=0.0175,
    arms=[0.24, 0.27, 0.30, 0.285], arm_r=(0.0098, 0.0014), arm_mesh=15, arm_bones=3, arm_far=4,
    tentacle=0.605, tentacle_r=(0.0048, 0.0028), tentacle_mesh=20, tentacle_bones=4, club=0.0058,
    inner=0.5, suckers=26, rough=1.3, cloud=20.0, dots=210.0,
    colours=[(0.52, 0.33, 0.29), (0.68, 0.56, 0.51), (0.31, 0.16, 0.15)]))
s.finish("giantsquid", R, [Clip("swim", 4.4, 16, swimming(0.9, 0.40, 0.62)), Clip("idle", 7.0, 16, swimming(0.22, 0.30, 0.95))])
