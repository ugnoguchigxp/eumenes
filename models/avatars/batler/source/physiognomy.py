"""3D head construction from the two upright facial projections.
Landmarks in the ruler system of the source turnaround. Independent, continuous
craniofacial surface with brows, eye sockets, alae, vermilion, zygoma, jaw.
"""
from core import *
CX=.46
# h | temple / max half-width | central facial plane | tangent | rear | frontal curvature
cranium=pchip([
 (26.5,.72,1051,1053,1054.3,2.06),(27.4,7.59,1046,1053,1061.31,2.08),
 (29.5,14.64,1038,1053,1071,2.06),(33,20.73,1030.48,1054,1081.85,2.12),
 (38,25.94,1023.4,1055,1089.51,2.19),(43,29.76,1020.24,1055.7,1094,2.26),
 (49,31.86,1018.46,1055.4,1096.69,2.31),(55,33.12,1016.62,1055.05,1098.86,2.37),
 (61,33.97,1015.08,1055.86,1100.32,2.44),(66,34.23,1014.86,1056.2,1100.81,2.48),
 (69.4,34.22,1014.78,1056.39,1100.43,2.55),(71,34.05,1015.19,1056.45,1100,2.5),
 (73,33.9,1016.2,1056.53,1099.81,2.47),(76.6,33.82,1017.24,1056.72,1099.36,2.4),
 (80,33.91,1017.98,1056.85,1098.6,2.34),(84.9,33.8,1018.27,1057.11,1097.51,2.29),
 (89,32.92,1018,1057.39,1096.04,2.21),(92,31.92,1017.51,1057.31,1094.39,2.16),
 (96,30.31,1016.78,1057.16,1092.69,2.06),(99.6,29.17,1014.58,1056.98,1089.64,1.99),
 (102.45,28.19,1014.14,1056.69,1086.82,1.97),(105.2,27.39,1014.58,1056.16,1083.57,1.96),
 (108.57,26.57,1015.46,1055.51,1078.42,1.99),(111.75,25.83,1016.28,1056.1,1072.41,2.03),
 (114.13,24.45,1016.88,1053.7,1067.04,2.11),(116.81,21.74,1016.48,1047.85,1059.94,2.22),
 (119.43,18.13,1015.99,1039.69,1052.9,2.43),(122.53,14.55,1015.84,1030.51,1046.89,2.57),
 (125.34,10.94,1016.75,1025.56,1041.53,2.64),(126.78,8.51,1018.54,1023.87,1038.38,2.53),
 (127.44,6.76,1020.29,1023.57,1036.12,2.45),(127.73,3.87,1021.87,1024.51,1030.1,2.32),
 (127.88,.68,1023.37,1024.52,1026.1,2.21)])
# Bridge and columella in profile; the width is taken at the front.
nasal=pchip([(68.2,1013.54,4.28),(70.55,1013.28,3.8),(73,1014.69,3.69),
 (74.45,1015.21,3.85),(76.75,1013.78,3.88),(81,1011.19,3.67),(87,1007.87,3.51),
 (91.58,1005.73,3.72),(93.62,1005.1,4.04),(94.67,1005.09,4.06),(95.83,1005.81,4.29),
 (96.96,1006.94,3.98),(97.75,1008.7,3.31),(98.64,1011.34,2.41),(100.36,1013.99,1.43),(101.18,1014.1,1.21)])
def nostril_arc(x):
    return 96.46+1.06*ga(x-2.11,1.12)+.494*ga(x-5.91,1.31)+.07*(4.-x)
def smile(x):
    return 106.13-1.34*(x/14.28)**4+.263*ga(x-9.64,2.45)+.19*ga(x,2.25)
def smile_line(h):
    return 6.87+9.74*ease(92.4,103.69,h)-3.06*ease(104,117,h)
