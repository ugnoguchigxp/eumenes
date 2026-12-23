"""Lay out the Blender-rendered views, without moving any body part.
Uses the same pixel grid, origin and scale for the three orthographic views.
All visible character pixels in batler_3views come from the saved scene.
"""
from pathlib import Path
import os, sys, json, math
import numpy as np
from PIL import Image, ImageFont, ImageDraw, ImageOps, PngImagePlugin
from fit import W,S,D,cams,images,summarize
P=Path(os.getenv('PUBLISH',D))
P.mkdir(parents=True,exist_ok=True)
ink=(38,36,44);secondary=(98,90,87)
background=(231,226,220)
accent=(8,110,113)
def save(im,title,text):
    info=PngImagePlugin.PngInfo()
    info.add_text('Title','batler | '+text)
    info.add_text('Software','Blender Cycles | batler')
    path=P/(title+'.png')
    im.save(path,pnginfo=info,compress_level=5)
    print(path.name,im.size,flush=True)
def rgba(name):
    return Image.open(W/(name+'.png')).convert('RGBA')
def frontdrop(w,h,org=(200,190,186),lift=4.,grain=.38):
    # Warm grey field with a restrained light falloff.
    x=(np.arange(w,dtype='f')+.5)/w
    y=(np.arange(h,dtype='f')[:,None]+.5)/h
    a=lift*(.44-1.33*((x-.53)**2+.86*(y-.46)**2))-.7*y
    a+=np.random.default_rng(5113).normal(0,grain,(h,w)).astype('f')
    rgb=np.clip(np.rint((a[:,:,None]+np.array(org,dtype='f'))),0,255).astype('uint8')
    return Image.fromarray(rgb)
def place(bg,im,x,y):
    bg.paste(im,(round(x),round(y)),im.getchannel('A'))
def guides(im,k,margin=18):
    lines=ImageDraw.Draw(im,'RGBA')
    for y in [46.5,162.5,336.5,538.5,681.5,960.5]:
        lines.line((round(margin*k),round(y*k),im.width-round(margin*k),round(y*k)),(63,53,52,65),width=max(1,round(.69*k)))
def ground(im,cx,k,view):
    box=(0,round(934*k),im.width,round(982*k))
    a=np.asarray(im.crop(box)).astype('f')
    x=(np.arange(a.shape[1],dtype='f')+.5)/k-cx
    y=(np.arange(a.shape[0],dtype='f')[:,None]+.5)/k+934
    def sm(x0,y0,sx,sy):
        return np.exp(-np.square((x-x0)/sx)-np.square((y-y0)/sy))
    s=np.zeros(a.shape[:2],dtype='f')
    if view==1:
        s+=.111*sm(-32,961.61,101,5.44)+.133*sm(-34,962.37,75,2.4)
        s+=.397*sm(-58.1,963.39,34,1.43)+.328*sm(13,963.37,19,1.19)
        s+=.38*sm(-59,963.35,32,.61)+.35*sm(14,963.32,22,.68)
    else:
        s+=.095*sm(0,961.48,124,4.62)
        for d in (-1,1):
            s+=.152*sm(d*57.7,962.41,43.,3.16)+.157*sm(d*60,963.18,34.,1.41)
            s+=.422*sm(d*56,963.3,25.,1.06)+.35*sm(d*58,963.35,25.,.55)
    tone=np.array([.907,.934,.958],dtype='f')
    a*=1.-np.minimum(.89,s)[:,:,None]*tone
    im.paste(Image.fromarray(a.astype('uint8')),box)
def sheet():
    k=rgba('Front').height/1024.
    layout=frontdrop(round(1040*k),round(1024*k))
    guides(layout,k)
    for i,(name,c,_) in enumerate(cams):
        loc=(205,541,835)[i]
        ground(layout,loc,k,i)
        char=rgba(c)
        assert char.size==(round(416*k),round(1024*k))
        place(layout,char,(loc-208)*k,0)
    save(layout,'batler_3views','Three orthographic views')
    preview=layout.copy()
    preview.thumbnail((1560,1536),Image.Resampling.LANCZOS)
    preview.save(W/'trio-check.png')

