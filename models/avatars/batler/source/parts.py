"""Plate of corresponding crops. Each pair uses one fixed rectangle from the three views."""
from sheet import *
def plate():
    k=4
    im,txt,line=paper(1100,450,k)
    txt(16,20,'batler',19,heavy=True)
    txt(82,21,'細部の比較',11,jp=True,heavy=True)
    txt(1084,22,'各組の左が原図、右が同じモデルの平行投影です。全箇所を同じ倍率で表示しています。',8,jp=True,color=secondary,anchor='rm')
    line(16,38,1084)
    width=171; height=163
    regions=[
        ('顔と前髪',0,0,2), ('横顔と耳',1,4,2), ('後頭部と襟足',2,0,2),
        ('襟とネクタイ',0,0,118), ('袖口と指先',1,-20,400), ('革靴と裾',1,-36,814)]
    for i,(label,j,offset,y) in enumerate(regions):
        start=16+363*(i%3);top=65+(i//3)*201
        x=208+offset-width//2
        _,mod,orig=images(j)
        txt(start,top-12,label,9,jp=True,heavy=True)
        txt(start+width-6,top-12,'原図',7,jp=True,color=secondary,anchor='rm')
        txt(start+width+6,top-12,'モデル',7,jp=True,heavy=True,color=accent)
        crop=(x,y,x+width,y+height)
        orig=orig.crop(crop).resize((width*k,height*k),Image.Resampling.LANCZOS)
        im.paste(orig,(k*start,k*top))
        bg=frontdrop(width*k,height*k)
        mod=mod.resize((416*k,1024*k),Image.Resampling.LANCZOS).crop(tuple(v*k for v in crop))
        place(bg,mod,0,0)
        im.paste(bg,(k*(start+width),k*top))
    line(16,437,1084)
    target=P/'checks';target.mkdir(exist_ok=True)
    im.save(target/'parts.png',compress_level=5)
    print('checks/parts.png',im.size,flush=True)
if __name__=='__main__':plate()