def face_planes(x,h,params=None):
    """Undistorted temple-to-chin half section. x is the signed distance from the nose."""
    if params is None:params=cranium(h)
    w,p,m,b,k=params
    side=1 if x>=0 else -1
    u=abs(x)
    q=min(1.,u/w)
    if q>=1.:return m
    a=1-q**k
    y=m-(m-p)*a**.46
    # Around the outer canthus the brow turns onto the temple plane.
    y+=4.61*ga(h-70.2,5.)*ga(u-24.37,5.87)*ease(.985,.831,q)
    fade=ease(.985,.73,q)
    if fade==0 or h<37:return y
    form=0
    # Brow boss, temples and glabella
    # Fine transverse forehead lines and the slight paired procerus crease
    for level in (55.1,59.37,63.34):
        delta=h-level+.27*cos(u*.32)-.39*ga(u-9.,4.42)
        form+=.061*ga(delta,.25)*ga(u,14.96)
    form+=.091*ga(u-2.61+.13*(h-66),.29)*ga(h-66.33,3.32)
    form+=1.65*ga(u-27,4.47)*ga(h-67.02,9.42)
    form-=2.19*ga(u-15.6,9.91)*ga(h-69.76+(u-12)*.078,2.98)
    form-=.68*ga(u-7.7,4.26)*ga(h-69.73,3.29)
    form+=.27*ga(u-2.38,.88)*ga(h-68.12,3.6)
    form+=3.34*ga(u-14.99,10.26)*ga(h-76.91,4.19)
    form+=1.54*ga(u-22.97,5.6)*ga(h-76.72,2.87)
    # Malar prominence and trough, subtly asymmetrical
    form-=2.38*ga(u-21.58,7.9)*ga(h-85.7-.064*(u-18),5.36)
    form-=1.15*ga(u-12.47,5.7)*ga(h-87.41,6.22)
    form+=.69*ga(h-81.31-.26*(u-11),1.25)*ga(u-11.5,4.93)
    form+=.42*ga(u-6.19,1.78)*ga(h-81.,4.71)
    form+=1.59*ga(u-24.2,5.64)*ga(h-97.92+.31*(u-22),8.37)
    # Orbicularis oculi and two shallow crow’s feet.
    for i in (-1,1):
        form+=.17*ga(u-24.94,3.76)*ga(h-77.43-(.097+.263*i)*(u-22.),.229+.041*(i+1))
    form+=.13*ga(u-16.9,6.26)*ga(h-81.83+.113*(u-17),.243)
    form+=.25*side*ga(u-19,6.3)*ga(h-91.6,8)
    # The small planes of the bony bridge and the soft alar grooves
    if 68.22<h<101.18 and u<16:
        d,r=nasal(h)
        r+=.223*ga(h-85,7.)+.072*ga(h-95,4.)
        ridge=math.exp(-(u/r)**(2.12+.24*ga(h-88,6)))
        form+=(d-p)*ridge*ease(68.25,69.9,h)*ease(101.18,99.17,h)
        form-=.61*ga(u-2.1,1.42)*ga(h-93.36,2.97)
        form-=1.29*ga(u-3.56,2.17)*ga(h-88.9,4.42)
        form-=5.12*ga(u-5.35,2.39)*ga(h-94.83+.14*(u-5.2),2.13)
        form-=1.38*ga(u-5.97,2.27)*ga(h-95.,3.3)
        form+=.93*ga(u-7.42,.73)*ga(h-94.91,2.09)
        form+=1.07*ga(h-97.09-.15*(u-4.1),.64)*ga(u-4.36,1.78)
        form+=.73*ga(u-3.6,.55)*ga(h-94.65,1.74)
        form-=.81*ga(u-4.81,1.89)*ga(h-93.2,2.58)
        form-=.65*ga(u-2.19,2.19)*ga(h-94.79,1.63)
        form+=.39*ga(u,2.8)*ga(h-94.4,1.7)
        form-=.75*ga(u-5.34,1.67)*ga(h-96.3,1.79)
        form+=.48*ga(u-4.12,2.02)*ga((h-nostril_arc(u)),.425)
    if h>86. and u<30:
        # Muzzle, philtrum and Cupid's bow. A real raised edge on both lips.
        form+=.33*ga(u,1.01)*ga(h-101.55,2.42)
        form-=.54*ga(u-1.94,.95)*ga(h-101.42,2.78)
        form-=.81*ga(u-6.5,4.71)*ga(h-100.74,3.89)
        l=smile(u)+side*.139*ease(2,14,u)
        t=h-l
        ql=ease(14.95,6.83,u)
        form-=1.11*ga(t+.79+.28*ga(u-2.88,1.86),1.06)*ql
        form-=1.04*ga(t-1.53,1.44)*ql
        form+=.78*ga(t,.346)*ease(14.66,11.03,u)
        # Dimple, nasolabial fold and lower-cheek plane
        g=smile_line(h)
        form+=1.63*ga(u-13.88,1.29)*ga(t,.87)
        form+=3.51*ga(h-105.77,7.49)*ga(u-15.65,6.81)
        form+=.63*ga(h-98.1,6.27)*ga(u-10.67,5.52)
        form+=1.13*ga(u-14.21,2.37)*ga(h-105.35,3.05)
        form+=.677*ga(u-g,.731)*ga(h-102.45,6.9)
        form-=.768*ga(u-g-2.73,2.61)*ga(h-99.84,5.84)
        form+=.91*ga(u-17.5+.37*(h-105),2.61)*ga(h-109,8.78)
        form+=.62*ga(u-19.6+.42*(h-105),1.19)*ga(h-108,8.16)
        form-=1.49*ga(u-24.7,4.06)*ga(h-108.8,5.74)
        # Labiomental groove, chin pad and cleft
        form+=1.03*ga(t-5.39,1.56)*ga(u,5.32)
        form-=1.12*ga(u-6.02,4.48)*ga(h-119.59,5.33)
        form+=.26*ga(u,1.09)*ga(h-121.52,2.32)
        form+=.69*ga(u-11.12,2.45)*ga(h-116.73,4.08)
    return y+form*fade

