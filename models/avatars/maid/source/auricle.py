"""Hand-picked helix contour and concha depths in profile."""
from core import *
def ear(s):
    outline=[(782.9,117.1),(786.13,117.55),(789.71,121.16),(791.18,126.9),(791.02,133.28),
             (788.41,139.27),(784.8,144.29),(779.01,149.67),(774.55,152.68),
             (771.59,151.37),(769.88,146.9),(770.1,142.67),(768.12,137.14),
             (769.17,129.31),(773.13,122.95),(777.56,119.19)]
    profile=sample(outline,5,True)
    rows=[];cs=[]
    for back in (False,True):
        for t in ([.013,.047]+seq(.09,.98,28)+[1] if not back else [.991,.94,.81,.6,.37,.17,.029]):
            row=[]
            for D,H in profile:
                d=mix(779.5,D,t);h=mix(134,H,t)
                root=49.6+.416*(d-780)-.118*(h-133.7)
                if not back:
                    helix=1.96*ga(t-.862,.083)*ease(151,136,h)
                    fossa=1.97*ga(t-.673,.11)*ease(151,139,h)
                    fossa+=2.18*ga(d-777.8,3.87)*ga(h-135,6.5)
                    curve=1.58*ga(h-128.3-.524*(d-779),1.644)*ga(d-780,5.05)
                    curve+=2.08*ga(d-784.02+.165*(h-133),1.986)*ga(h-133.9,5.67)
                    curve+=1.32*ga(h-141.53+.82*(d-780),1.71)*ga(d-779.52,4.27)
                    lobe=1.9*ga(d-775.8,4.15)*ga(h-146,4.76)
                    x=root+2.64*sqrt(1.-t*t)+helix-fossa+curve+lobe
                    dark=clamp(.22*fossa+.25*ga(t-.67,.094)+.3*ga(d-774.5,3.8)-.16*curve)
                    c=cblend('ffe0d0','ce655b',dark)
                else:
                    x=root-8.54*sqrt(1.-t*t)
                    c=cblend('fed7c7','ca6258',ease(1,.2,t))
                row.append((s*x,d,h));cs.append(c)
            rows.append(row)
    grid('Auricle • helix and lobe'+suffix(s),rows,'skin',caps=True,orient=True,colors=cs,sub=1)
    ball('Tragus'+suffix(s),(49.4*s,773.02,135.5),(2.35,2.93,3.88),'skin',n=22,m=14)
    pts=[(53.5*s,778.03,124.91,.076),(54.83*s,782.41,125.2,.241),(55.25*s,785.82,131.58,.276),
         (54.24*s,784.78,136.31,.087)]
    string('Antihelix • arc'+suffix(s),pts,'fold')
