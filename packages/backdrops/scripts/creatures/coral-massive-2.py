"""塊状サンゴ2（低い山が3つ寄る）。bun make.ts coral-massive-2"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from coral_massive import *
build("coral-massive-2", 23, [((0.19, 0.03, 0.12), 0.29, 0.95), ((-0.17, 0.17, 0.08), 0.27, 0.85), ((-0.10, -0.20, 0.06), 0.24, 0.9)],
      ridge=(0.56, 0.63, 0.52), furrow=(0.32, 0.39, 0.33), size=128, apart=0.115)