EYE_C=14.94
EYE_Y=1033.65
EYE_H=76.45
EYE_R=9.02
INNER=7.76
OUTER=23.28
def slant(s,x):return (.137*s+.065)*(x-12.)/11.
lid_height=pchip([(INNER,77.55,77.64),(8.67,76.66,78.08),(10.36,75.53,78.41),(12.34,74.84,78.78),(14.5,74.57,78.84),(16.8,74.79,78.75),(19.4,75.4,78.51),(21.94,76.33,77.88),(OUTER,77.14,77.25)])
def lids(s,u):
    hi,lo=lid_height(u)
    z=slant(s,u)
    return hi+z+.247*ga(u-14.35,5.36)+.13*ga(u-20.1,4.21),lo+z-.333*ga(u-15.3,6.9)-.27*ga(u-20.64,3.42)
def cornea(x,h):
    return EYE_Y-sqrt(max(.005,EYE_R**2-(abs(x)-EYE_C)**2-(h-EYE_H)**2))
def orbital(x,h,y):
    u=abs(x);s=1 if x>=0 else -1
    if not (3.8<u<27.5 and 68.25<h<86.21):return y
    a,b=lids(s,u)
    delta=max(INNER-u,u-OUTER,0)
    # Signed distance to exposed eyeball, with a soft blend to the head.
    is_top=h<(a+b)*.5
    d=(a-h) if is_top else (h-b)
    d=max(delta,d) if delta>0 else d
    d_h=2.68 if is_top else 3.08
    weight=ga(max(0,d),d_h)*ga(delta,1.98)*ease(4.57,2.78,delta)
    weight*=ease(68.26,72,h)*ease(86.2,82,h)
    if weight<.0001:return y
    # follow the corneal bulge into the socket, then turn over the lid rim
    dx=clamp(u,INNER-.65,OUTER+.61)
    surface=cornea(dx,clamp(h,a-1.34,b+1.17))
    ext=max(0,d)
    rim=.12+.46*ease(.01,.53,ext)
    rim+=(.951 if is_top else .34)*ga(ext-.96,.72)
    back=(.94 if is_top else .78)*ease(.04,-.36,d)
    orbital=surface-rim+back
    result=mix(y,orbital,weight)
    if d>0 and u<24.4:
        # secondary upper fold and lower eyelid bag
        q=ga(u-15.58,7.49)*ease(4.9,8.,u)*ease(24.4,23.,u)
        if is_top:result+=.73*q*ga(ext-2.05,.46)
        else:result+=q*(.39*ga(ext-1.12,.31)-.374*ga(ext-1.89,1.01)+.42*ga(ext-3.22,.54))
    # Preserve the designed aperture. Keep the outer fold in front of the globe.
    if d>.04 and (u-EYE_C)**2+(h-EYE_H)**2 < EYE_R*EYE_R:
        limit=cornea(u,h)-.38*ease(.04,.83,d)
        result=min(result,limit)
    return result
