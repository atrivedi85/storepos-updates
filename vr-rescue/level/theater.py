# Stage 2: the movie theater
from kit import *
GR=[]   # raised or sunken floor: x0,z0,x1,z1,y
H=4.2
box(-9,-.2,-3,9,0,6,'cinecarpet','dlrfb'); box(-9,H,-3,9,H+.2,6,'dark','ulrfb')
wallx(-9.2,9.2,6,6.3,5.6,'brick',[(-7.8,-4.2,.7,3.0),(-1.5,1.5,0,2.7),(4.2,7.8,.7,3.0)],'plaster')
box(-9.3,0,-3,-9,H,6,'velvet','d'); box(9,0,-3,9.3,H,6,'velvet','d')
for a,b in ((-7.8,-4.2),(4.2,7.8)):
    for c in (a,(a+b)/2,b): box(c-.04,.7,6.08,c+.04,3,6.2,'brass','ud',0,.5)
    glass(a,.74,6.13,b,2.96,6.15); box(a-.08,.64,5.86,b+.08,.7,6.02,'dark','',0,.7); box(a,2.94,6.08,b,3,6.2,'brass','lr',0,.5)
for x in (-1.5,-.04,1.42): box(x,0,6.08,x+.08,2.7,6.2,'brass','ud',0,.5)
box(-1.5,2.62,6.08,1.5,2.7,6.2,'brass','lr',0,.5)
DO=[(-6.7,-4.9,0,2.3),(4.9,6.7,0,2.3)]
wallx(-9,9,-3.3,-3,H,'curtain',DO,'curtain')
for a,b,_,_ in DO:
    for x in (a-.12,b): box(x,0,-3.36,x+.12,2.42,-2.94,'brass','d',0,.6)
    box(a-.12,2.3,-3.36,b+.12,2.42,-2.94,'brass','',0,.6); box(a+.2,2.5,-3,b-.2,2.9,-2.94,'black','b',0,.7,fr='lane1' if a<0 else 'lane2')
# lobby: snack bar, posters, ropes, lights
box(-2.9,0,-2.0,2.9,1.02,-1.4,'cred','d'); box(-3,1.02,-2.1,3,1.08,-1.3,'dark',''); box(-2.9,.12,-1.41,2.9,.22,-1.37,'strip','bud',0,.5)
box(-3.2,0,-2.98,3.2,1,-2.7,'panel','db'); box(-3.2,2.5,-2.98,3.2,3.2,-2.86,'black','b',0,1,fr='snack')
for i in range(3): box(-2.6+i*.95,1,-2.95,-1.85+i*.95,1.9,-2.72,['csilver','cred','cblue'][i],'db',0,.7)
with at(1.7,1,-2.8): box(-.5,0,-.15,.5,.12,.2,'cred','d',0,.6); glass(-.48,.12,-.13,.48,.85,.18,0); box(-.44,.12,-.1,.44,.42,.14,'yellow','d',0,.5); box(-.5,.85,-.15,.5,1.0,.2,'cred','',0,.6)
for x in (-1.6,.2,1.9): box(x-.2,1.08,-1.85,x+.2,1.4,-1.8,'black','',0,.6,bk='screen')
for sg in (-1,1):
    x0,x1=sorted((sg*9,sg*8.94))
    for z,p in ((-1.6,'film1'),(.7,'film2'),(3.0,'film3')):
        zz=z if sg>0 else z+.1; box(x0,.85,zz-.62,x1,2.65,zz+.62,'brass','rl',0,.6,**{'lt' if sg>0 else 'rt':p}); face('-x' if sg>0 else '+x',(sg*8.93,.92,zz-.55),*(((0,0,1.1),(0,1.66,0)) if sg>0 else ((0,1.66,0),(0,0,1.1))),p,1)
        box(sorted((sg*9,sg*8.8))[0],2.74,zz-.5,sorted((sg*9,sg*8.8))[1],2.80,zz+.5,'brass','',0,.5); box(sorted((sg*8.98,sg*8.82))[0],2.725,zz-.46,sorted((sg*8.98,sg*8.82))[1],2.74,zz+.46,'warm','ulrfb',0,.4)
for x in (-6,-2,2,6):
    for z in (-1,2,4.8): cyl(x,H-.06,z,.34,.06,'brass',16,0,0,den=.5); [quad((x,H-.055,z),(np.cos(b)*.31,0,-np.sin(b)*.31),(np.cos(a)*.31,0,-np.sin(a)*.31),'warm',np.zeros((4,2)),1,.4) for a,b in ((k*np.pi/6,(k+1)*np.pi/6) for k in range(12))]
for x in (-3.6,-1.4,1.4,3.6):
    for z in (.2,): cyl(x,0,z,.16,.03,'brass',12,1,0,den=.5); cyl(x,.03,z,.028,.94,'brass',8,1,1,den=.5)
for a,b in ((-3.6,-1.4),(1.4,3.6)): box(a,.84,.196,b,.89,.204,'velvet','lr',0,.4)
for x in (-7.4,7.4):
    with at(x,0,4.6,0 if x<0 else 0): box(-.9,.12,-.4,.9,.44,.4,'velvet','d'); [box(s*.8-.03,0,-.3,s*.8+.03,.12,.3,'brass','ud',0,.4) for s in (-1,1)]
