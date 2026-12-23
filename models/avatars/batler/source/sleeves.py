from core import *
from notions import button
# The four traced sleeve boundaries. Tailored, hanging at a slight angle.
sleeve=pchip([
(172.7,101,103.9,1073.1,1084.5),(174.1,97.38,106.25,1064.2,1095.5),
(177,93,108.43,1055.45,1102.79),(181,89.31,110.13,1050.1,1109.4),
(188,85.1,112.58,1045.5,1114.9),(198,82.1,115.65,1042.36,1118),
(213,79.8,119.43,1040.43,1119.16),(229,77.24,122.0,1040.45,1116.3),
(240,76.6,122.8,1040.98,1112.7),(251,75.35,125.62,1041.62,1109.7),
(266,76.85,129.38,1042.83,1106.3),(280,80.27,132.0,1044,1103.18),
(291,84.2,134.25,1045.08,1101.32),(304,88.36,136.66,1046.3,1100.38),
(313,91.12,139.73,1047.0,1101.6),(322,94.25,144.4,1046.61,1102.68),
(331,96.99,146.34,1043.81,1101.65),(342,99.31,149.83,1041.55,1099.4),
(356,103.81,153.14,1038.22,1096.8),(372,109.22,156.1,1034.76,1092.42),
(388,114.68,158.48,1031.28,1087.62),(406,120.68,161.73,1026.99,1082.4),
(423,125.96,165.15,1022.3,1076.48),(439,130.19,168.55,1018.96,1072.78),
(452.47,133.83,172.68,1016.4,1068.31),(461,136.17,173.9,1015.4,1065.9)])