def face_y(x,h):
    return orbital(x,h,face_planes(x,h))
def head_pt(x,h,offset=0):
    return (CX+x,face_y(x,h)-offset,h)

def skin_tint(x,h):
    """Anatomical colour zones, generated on vertices for the skin material."""
    u=abs(x);s=1 if x>=0 else -1
    r,g,b=215.8,170.4,144.4
    warmth=ga(u-18,7.64)*ga(h-90.18,6.79)+.78*ga(u,5.48)*ga(h-94.4,3.6)
    r+=3*warmth;g-=6.3*warmth;b-=4.92*warmth
    brow=ga(u-14,10.83)*ga(h-74,4.33)
    shadow=.156*brow+.056*ga(h-80,2.47)*ga(u-11.7,7.6)
    shadow+=.062*ga(u-4.34,1.75)*ga(h-81.56,6.19)
    shadow+=.301*ga(u-4.74,3.16)*ga(h-97.16,1.57)
    shadow+=.323*ga(u,2.68)*ga(h-98.81,1.84)
    shadow+=.074*ga(u-5.54,1.64)*ga(h-96.44,1.01)
    shadow+=.091*ga(u-6.82,.94)*ga(h-95.25,1.56)
    shadow+=.069*ga(u-23.8,3.58)*ga(h-74.59,3.74)
    shadow+=.153*ga(u-4.76,1.93)*ga(h-86.6,7.64)
    shadow+=.067*ga(u-14.83,5.35)*ga(h-81.21,.64)
    shadow+=.126*ga(h-115,13.1)*ease(12,23,u)
    shadow+=.083*ga(h-106.9,16.3)*ease(18,26,u)
    shadow+=.085*ga(u-26.31,3.72)*ga(h-90.03,6.19)
    shadow+=.075*ga(u-18.99+.46*(h-111.32),2.21)*ga(h-116.,6.51)
    shadow+=.174*ga(u-4.84,1.45)*ga(h-74.22,2.46)
    shadow+=.168*ga(u-22.2,3.69)*ga(h-76.12,2.7)
    shadow-=.111*ga(u-12.83,4.56)*ga(h-78.88,1.5)
    shadow-=.176*ga(u-8.69,2.44)*ga(h-78.5,2.33)
    shadow-=.117*ga(u-16.61,4.04)*ga(h-72.86,.81)
    shadow-=.109*ga(u,2.66)*ga(h-71.55,2.35)
    shadow+=.025*ga(h-98.56+.31*(u-25),8.11)*ga(u-24.7,4.23)
    shadow+=.064*ga(h-108,8.96)*ga(u-19.6+.42*(h-105),1.06)
    shadow+=.059*ga(h-76.26,3.35)*ga(u-8.2,2.66)
    shadow+=.158*ga(h-74.82,2.45)*ga(u-5.7,2.01)
    shadow+=.08*ga(h-127.33+.34*u,1.56)*ease(25,12,u)
    shadow+=.082*ga(h-112.22+.087*u,1.12)*ga(u,5.66)
    shadow+=.021*ga(u-26,4.34)*ga(h-99.4,6.46)
    if h>88:
        shadow+=.094*ga(u-smile_line(h),.81)*ga(h-102.51,5.7)
        shadow+=.162*ga(u-13.63,2.51)*ga(h-105.42,1.49)
        shadow+=.129*ga(u,5.56)*ga(h-111.16,1.24)
    if 6<u<25 and 69<h<85:
        a,z=lids(s,u)
        q=ga(u-15.26,7)
        shadow+=q*(.29*ga(h-a,.86)+.138*ga(h-a+2.09,.5)+.041*ga(h-z,.52)+.059*ga(h-z-2.91,.79))
    shadow-=.088*ga(h-78.31,1.49)*ga(u-10.4,4.82)
    shadow+=.159*ga(h-75.32-.154*(u-19),.97)*ga(u-21.6,5.04)
    shadow-=.082*ga(h-77.41,2.27)*ga(u-12.25,5.24)
    shadow+=.071*ga(h-74.62+.036*(u-18),.76)*ga(u-19.,5.91)
    shadow+=.183*ga(h-77.22,1.71)*ga(u-22.28,2.56)
    shadow+=.109*ga(h-69.81,2.04)*ga(u-12,9.3)
    for i in (-1,1):
        shadow+=.064*ga(u-24.62,3.39)*ga(h-77.43-(.097+.263*i)*(u-22.),.228)
    # Small vascular variations and lightly stippled beard tone.
    shadow+=.0045*sin(1.519*x+.33*h)*sin(.46*x-2.91*h)
    shadow+=.0078*cos(5.11*x+.694*h)*sin(.72*x-1.887*h)
    shadow+=.028*ga(u-7.73,6.72)*ga(h-104.07,2.11)
    shadow-=.079*ga(u-15.47,4.26)*ga(h-91.89,5.81)
    # Extra colour accents at the lower lid, the alar wing and the
    # transition of the upward-curving smile into the cheek.
    shadow+=.112*ga(u-16.7,6.32)*ga(h-81.53+.13*(u-16),.409)
    shadow+=.115*ga(u-13.8,2.05)*ga(h-105.51,1.17)
    shadow+=.084*ga(u-3.06,2.76)*ga(h-86.21,7.2)
    shadow+=.103*ga(u-6.81,.83)*ga(h-95.79,2.18)
    shadow+=.08*ga(u-1.68,2.19)*ga(h-101,2.52)
    shadow+=.046*ga(u,10.5)*ga(h-118,7.43)
    shadow+=.059*ga(u-1.26,1.93)*ga(h-70.5,3.23)
    shadow-=.041*ga(u-20.8,7.72)*ga(h-95.,6.3)
    shadow-=.062*ga(u-22.5,7.62)*ga(h-110.1,7.9)
    shadow-=.042*ga(u-16.41,4.46)*ga(h-79.12,2.35)
    shadow-=.054*ga(u-1.58,1.93)*ga(h-91.51,3.23)
    shadow+=.083*ga(u-2.44,1.66)*ga(h-98.83,1.62)
    shadow+=.047*ga(u-4.35,.71)*ga(h-67.15,2.6)
    shadow-=.044*ga(u-13.5,9.87)*ga(h-68.7,3.65)
    shadow+=.061*ga(u-21.23+.15*(h-111),1.87)*ga(h-110.,7.82)
    shadow-=.038*ga(u-2.61,4.8)*ga(h-119.78,3.11)
    shadow+=.061*ga(u-16.47,5.89)*ga(h-81.36+.13*(u-16),.353)
    shadow+=.068*ga(u-15.37,7.55)*ga(h-82.24+.116*(u-16),.581)
    for lev in (55.1,59.37,63.34):
        hz=h-lev+.27*cos(u*.32)-.39*ga(u-9.,4.42)
        shadow+=.026*ga(hz,.213)*ga(u-2.,14.6)
    # Turn of the temple under the hairline; warm, rounded zygoma.
    shadow+=.089*ga(h-56.1,7.32)*ga(u-23.76,6.74)
    shadow-=.064*ga(h-90.16,7.5)*ga(u-24.28,6.2)
    shadow-=.047*ga(h-103.7,8.87)*ga(u-21.38,4.12)
    shadow+=.159*ga(h-128.06+max(0,u-5)*.725,1.86)*ease(27.5,15.,u)
    shadow+=.089*ga(u-21.07,3.24)*ga(h-115.22+.76*(u-22.),6.83)
    shadow-=.076*ga(u-3.11,3.65)*ga(h-86.1,6.77)
    shadow+=.06*ga(u-17,3.01)*ga(h-109.,7.1)
    r*=1-shadow*.836;g*=1-shadow;b*=1-shadow
    st=1.54*ga(u-1.02,2.1)*ga(h-93.44,1.84)+.79*ga(u-16,5.1)*ga(h-85.33,3.19)
    r+=9.3*st;g+=10.5*st;b+=9.8*st
    wood=.10*ga(u,23)*ga(h-111.1,11.55)
    r=mix(r,132,wood);g=mix(g,119,wood);b=mix(b,111,wood)
    if u<16 and h>97:
        dy=h-smile(u)-s*.139*ease(2,14,u)
        upper=1.6+.73*ga(u-2.7,2.94)
        length=(upper if dy<=0 else 2.96)*(1-.67*ease(5,15,u))
        q=ga(dy,length)*ease(14.94,11.84,u)
        r=mix(r,187 if dy<0 else 223,q);g=mix(g,123 if dy<0 else 165,q);b=mix(b,103 if dy<0 else 141,q)
    if 1.18<u<7.61 and 93<h<99:
        # Medial and lateral rims of the nares
        gap=nostril_arc(u)
        factor=ga(h-gap,.539)*ease(1.32,3.71,u)*ease(7.27,5.32,u)
        r=mix(r,101,factor);g=mix(g,46,factor);b=mix(b,34,factor)
    if u<15.47 and 101<h<110:
        factor=ga(h-smile(u)-s*.139*ease(2,14,u),.375+.249*ga(u-13,2.1))*ease(15.24,13.9,u)
        r=mix(r,130,factor);g=mix(g,68,factor);b=mix(b,54,factor)
    return color((r/255,g/255,b/255))

