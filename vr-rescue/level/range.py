# Stage 4: the indoor firing range
from kit import *
H=3.3; Wd=6.2
box(-Wd,-.2,.4,Wd,0,5,'concrete','dlrfb'); box(-Wd,-.2,-27,Wd,0,.4,'concrete','dlrfb',1,.7)
for sg in (-1,1): a,b=sorted((sg*Wd,sg*(Wd+.3))); box(a,0,-27,b,H,5.3,'foam','d',1,.6); a,b=sorted((sg*Wd,sg*(Wd-.05))); box(a,0,.4,b,1.1,5,'panel','d',0,.7)
wallx(-Wd,Wd,5,5.3,H,'plaster',[]); box(-Wd,H,-27,Wd,H+.2,5.3,'ceil','ulrfb',1,.6)
box(-Wd,0,-27.3,Wd,H,-27,'rubber','db',1,.7); prism([(-27,0),(-25.2,0),(-26.6,2.6),(-27,2.6)],12.4,'rubber',den=.5); COL.append([0,1.2,-26.4,12.4,2.4,1.2,0])
# five lanes: partitions, a bench across, lamps
for i in range(6): x=-5.5+i*2.2; box(x-.05,0,-.9,x+.05,2.2,.9,'panel','d'); box(x-.07,2.2,-.92,x+.07,2.26,.92,'black','',0,.6)
for i in range(5):
    x=-4.4+i*2.2; box(x-1.05,.96,-.75,x+1.05,1.02,-.25,'wood',''); box(x-1.05,.7,-.75,x+1.05,.96,-.72,'panel','ud',0,.8); box(x-.3,2.35,-.8,x+.3,2.95,-.76,'black','b',0,.8,fr=f'lane{i+1}'); box(x-.02,2.95,-.79,x+.02,H,-.77,'steel','ud',0,.4)
    box(x-.5,H-.05,.2,x+.5,H-.04,.6,'rlight','ulrfb',0,.3); box(x-.015,H-.12,-25,x+.015,H-.08,-1,'steel','fb',0,.15)
for z in (-4,-9,-14,-19,-24):
    for x in (-4,0,4): box(x-.7,H-.03,z-.18,x+.7,H-.02,z+.18,'rlight','ulrfb',0,.3)
    for k in range(2): pass
for z in (-6.5,-11.5,-16.5,-21.5): box(-Wd,H-.5,z-.05,Wd,H,z+.05,'panel','ulr',0,.5)
for d in (5,10,15,20,25): box(-Wd,.002,-d-.05,Wd,.004,-d+.05,'yellow','dlrfb',0,.3)
for x in (-3.6,0,3.6): box(x-.6,H-.03,2.4,x+.6,H-.02,3.2,'rlight','ulrfb',0,.3)
box(-2.2,2.3,4.95,2.2,2.85,5,'black','f',0,1,bk='rangesign'); box(-5.9,0,4.3,-3.4,.95,4.95,'wood','df'); box(3.4,0,4.4,5.9,2.1,4.98,'steel','df'); [box(3.44+i*.62,.05,4.38,4.02+i*.62,2.05,4.4,'cblue','f',0,.6) for i in range(4)]
for i in range(6): box(-5.7+i*.36,.95,4.5,-5.44+i*.36,1.08,4.75,['rust','yellow','cblue'][i%3],'d',0,.5)
finish('range',[(0,1.7,2.4,64),(0,1.6,-8,64)],[[[-6.2,0,-.8],[6.2,3.3,5]],[[-6.2,0,-27],[6.2,3.3,-.8]]],(13,3,33,-6.0,.35,-27,1,1.1,1),sun=(0,1,0,0,0,0),sky=(0,0,0,0,0,0,0,0,0))