def sleeve_point(h,a,s,out=0,inner=False):
    xi,xo,y0,y1=sleeve(h)
    sn,cs=sin(a),cos(a)
    xi-=1.98*ease(256,304,h)+1.28*ease(354,450,h)
    xo-=.47*ease(284,354,h)+.84*ease(393,449,h)
    xi+=.73*ease(278,451,h)
    xo+=1.06*ease(306,448,h)+.38*ga(h-206,11.)
    y1+=1.34*ga(h-306,13.5)
    y1+=2.82*ga(h-299,11.4)-.46*ga(h-324,6.12)
    y0+=.42*ga(h-450,11)
    # The fold entering the elbow bifurcates towards the outside.
    ht=h+sn*8.8-1.6*sn**2
    wrinkle=(1.06*ga(ht-310,8.1)-1.88*ga(ht-319,5.8)+1.38*ga(ht-326.54,6.51)-.89*ga(ht-334,4.6))*ga(a-.29,1.02)
    wrinkle+=(-1.5*ga(h-304-12.4*sn,6.44)+1.29*ga(h-313-12*sn,7.4)-.83*ga(h-322-9.6*sn,7))*ga(a-1.26,.85)
    wrinkle+=(-2.24*ga(h-310+12.9*sn,8)+1.26*ga(h-321+16*sn,7.4))*ga(a-2.54,.96)
    wrinkle+=(-1.14*ga(h-338-16.3*sn,6.4)+.92*ga(h-350-18.5*sn,10))*a_ga(a,0,.94)
    wrinkle+=-.75*ga(h-265-20*sn,8.1)*a_ga(a,-.4,.83)
    wrinkle+=.88*ga(h-272-20*sn,8.1)*a_ga(a,-.42,.89)
    wrinkle+=.69*ga(h-255+20*sn,7.2)*a_ga(a,2.33,.64)
    wrinkle+=-.63*ga(h-248+20*sn,5.4)*a_ga(a,2.41,.74)
    wrinkle+=.32*ga(h-354-14*sn,33)*a_ga(a,2.8,.31)
    # A set-in sleeve follows the armscye, with a pressed edge on both sides.
    pitch=.232-.51*ease(180,262,h)
    for a0 in (pitch,pi-pitch):
        wrinkle+=ease(173,187,h)*ease(269,224,h)*(-.84*ga(a-a0,.084)+.61*ga(a-a0-.14,.162))
    wrinkle+=1.21*ga(h-248+18*sn,10.1)*a_ga(a,2.04,.61)
    wrinkle-=1.04*ga(h-255+20*sn,8.7)*a_ga(a,2.05,.66)
    wrinkle-=.86*ga(h-236-22*sn,9.2)*a_ga(a,-.18,.71)
    wrinkle-=.56*ga(h-363-14*sn,42.2)*a_ga(a,1.64,.107)
    wrinkle+=a_ga(a,1.84,.6)*(-1.66*ga(h-308-22.3*(a-1.47),5.13)+1.26*ga(h-319.-18.12*(a-1.47),8.33))
    wrinkle+=a_ga(a,2.64,.96)*(-1.78*ga(h-230+31.42*(2.63-a),6.5)+1.18*ga(h-219+33.52*(2.63-a),9.21))
    wrinkle+=a_ga(a,.17,.74)*(-1.12*ga(h-312+14.52*(.3-a),6.5)+1.11*ga(h-326+15.52*(.3-a),9.21))
    wrinkle+=ga(a-.22,.88)*(.855*ga(ht-311,4.37)-1.13*ga(ht-319,4.47))
    wrinkle+=ga(a-.03,.78)*(.794*ga(h-333.2-7*sn,5.7)-.65*ga(h-340.5-7*sn,5.7))
    wrinkle+=ga(a-2.68,.63)*(-.61*ga(h-315+11*sn,5.78)+.72*ga(h-323+10*sn,6.8))
    wrinkle*=1.32-.51*ga(a-1.54,.343)*ga(h-319.,19.4)
    seam=2.79-.145*ease(208,345,h)
    wrinkle-=.29*ga(a-seam,.051)*ease(195,224,h)
    wrinkle-=.66*ga(a-2.85,.042)*ease(385,415,h)
    # The two sleeve halves are biased toward the rear seam.
    r=(xo-xi)*.5
    m=(xo+xi)*.5
    if inner:
        r-=3.43
        y0+=3.66;y1-=3.63
        wrinkle=0
        m+=.08
    e=(y1-y0)*.5
    d=(y1+y0)*.5
    X=m+sn*r+sn*(wrinkle+out)
    X-=.78*ga(h-320.,8.81)*ga(sn-1.,.293)
    X+=.36*ga(h-414,39.34)*ga(sn-1.,.411)
    X+=.44*ga(h-454,11.41)*ga(sn+1.,.42)
    X-=.17*s*ease(283,447,h)
    Y=d-cs*e-cs*(wrinkle+out)
    X-=ease(278,198,h)*ease(172,186,h)*2.6*ga(sn,.63)*cs*cs
    X-=.87*ease(207,249,h)*ease(310,266,h)*ga(sn+.06,.79)*cs
    # Relax front face of elbow, keep a continuous tailored sleeve cap.
    Y+=.55*sn*ga(h-270,50)
    tilt=ease(335,447,h)
    # Set the sleeve crown slightly higher at the pitch and pull the
    # seam down at both ends of the shoulder, along the bias.
    h0=h-.21*ga(h-175,17)+2.09*cs*cs*ga(h-184,19)
    H=h0+tilt*(-1.86*sn-6.12*cs+1.21*cs*sn)+1.56*ease(351,455,h)
    return (s*X-.58*ease(200,438,h),Y,H)