def skull():
    group('01  /  Face • sculpt')
    base=136 if HI else 112 if not FAST else 83
    tail=52 if HI else 36
    # Dense loops at the eyelids, mouth and nasal contour, coarser at cranium.
    levels=[]
    for a,b,density in [(26.5,42,1.04),(42,61,1.47),(61,70,2.65),(70,82,9.85),(82,89,3.32),(89,99.1,6.15),(99.1,102,4.55),(102,110.5,9.16),(110.5,116,4.29),(116,126.76,2.88),(126.76,127.88,7)]:
        levels.extend(seq(a,b,max(3,int((b-a)*density*(1.26 if HI else .71 if FAST else 1))))[:-1])
    levels.append(127.88)
    c=[];rows=[];uv=[]
    for h in levels:
        prm=cranium(h)
        w,p,m,r,k=prm
        row=[]
        # sample with almost constant density over the front rather than in polar angle
        for j in range(-base,base+1):
            f=j/base
            x=w*(.67*f+.33*sin(f*pi*.5)+copysign(.67*max(0,(abs(f)-.78)/.22)**2*(1-abs(f)),f))
            u=abs(x)
            y=orbital(x,h,face_planes(x,h,prm))
            row.append((x+CX,y,h))
            pigment=skin_tint(x,h)
            e=ease(.81,.9999,abs(f))*ease(84,99,h)
            pigment=lerp3(pigment,color('c99576'),e*.83)
            c.append(pigment);uv.append((.5+.38*f,(128-h)/102))
        seam_color=c[-1]
        for j in range(1,tail*2):
            t=pi*j/(tail*2)
            x=w*cos(t)
            y=m+(r-m)*sin(t)**.94
            row.append((x+CX,y,h))
            # The mandibular ramus turns into a sharply shadowed underside.
            f=ease(93,114,h)*ease(.165,.82,sin(t))
            edge=lerp3(color('ba8369'),color('5b3424'),.77*f)
            c.append(lerp3(seam_color,edge,ease(0,.413,sin(t))))
            uv.append(((.88+.24*j/(2*tail))%1,(128-h)/102))
        rows.append(row)
    return grid('01  Head • continuous face',rows,'dermis',caps=True,flip=True,colors=c,uv=uv)