def font(sz,jp=False,heavy=False):
    paths=Path('/System/Library/Fonts')
    if jp:
        f=next(paths.glob('*角*W'+('6' if heavy else '4')+'.ttc'),None)
        if f:return ImageFont.truetype(str(f),sz,index=0)
        return ImageFont.truetype(os.environ['JAPANESE_FONT'],sz)
    f=paths/'Avenir Next.ttc'
    if f.exists():return ImageFont.truetype(str(f),sz,index=2 if heavy else 5)
    return ImageFont.truetype('DejaVuSans-Bold.ttf' if heavy else 'DejaVuSans.ttf',sz)
def paper(width,height,k=2):
    im=Image.new('RGB',(width*k,height*k),(245,242,236))
    draw=ImageDraw.Draw(im)
    def txt(x,y,val,size=15,jp=False,heavy=False,color=ink,anchor='lm'):
        draw.text((x*k,y*k),val,font=font(round(size*k),jp,heavy),fill=color,anchor=anchor)
    def line(x0,y,x1,color=(182,175,163),width=.66):
        draw.line((round(x0*k),round(y*k),round(x1*k),round(y*k)),fill=color,width=max(1,round(width*k)))
    return im,txt,line
def compare(r):
    k=2
    im,txt,line=paper(2072,1194,k)
    txt(30,38,'batler',35,False,True)
    txt(154,40,'三面図の比較',19,True,True)
    txt(2042,41,'各組の左が原図、右が同じモデルの平行投影です。',16,True,False,secondary,'rm')
    line(30,70,2042)
    start=30
    for idx,(key,c,_) in enumerate(cams):
        view=('正面','側面','背面')[idx]
        w=(378,226,378)[idx];center=start+w
        _,mod,orig=images(idx)
        txt(start+14,96,view,16,True,True)
        txt(center-w/2,96,'原図',14,True,False,secondary,'mm')
        txt(center+w/2,96,'モデル',14,True,True,accent,'mm')
        src=orig.crop((208-w//2,0,208+w//2,1024)).resize((k*w,1024*k),Image.Resampling.LANCZOS)
        im.paste(src,(k*start,k*116))
        bg=frontdrop(w*k,1024*k)
        guides(bg,k,0)
        ground(bg,w//2,k,idx)
        render=mod.resize((416*k,1024*k),Image.Resampling.LANCZOS)
        place(bg,render,k*(w//2-208),0)
        im.paste(bg,(k*center,k*116))
        reg=r[key]['all']
        txt(center,1165,'輪郭間の平均距離  %.2f px     ／     シルエットの IoU  %.1f%%'%(reg['px_mean'],reg['IoU']),14,True,False,secondary,'mm')
        start+=w*2+24
    save(im,'batler_compare','Source and rendered model')
def trace(r):
    k=2
    im,txt,line=paper(1144,1248,k)
    txt(30,36,'batler',31,False,True)
    txt(143,38,'輪郭の重ね合わせ',18,True,True)
    colors=[(44,44,57),(205,80,51),(0,139,144)]
    pen=ImageDraw.Draw(im)
    for x,label,col in zip((708,827,973),('一致','原図のみ','モデルのみ'),colors):
        pen.rectangle((x*k,31*k,(x+14)*k,45*k),fill=col)
        txt(x+23,38,label,14,True,False)
    line(30,70,1114)
    centers=(227,574,917)
    for idx,(key,c,_) in enumerate(cams):
        center=centers[idx]
        txt(center,95,('正面','側面','背面')[idx],16,True,True,ink,'mm')
        m,im_3d,_=images(idx)
        alpha=im_3d.getchannel('A').resize((416*k,1024*k),Image.Resampling.LANCZOS)
        rr=np.array(alpha)>127
        ref=np.repeat(np.repeat(m,k,0),k,1)
        tile=np.full((1024*k,416*k,3),[229,223,215],dtype='uint8')
        for f,tint in zip([rr&ref,ref&~rr,~ref&rr],colors):tile[f]=tint
        w=(197,136,197)[idx]
        x=(208-w)*k
        im.paste(Image.fromarray(tile[:,x:x+2*w*k]),((center-w)*k,116*k))
        info=r[key]['all']
        txt(center,1162,'IoU  %.1f%%    /    %.2f px'%(info['IoU'],info['px_mean']),18,False,True,ink,'mm')
    line(30,1187,1114)
    txt(32,1213,'IoU はシルエットが重なる面積を両者の和集合で割った値です。距離は原図の解像度で測った輪郭間の双方向平均です。',13,True,False,secondary)
    save(im,'batler_trace','Silhouette overlay')
def report():
    summarize(0,True)
    r=json.loads((W/'fit.json').read_text())
    compare(r);trace(r)
def composed(name,size=None,paper=(202,193,188),lift=13.,cx=.5,cy=.5):
    im=rgba(name)
    if size:
        im=ImageOps.fit(im,size,method=Image.Resampling.LANCZOS,centering=(cx,cy))
    backdrop=frontdrop(im.width,im.height,paper,lift)
    place(backdrop,im,0,0)
    return backdrop
def details():
    # A three-quarter view and individual close views from the very same mesh.
    w=1504;h=1800;g=12
    right=1440;top=926
    canvas=Image.new('RGB',(w+right+g,h),(240,236,231))
    canvas.paste(composed('Bust',(w,h),(197,186,179),18,cy=.24))
    canvas.paste(composed('Finishing',(796,top)),(w+g,0))
    canvas.paste(composed('Wrist',(right-796-g,top),paper=(207,198,191)),(w+796+2*g,0))
    canvas.paste(composed('Oxfords',(right,h-g-top),paper=(185,176,169),lift=20),(w+g,top+g))
    save(canvas,'batler_details','Portrait and fittings')
    # Constrain to the same scale across different cameras.
    sizes=[('Study',1180),('StudySide',1330),('StudyBack',1180)]
    portrait=Image.new('RGB',(sum(v for _,v in sizes),1360),(231,225,216))
    x0=0
    for name,width in sizes:
        im=composed(name,(width,1360),paper=(197,186,179),lift=13)
        portrait.paste(im,(x0,0));x0+=width
    save(portrait,'batler_head','Orthographic head study')
def angles():
    imgs=['Three-quarter','Reverse-view']
    field=frontdrop(1780,2286,org=(203,193,187),lift=11.3)
    for i,im in enumerate(imgs):
        a=rgba(im)
        dx=i*876+452
        alpha=np.asarray(a.getchannel('A'))
        bottom=np.where(alpha>153)[0].max()
        xs=np.where(np.max(alpha[bottom-55:bottom+1],axis=0)>125)[0]
        segment=np.split(xs,np.where(np.diff(xs)>1)[0]+1)
        lo=max(0,bottom-69);hi=min(bottom+59,field.height)
        mat=np.asarray(field.crop((0,lo,field.width,hi))).astype('f')
        u=np.arange(field.width)[None,:]-dx+a.width/2
        v=np.arange(lo,hi)[:,None]-bottom
        for leg in segment:
            if len(leg)<25:continue
            cx=(leg[0]+leg[-1])/2
            extent=(leg[-1]-leg[0])/2
            sy=np.where(alpha[:,leg]>145)[0].max()-bottom
            fog=.24*np.exp(-np.square((u-cx)/extent)-np.square((v-sy)/6.44))
            fog+=.13*np.exp(-np.square((u-cx)/(extent*1.4))-np.square((v-sy)/13.6))
            mat*=1.-fog[:,:,None]
        field.paste(Image.fromarray(mat.astype('uint8')),(0,lo))
        place(field,a,dx-a.width/2,0)
    save(field,'batler_angles','Alternative angles')
if __name__=='__main__':
    parts=set(sys.argv[1:]) or {'sheet','report','details','angles'}
    if 'sheet' in parts:sheet()
    if 'report' in parts:report()
    if 'details' in parts:details()
    if 'angles' in parts:angles()