for x,z,k in ((-8.4,-2.4,1),(8.4,-2.4,2),(-2.3,5.4,3),(2.3,5.4,4)): plant(x,z,1.05,k)
# ---------- the auditorium: steps down to the screen ----------
A=5.4; N=9; P=1.25; S=.28; z0=-5.6; Y=lambda i:-S*(i+1)
box(-8.3,-.2,z0,8.3,0,-3.3,'cinecarpet','dlrb')
for i in range(N):
    za,zb=z0-P*(i+1),z0-P*i; box(-8.3,Y(i)-.4,za,8.3,Y(i),zb,'cinecarpet','dlrfb',0,.8); y=Y(i); face('-z',(-8.3,y,zb),(0,S,0),(16.6,0,0),'velvet',.8) if 1 else 0
    GR.append([-8.3,za,8.3,zb,y]); COL.append([0,y-.1,(za+zb)/2,16.6,.2,P,0])
    for sg in (-1,1): a,b=sorted((sg*6.05,sg*8.2)); box(a,y+S-.05,zb-.02,b,y+S-.03,zb+.0,'strip','flrud',0,.4)
yf=Y(N-1); zf=z0-P*N; ze=-23
box(-8.3,yf-.4,ze,8.3,yf,zf,'cinecarpet','dlrfb',0,.8); GR.append([-8.3,ze,8.3,zf,yf]); COL.append([0,yf-.1,(ze+zf)/2,16.6,.2,abs(ze-zf),0])
T=4.4
for sg in (-1,1):
    a,b=sorted((sg*8.3,sg*8.6)); box(a,yf-.5,ze,b,T,-3.3,'curtain','d',1,.6)
    for i,z in enumerate((-6.5,-10.5,-14.5,-18.5)): y=-S*max(0,min(N,(z0-z)/P)); a,b=sorted((sg*8.3,sg*8.16)); box(a,y+2.1,z-.12,b,y+2.6,z+.12,'brass','',0,.6); a,b=sorted((sg*8.2,sg*8.1)); box(a,y+2.6,z-.07,b,y+2.66,z+.07,'sconce','',0,.4)
box(-8.3,T,ze,8.3,T+.2,-3.3,'black','ulrfb',1,.5); box(-8.3,yf-.5,ze-.3,8.3,T,ze,'black','db',1,.5); wallx(-8.3,8.3,-3.301,-3.3,T,'curtain',DO) if 0 else 0
box(-7,yf,-22.9,7,yf+.55,-20.6,'panel','db',1,.8,up='wood'); GR.append([-7,-22.9,7,-20.6,yf+.55])
face('+z',(-6,yf+1.0,-22.8),(12,0,0),(0,5.0,0),'screenm',.4)
for a,b in ((-7.6,-6),(6,7.6)): box(a,yf+.55,-22.9,b,T,-22.55,'curtain','db',0,.7)
for sg in (-1,1): a,b=sorted((sg*7.2,sg*8.2)); box(a,yf,-22.6,b,yf+2.2,-21.9,'black','db',1,.7)
for sg in (-1,1):
    for z in (-5,-8.5,-12,-15.5,-19):
        for q in (7.0,2.4): a,b=sorted((sg*q,sg*(q+.3))); box(a,T-.02,z-.15,b,T-.01,z+.15,'warm','ulrfb',0,.4)
SE=[]
for i in range(N):
    y=Y(i); z=z0-P*i-.62
    for k in range(18):
        x=-5.1+k*.6; 
        with at(x,y,z):
            box(-.24,.30,-.30,.24,.44,.20,'velvet','db',0,.35); box(-.25,.30,.20,.25,1.02,.30,'velvet','d',0,.35); box(-.05,0,.05,.05,.3,.2,'black','ud',0,.25)
        box(x-.32,y+.36,z-.26,x-.27,y+.62,z+.22,'black','d',0,.3); SE.append([round(x,2),round(y,2),round(z,2)])
    box(5.38,y+.36,z-.26,5.43,y+.62,z+.22,'black','d',0,.3); COL.append([0,y+.24,z,10.9,.48,.6,0]); COL.append([0,y+.7,z+.25,10.9,.6,.12,0])
# street front
box(-30,-.22,6.3,30,-.02,10.5,'concrete','dlrfb',1,.35); box(-30,-.4,10.5,30,-.14,24,'asphalt','dlrfb',1,.25); box(-30,-.3,10.4,30,-.02,10.6,'concrete','dlrb',0,.2)
quad((-45,-1,34),(0,17,0),(90,0,0),'night',np.array([(1,1),(1,0),(0,1),(0,0)]),0,.12)
box(-9.6,3.9,6.3,9.6,8,6.6,'brick','db',0,.4); box(-4,3.5,6.3,4,4.5,8.2,'cred','b',0,.7,fr='cinesign',lt='cinesign',rt='cinesign'); box(-3.9,3.48,6.5,3.9,3.5,8.1,'marq','ulrfb',0,.4)
COL+=[[0,1.5,12.3,40,3,.2,0],[-12,1.5,9,.2,3,8,0],[12,1.5,9,.2,3,8,0],[0,-.1,2,40,.2,20.8,0],[0,-.1,-4.45,17,.2,2.3,0]]
finish('theater',[(0,2,1.8,96),(0,.6,-13,64)],[[[-9,0,-3.2],[9,4.2,6]],[[-8.3,-2.6,-23],[8.3,4.4,-3.2]]],(19,5,34,-9,-2.2,-23.2,1,1.1,.98),sun=(0,1,0,0,0,0),sky=(.02,.03,.06,.01,.015,.035,.02,.02,.02),extra=dict(ground=GR,seats=SE,screen=[-6,yf+1.0,-22.79,12,5.0]))