def neck():
    group('01  /  Face • sculpt')
    w=pchip([(87,20.9,1047.4,1084),(98,24.0,1043.77,1089.6),(106,24.9,1041.5,1092.13),
             (114,25.26,1039.1,1094.15),(121,25.04,1037.62,1093.77),(126.6,24.92,1037.37,1093.32),
             (132,24.98,1039.66,1092.47),(138,24.38,1040.79,1091.28),(144,24.21,1041.71,1090.6),
             (150,24.79,1044.89,1089.88),(159,25.65,1048.21,1089.8)])
    rows=[];colors=[]
    for h in seq(87,159,60):
        row=[]
        for a in seq(-pi,pi,116)[:-1]:
            x0,f,b=w(h)
            W=abs(a)
            cord=1.409-.019*(h-107)
            tendon=.66-.0132*(h-121)
            g=1.36*ga(W-cord,.172)*ga(h-122,17.7)
            g+=1.04*ga(W-tendon,.158)*ga(h-124,14.7)
            g-=.71*ga(W-cord-.211,.16)*ga(h-125,17.7)
            g+=1.41*ga(W,.274)*ga(h-134.6,3.29)
            x=(x0+g)*sin(a)
            d=(b+f)*.5-((b-f)*.5+g)*cos(a)
            d-=1.39*ga(h-123.66,4.28)*ga(W,.74)
            d-=.53*ga(h-130,4.25)*ga(W,.42)
            # Throat and jaw. The edge is high behind the ear, sweeps
            # over the larynx, then rises on the far side.
            edge=129.4-6.65*W*W-2.78*ease(.93,1.25,W)
            shadow=.744*ease(edge+8.67,edge-2.84,h)*ease(1.74,.69,W)
            shadow+=.238*ga(W,.48)*ga(h-131.29,5.62)+.224*ga(W-.414,.215)*ga(h-136.71,5.41)
            shadow+=.13*ga(W-tendon-.177, .11)*ga(h-127,11.39)
            shadow+=.264*ga(W-cord-.148,.146)*ga(h-121,14.23)
            shadow-=.118*ga(W-cord+.063,.136)*ga(h-122,12.47)
            shadow+=.767*ga(W-1.85,.37)*ga(h-99.51,5.31)
            shadow+=.27*ga(W-pi,1.11)*ga(h-115.27,5.53)
            shadow+=.215*ga(W-.439,.122)*ga(h-138.61,5.62)
            shadow+=.346*ga(W-1.049,.1)*ga(h-117.23,7.41)
            shadow+=.349*ga(W-2.23,.386)*ga(h-109.89,10.1)
            shadow-=.118*ga(W-1.63,.33)*ga(h-119.57,6.8)
            row.append((x+CX,d,h))
            colors.append(lerp3(color('d5a485'),color('503023'),clamp(shadow,-.12,.963)))
        rows.append(row)
    grid('02  Neck • sternomastoid',rows,'dermis',True,caps=True,flip=True,sub=1,colors=colors)