def build():
    from shading import material
    material('barathea','01b  |  Midnight wool • sleeve','1c1c2a',.65,.093,sheen=.022,noise=1440,amount=.556,dist=.105,twill=True,tint=True)
    def grain(h,a):
        sn=sin(a);cs=cos(a)
        ht=h+8.8*sn-1.6*sn**2
        val=1.028+(.19*ga(ht-310,5.61)-.26*ga(ht-320.5,4.61)+.086*ga(ht-329.,6.44))*ga(a-.23,.91)
        val+=ga(a,.83)*(.09*ga(h-333.2-7*sn,6.7)-.126*ga(h-341-7*sn,5.4))
        val+=ga(a-2.56,.76)*(-.16*ga(h-316+9*sn,6.23)+.213*ga(h-324+8*sn,7.92))
        val+=ga(a-.31,.77)*(-.1*ga(h-245-26*sn,8.97)+.145*ga(h-253-26*sn,9.1))
        val+=.138*ga(a-.199,.21)*ga(h-416-18*sn,74.)
        val-=.226*ga(a-2.79+.145*ease(208,345,h),.063)*ease(196,221,h)
        val+=.124*ga(a-1.34,.389)*ga(h-191.,16.3)
        return tuple(c*val for c in color('1b1c2a'))
    for s in [1,-1]:
        suf=suffix(s)
        group('05  /  Sleeve'+suf)
        N=72
        A=seq(-pi/2,3*pi/2,N)[:-1]
        levels=[172.7,173.1,174,175,177,179,182,186,190,196,202,210,219,226,231,237,243]+seq(247,293,12)+seq(296,357,22)+seq(361,436,15)+[440,444,448,450,451.82,452.47]
        rows=[[sleeve_point(h,a,s) for a in A] for h in levels]
        # cap the head, leave cuff open
        # Cut the return of the cuff against the forearm. The sleeve head
        # remains one continuous padded dome rather than a hollow offset.
        for height,delta in [(452.52,-.29),(452.52,-1.36),(452.38,-1.75),(451.62,-1.78),(440,-1.8),(423,-1.85),(408,-1.86),(404,-1.93),(403,-3.18),(402,-5.32)]:
            rows.append([sleeve_point(height,a,s,delta) for a in A])
        fs=faces(len(rows),N,caps=True)
        dyes=[grain(h,a) for h in levels for a in A]
        dyes.extend([color('13111e')]*((len(rows)-len(levels))*N))
        make('01  Sleeve • pitched'+suf,[v for row in rows for v in row],fs,'barathea',flip=s>0,sub=1,colors=dyes)
        pipe('02  Cuff • turnback'+suf,[sleeve_point(452.26,a,s,-.17) for a in A],.392,'suiting',closed=True)
        def pitchpt(h,backward=0,delta=0):
            a=.232-.51*ease(180,262,h)+delta
            return sleeve_point(h,pi-a if backward else a,s,.103)
        for j in (0,1):
            v=seq(174.18,265.6,77)
            pipe(('02  Armscye • back' if j else '02  Armscye • front')+suf,[pitchpt(h,j) for h in v],[.051+.22*ease(173,182,h)*ease(265,231,h) for h in v],'edging',sides=6)
        seampts=[sleeve_point(h,2.79-.145*ease(208,345,h),s,.052) for h in seq(197,409,86)]
        pipe('03  Sleeve • outer line'+suf,seampts,.24,'edging')
        pipe('04  Cuff • kissing vent'+suf,[sleeve_point(h,2.85,s,.108) for h in seq(392,452.25,37)],.539,'crease')
        pipe('05  Cuff • placket'+suf,[sleeve_point(h,2.793,s,.146) for h in seq(394,452.27,39)],.416,'suiting')
        # inner sleeve and double cuff
        rows=[[sleeve_point(h,a,s,0,True) for a in A] for h in [417,418,421,432,443,450,454,457,458.6,459.36]]
        grid('06  Double cuff'+suf,rows,'ivory',True,flip=s>0,sub=1,solid=1.16,bev=.31)
        pipe('07  Double cuff • seam'+suf,[sleeve_point(457.64,a,s,.05,True) for a in A],.121,'stitch',closed=True)
        pipe('08  Button stand'+suf,[sleeve_point(h,2.77,s,.1,True) for h in seq(426,459.24,18)],.319,'stitch')
        for i,h in enumerate([415.43,424.14,433.38]):
            a=2.536
            c=sleeve_point(h,a,s,.365)
            button('09  Sleeve button %02d'%(i+1)+suf,c,(s*sin(a),-cos(a),.14),3.86)
