"""塊状サンゴ1（一つ山）。bun make.ts coral-massive-1"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_massive import *
build("coral-massive-1", 11, [((0.0, 0.0, 0.17), 0.46, 0.78), ((0.13, -0.08, 0.2), 0.30, 0.95)],
      ridge=(0.66, 0.61, 0.45), furrow=(0.37, 0.32, 0.24), size=128, depth=0.017)
