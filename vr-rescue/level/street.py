# Stage 3: the street at night
from kit import *
box(-7,-.3,-44,7,-.12,10,'road','dlrfb',0,.55)
for sg in (-1,1): a,b=sorted((sg*7,sg*10.2)); box(a,-.3,-44,b,0,10,'concrete','du',0,.6); face('+y',(a,0,-44),(0,0,54),(3.2,0,0),'concrete',.6)
for z in range(-42,8,5): box(-.07,-.119,z,.07,-.117,z+2.4,'yellow','dlrfb',0,.3)
for z in (-14.5,): [box(-6.4+i*1.1,-.119,z,-5.8+i*1.1,-.116,z+2.6,'white','dlrfb',0,.3) for i in range(12)]
# building fronts with two dark alleys (left at -12, right at -25) where they come out
def front(sg,z0,z1,n,h=9):
    x=sg*10.2; a,b=sorted((x,x+sg*4)); box(a,0,z0,b,h,z1,'brick','d' + ('l' if sg>0 else 'r'),1,.3)
    if sg<0: face('+x',(x,0,z0),(0,h,0),(0,0,z1-z0),n,.55)
    else: face('-x',(x,0,z0),(0,0,z1-z0),(0,h,0),n,.55)
    a,b=sorted((x,x-sg*.35)); box(a,h-.5,z0,b,h,z1,'concrete','',0,.35); a,b=sorted((x-sg*.02,x-sg*1.1)); 
front(-1,2,10,'front1'); front(-1,-6.5,2,'front3'); front(-1,-10,-6.5,'front4',7) if 0 else None; front(-1,-14.8,-6.5,'front2') if 0 else front(-1,-10.6,-6.5,'brick',7)
front(-1,-22.6,-13.6,'front2'); front(-1,-31.6,-22.6,'front4'); front(-1,-44,-31.6,'front1',8)
front(1,1,10,'front2'); front(1,-8,1,'front4'); front(1,-16.5,-8,'front1'); front(1,-23.5,-16.5,'front3'); front(1,-35.5,-26.5,'front2'); front(1,-44,-35.5,'front3',8)
for sg,z0,z1 in ((-1,-13.6,-10.6),(1,-26.5,-23.5)):
    a,b=sorted((sg*10.2,sg*17)); box(a,-.3,z0,b,0,z1,'road','dlrfb',0,.4); a,b=sorted((sg*17,sg*17.3)); box(a,0,z0,b,6,z1,'brick','d',1,.3); a,b=sorted((sg*14.4,sg*16.6)); box(a,0,z1-1.5,b,1.4,z1-.2,'cblue','d',1,.5)
# neon, awnings
box(-10.16,3.1,-3.6,-10.05,3.7,-.6,'neonp','l',0,.4); box(10.05,3.1,-14,10.16,3.6,-11.4,'neonb','r',0,.4)
box(-10.2,2.55,-6,-8.9,2.65,-.0,'cred','',1,.5); box(8.9,2.55,-15.8,10.2,2.65,-8.8,'cblue','',1,.5)
# street lamps
for x,z in ((-6.6,-3),(6.6,-10),(-6.6,-19),(6.6,-28),(-6.6,-37)):
    s=1 if x<0 else -1; cyl(x-.0,0,z,.07,5.6,'black',8,0,1,den=.4); a,b=sorted((x,x+s*1.5)); box(a,5.55,z-.04,b,5.63,z+.04,'black','',0,.4); a,b=sorted((x+s*1.05,x+s*1.6)); box(a,5.46,z-.13,b,5.56,z+.13,'black','d',0,.4); face('-y',(a+.04,5.455,z-.1),(b-a-.08,0,0),(0,0,.2),'sodium',.3)
# wrecks and a barricade
car(-4.6,-6.5,14,'cblue',1); car(4.7,-15.5,-168,'cred',1,1); car(-3.2,-24.5,68,'csilver',1); car(4.4,-33,-20,'cblue',1); car(5.2,3.4,4,'csilver')
for i,(x,z,r) in enumerate(((-3.4,-1.6,8),(3.0,-2.0,-10))):
    with at(x,-.12,z,r): box(-1.3,0,-.28,1.3,.82,.28,'concrete','d'); box(-1.28,.55,.281,1.28,.75,.285,'yellow','blrud',0,.5); 
with at(0,-.12,9.2): [box(i*2.3-1.12,0,-.25,i*2.3+1.12,2.6,-.2,'steel','d',1,.4) for i in range(-3,4)]
box(-7,0,8.9,-10.2,2.4,9,'steel','d',1,.4) if 0 else None
for sg in (-1,1): a,b=sorted((sg*7.7,sg*10.2)); box(a,0,8.9,b,2.5,8.98,'steel','d',1,.4)
# fire barrels
for x,z in ((2.2,-10.5),(-5.6,-30.5),(-7.9,4.6)):
    y=0 if abs(x)>7 else -.12; cyl(x,y,z,.29,.86,'rust',14,0,1,den=.7)
    for i in range(3): a=i*np.pi/3; c,s=np.cos(a)*.24,np.sin(a)*.24; quad((x-c,y+.8,z-s),(2*c,0,2*s),(0,.34,0),'fire',np.zeros((4,2)),0,.4); quad((x-c,y+.8,z-s),(0,.34,0),(2*c,0,2*s),'fire',np.zeros((4,2)),0,.4)
r=np.random.default_rng(4)
for i in range(26):
    x=r.uniform(-9.6,9.6); z=r.uniform(-40,6); y=0 if abs(x)>7 else -.12
    with at(x,y,z,r.uniform(0,360)): box(-.18,0,-.12,.18,r.uniform(.02,.2),.12,['concrete','rust','white','panel'][i%4],'d',0,.4)
for x,z in ((-8.6,-17),(8.7,-4.5),(8.8,-20),(-8.7,-27)): cyl(x,0,z,.3,.9,'black',12,1,1,den=.5)
box(7.4,0,-7.4,8.0,1.1,-6.8,'cblue','d',1,.7); box(8.3,.42,-2.8,8.8,.48,-1.0,'wood','',1,.6); [box(8.35,0,z,8.75,.42,z+.06,'black','d',0,.4) for z in (-2.7,-1.2)]
quad((40,-1,-52),(0,20,0),(-80,0,0),'night',np.array([(1,1),(1,0),(0,1),(0,0)]),0,.12); quad((-40,-1,-52),(80,0,0),(0,20,0),'night',np.array([(0,1),(1,1),(0,0),(1,0)]),0,.12)
quad((-60,-1,14),(0,24,0),(120,0,0),'night',np.array([(1,1),(1,0),(0,1),(0,0)]),0,.12)
COL+=[[0,-.22,-17,14,.2,56,0],[-8.6,-.1,-17,3.2,.2,56,0],[8.6,-.1,-17,3.2,.2,56,0],[-13.6,-.1,-12.1,6.8,.2,3,0],[13.6,-.1,-25,6.8,.2,3,0],[0,1.5,-43.6,24,3,.4,0]]
finish('street',[(0,1.8,-2,96),(0,1.8,-26,64)],[[[-10.2,-.2,-14],[10.2,30,10]],[[-17,-.2,-44],[17,30,-14]]],(17,3,55,-16,.3,-44,2,1.2,1),sun=(.45,.7,-.35,.62,.84,1.3),sky=(.16,.21,.36,.09,.13,.27,.06,.06,.08),extra=dict(ground=[[-7,-44,7,10,-.12]],fog=[.030,.040,.062,.028]))
