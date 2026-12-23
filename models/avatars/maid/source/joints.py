"""Inspect neighbouring pieces at selected seams. Layer overlap is expected."""
from pathlib import Path
import bpy,sys,os,json,numpy as np
from mathutils.bvhtree import BVHTree
from functools import lru_cache
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from core import WORK
sc=bpy.context.scene
dg=bpy.context.evaluated_depsgraph_get()
@lru_cache(maxsize=24)
def surface(key):
    o=sc.objects[key].evaluated_get(dg)
    me=o.to_mesh();size=len(me.vertices)
    coords=np.empty(3*size,'f');me.vertices.foreach_get('co',coords)
    v=coords.reshape(-1,3)+np.array(o.matrix_world.translation)
    assert np.allclose(np.array(o.matrix_world.to_3x3()),np.eye(3))
    faces=np.empty(3*len(me.loop_triangles),'i')
    me.loop_triangles.foreach_get('vertices',faces)
    o.to_mesh_clear()
    return BVHTree.FromPolygons(v.tolist(),faces.reshape(-1,3).tolist(),all_triangles=True),v
probes=[]
def test(a,b):
    sa,v=surface(a);sb,w=surface(b)
    hit=bool(sa.overlap(sb))
    # Vertex-to-surface measurement provides an upper bound on actual clearance.
    mm=0 if hit else min(min(sb.find_nearest(p)[3] for p in v),min(sa.find_nearest(p)[3] for p in w))*1000.
    probes.append(dict(a=a,b=b,cross=hit,gapUpperBoundMm=round(mm,5)))
    if not hit:print(a,'to',b,round(mm,4),flush=True)
test('Cap • gathered linen','Alice band • velvet')
test('Pin • mounting','Rose star • chased gold bezel')
test('Pin • mounting','Fringe • temple veil.R')
test('Rose star • brilliant','Rose star • chased gold bezel')
test('Brooch • brilliant','Brooch • chased gold bezel')
test('Brooch • mounting','Brooch • chased gold bezel')
test('Brooch • mounting','Spruce • wrap')
test('Waist • silk sash','Dress • bodice')
test('Waist • silk sash','Dress • 16 pressed pleats')
test('Waist • silk sash','Apron • gathered front')
test('Waist • silk sash','Sash • centre wrap')
for i in range(1,7):
    test('Button • seat %02d'%i,'Pearl • %02d'%i)
    test('Button • seat %02d'%i,'Dress • front placket')
for s in ('.L','.R'):
    test('Sash • centre wrap','Waist • fan'+s)
    test('Waist • fan'+s,'Sash • hanging end'+s)
    test('Spruce • wing'+s,'Spruce • wrap')
    test('Sleeve • puff'+s,'Dress • bodice')
    test('Sleeve • puff'+s,'Sleeve • fitted'+s)
    test('Sleeve • fitted'+s,'Cuff • starched'+s)
    test('Hand • palm and five digits'+s,'Sleeve • fitted'+s)
    for i in range(2):
        test('Cufflink • surround '+str(i)+s,'Cuff • starched'+s)
        test('Cufflink • dome '+str(i)+s,'Cufflink • surround '+str(i)+s)
    for n in ['Thumb','Index','Middle','Ring','Little']:
        test('Nail • '+n+s,'Hand • palm and five digits'+s)
    test('Shoe • sole'+s,'Shoe • vamp and quarters'+s)
    test('Heel • block'+s,'Shoe • sole'+s)
    test('Heel • lift'+s,'Heel • block'+s)
    test('Mary Jane • strap'+s,'Shoe • vamp and quarters'+s)
    test('Buckle • frame'+s,'Buckle • anchor'+s)
    test('Buckle • keeper'+s,'Buckle • frame'+s)
# Verify that vowel shapes can be freely combined with blinks on the base face.
me=sc.objects['Face'].data
def co(k):
    arr=np.empty(3*len(me.vertices),'f');me.shape_keys.key_blocks[k].data.foreach_get('co',arr)
    return arr.reshape(-1,3).astype('d')
base=co('Basis')
blink=co('Blink')-base
L,R=co('Blink.L')-base,co('Blink.R')-base
assert np.allclose(blink,L+R,atol=1e-7)
def moves(delta):return np.linalg.norm(delta,axis=1)>1e-7
overlap={key:int((moves(blink)&moves(co(key)-base)).sum()) for key in ['Talk','A','I','U','E','O']}
print('Blinks share vertices with lip shapes',overlap)
assert max(overlap.values())==0 and not (moves(L)&moves(R)).any()
print(len(probes),'paired tests',sum(x['cross'] for x in probes),'contacts')
(WORK/'joints.json').write_text(json.dumps(dict(pairs=probes,blinkEqualsLeftPlusRight=True,verticesMovingForBothBlinkAndMouth=overlap),indent=2,ensure_ascii=False)+'\n')
