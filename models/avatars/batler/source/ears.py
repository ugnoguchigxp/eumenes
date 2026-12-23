from physiognomy import *
# Ear profile in the sagittal projection. From the top of helix clockwise.
ear_profile=[
 (1072.4,72.23),(1076.66,73.74),(1079.49,77.23),(1080.45,82.11),
 (1079.74,87.4),(1077.43,92.19),(1073.82,96.1),(1069.6,99.82),
 (1066.24,100.88),(1063.12,99.26),(1061.13,94.6),(1059.65,90.94),
 (1058.54,86.6),(1058.99,82.02),(1061.53,78.54),(1066.66,74.16)]
def ear(s):
    group('01  /  Ears')
    suf=suffix(s)
    pts=sample(ear_profile,8,True)
    cd,ch=1068.31,85.72
    def shape(d,h,r):
        # Planes for conchal bowl, antitragus, antihelix, lobule and rolled rim.
        root=33.79+.322*(d-1069.)-.107*(h-85.5)
        rolled=1.76*ga(r-.881,.092)*ease(98.5,91.4,h)
        upper=1.74*ga(r-.565,.121)*ease(94.,85.,h)
        hollow=1.52*ga(r-.728,.092)*ease(95,85,h)
        hollow+=1.52*ga(d-1066.68,2.64)*ga(h-86.56,4.69)
        hollow+=.96*ga(d-1067.47,1.45)*ga(h-76.51,2.5)
        bowl=.97*ga(d-1072.72,1.76)*ga(h-85.,3.83)
        bowl+=1.97*ga(h-80.42-.51*(d-1067),1.16)*ga(d-1069.51,4.71)
        bowl+=1.47*ga(h-91.41+.48*(d-1067),1.23)*ga(d-1068.51,4.46)
        bowl+=1.14*ga(d-1071.21-.39*(h-79),1.13)*ga(h-79.81,3.36)
        bowl+=.78*ga(d-1069.79+.15*(h-78),1.47)*ga(h-77.62,1.91)
        bowl+=1.16*ga(d-1067.06,1.43)*ga(h-88.04,2.67)
        hollow+=.72*ga(d-1070.11,2.35)*ga(h-86.46,2.36)
        lobe=1.3*ga(d-1066.4,3.31)*ga(h-96.88,3.26)
        bump=rolled+upper+bowl+lobe-hollow
        x=root+1.41+1.49*sqrt(max(0,1-r*r))+bump
        shade=clamp(.165*hollow-.04*bump+.091*ga(d-1067.,4.5))
        shade+=.547*ga(d-1065.58+.43*(h-86.81),1.29)*ga(h-87.01,3.42)
        shade+=.61*ga(r-.731,.094)*ease(91.,75.,h)
        shade+=.41*ga(d-1071.,1.64)*ga(h-86.26,2.32)
        shade+=.417*ga(h-89.52+.36*(d-1066.31),1.13)*ga(d-1066.41,1.96)
        shade+=.57*ga(h-82.16-.51*(d-1067.),1.22)*ga(d-1070.6,4.51)
        tint=lerp3(color('e5af90'),color('632d1c'),min(1,shade*1.38))
        return (CX+s*x,d,h),tint
    rows=[];colors=[]
    for r in [.012]+seq(.04,.99,41)+[1.]:
        row=[]
        for d,h in pts:
            v,c=shape(mix(cd,d,r),mix(ch,h,r),r)
            row.append(v)
            colors.append(c)
        rows.append(row)
    for r in [.997,.95,.825,.65,.41,.19,.03]:
        row=[]
        for d,h in pts:
            d=mix(cd,d,r);h=mix(ch,h,r)
            root=33.79+.322*(d-1069.)-.107*(h-85.5)
            x=root+.84-6.65*sqrt(1-r*r)+.73*ga(r-.82,.062)
            row.append((CX+s*x,d,h))
            colors.append(lerp3(color('daa386'),color('79412f'),.84*ga(r-.62,.17)))
        rows.append(row)
    grid('01  Auricle • folded helix'+suf,rows,'dermis',True,caps=True,orient=True,colors=colors,sub=1)
    ball('02  Tragus'+suf,(CX+s*32.75,1061.68,87.53),(1.82,2.27,3.86),'ear',24,18)
