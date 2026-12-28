# The bank: writes the scene for the light baker (scene.txt), then packs mesh + light for the game (../game/level/bank.*)
import numpy as np, sys, os, subprocess, json
from PIL import Image
T='../game/tex/'; OUT='../game/level/'; os.makedirs(OUT,exist_ok=True)
# name: texture, metres per repeat (0 = picture fills the face), shine 0..1, roughness, glow
M={'floor':('floor',2.4,.5,.12,0),'wall':('wall',2.4,.28,.3,0),'dark':('dark',1.6,.55,.12,0),'wood':('wood',1.6,.22,.4,0),'panel':('panel',1.6,.2,.45,0),'carpet':('carpet',1,0,1,0),
'plaster':('plaster',2,0,1,0),'ceil':('ceil',.6,0,1,0),'steel':('steel',1,.75,.3,0),'brass':('brass',1,.8,.25,0),'leather':('leather',.7,.18,.45,0),'concrete':('concrete',2.5,0,1,0),
'brick':('brick',1.2,0,1,0),'asphalt':('asphalt',2,0,1,0),'black':('black',.5,.25,.4,0),'leaf':('leaf',.5,.06,.7,0),'boxes':('boxes',1.6,.5,.35,0),'sign':('sign',0,.2,.4,0),'teller':('teller',0,.1,.5,0),
'screen':('screen',0,.1,.3,1.3),'atm':('atm',0,.25,.3,.35),'art':('art',0,.1,.4,0),'poster':('poster',0,.2,.3,.25),'money':('money',.16,0,.9,0),'clock':('clock',0,.1,.5,0),'city':('city',0,0,1,0),
'light':('ceil',.6,0,1,15),'lampw':('plaster',1,0,1,14),'glass':('plaster',1,1,.05,0)}
lin=lambda c:np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
AL={k:lin(np.asarray(Image.open(T+m[0]+'.png').convert('RGB').resize((64,64)))/255.).reshape(-1,3).mean(0) for k,m in M.items()}
Q=[]; COL=[]; DYN=[]; X=np.eye(4)
class at:
    def __init__(s,x,y,z,r=0): a=np.radians(r); s.m=np.array([[np.cos(a),0,np.sin(a),x],[0,1,0,y],[-np.sin(a),0,np.cos(a),z],[0,0,0,1.]])
    def __enter__(s): global X; s.p=X; X=X@s.m
    def __exit__(s,*a): global X; X=s.p
def quad(o,a,b,m,uv,tri=0,den=1): o,a,b=map(lambda v:np.array(v,float),(o,a,b)); Q.append((X[:3,:3]@o+X[:3,3],X[:3,:3]@a,X[:3,:3]@b,m,uv,tri,den))
def face(ax,o,a,b,m,den=1):
    s=M[m][1]; o,a,b=np.array(o,float),np.array(a,float),np.array(b,float); P=[o,o+a,o+b,o+a+b]
    f={'+y':lambda p:(p[0],p[2]),'-y':lambda p:(p[0],-p[2]),'+z':lambda p:(p[0],-p[1]),'-z':lambda p:(-p[0],-p[1]),'+x':lambda p:(-p[2],-p[1]),'-x':lambda p:(p[2],-p[1])}[ax]
    u=np.array([f(p) for p in P])
    if s==0: u=(u-u.min(0))/(u.max(0)-u.min(0))
    else: u=u/s
    quad(o,a,b,m,u,0,den)
def box(x0,y0,z0,x1,y1,z1,m,skip='',col=1,den=1,**k):
    x,y,z=x1-x0,y1-y0,z1-z0; g=lambda f:k.get(f,m)
    if 'u' not in skip: face('+y',(x0,y1,z0),(0,0,z),(x,0,0),g('up'),den)
    if 'd' not in skip: face('-y',(x0,y0,z0),(x,0,0),(0,0,z),g('dn'),den)
    if 'r' not in skip: face('+x',(x1,y0,z0),(0,y,0),(0,0,z),g('rt'),den)
    if 'l' not in skip: face('-x',(x0,y0,z0),(0,0,z),(0,y,0),g('lt'),den)
    if 'f' not in skip: face('+z',(x0,y0,z1),(x,0,0),(0,y,0),g('fr'),den)
    if 'b' not in skip: face('-z',(x0,y0,z0),(0,y,0),(x,0,0),g('bk'),den)
    if col:
        c=X@np.array([(x0+x1)/2,(y0+y1)/2,(z0+z1)/2,1]); COL.append([*c[:3],x,y,z,float(np.arctan2(X[0,2],X[0,0]))])
def cyl(x,y,z,r,h,m,n=14,cap=1,col=1,axis='y',r2=None,den=1):
    s=M[m][1] or 1; A=np.arange(n+1)*2*np.pi/n; c,d=np.cos(A)*r,np.sin(A)*r
    pt=(lambda a,b,t:np.array((x+a,y+t,z-b))) if axis=='y' else (lambda a,b,t:np.array((x+a,y+b,z+t)))
    for i in range(n):
        p,q=pt(c[i],d[i],0),pt(c[i+1],d[i+1],0); up=pt(c[i],d[i],h)-p; w=2*np.pi*r/n/s; u=np.array([(i*w,0),((i+1)*w,0),(i*w,-h/s),((i+1)*w,-h/s)]); quad(p,q-p,up,m,u,0,den)
        if cap:
            for t,sg in ((h,1),(0,-1)):
                o=pt(0,0,t); a,b=pt(c[i],d[i],t)-o,pt(c[i+1],d[i+1],t)-o; uv=np.array([(0,0),(c[i],d[i]),(c[i+1],d[i+1]),(0,0)])/s
                if sg<0: a,b=b,a; uv=uv[[0,2,1,3]]
                quad(o,a,b,m,uv,1,den)
    if col and axis=='y': k=X@np.array([x,y+h/2,z,1]); COL.append([*k[:3],1.7*r,h,1.7*r,0.])
def ball(x,y,z,r,m,n=8,sq=1):
    # faceted blob out of triangles
    s=M[m][1]; P=lambda i,j:np.array((x+r*np.sin(np.pi*j/5)*np.cos(2*np.pi*i/n),y+r*sq*np.cos(np.pi*j/5),z-r*np.sin(np.pi*j/5)*np.sin(2*np.pi*i/n)))
    for j in range(5):
        for i in range(n):
            a,b,c,d=P(i,j+1),P(i+1,j+1),P(i,j),P(i+1,j)
            if j<4: quad(a,b-a,c-a,m,np.array([a[:2],b[:2],c[:2],a[:2]])/s,1,.4)
            if j>0: quad(d,c-d,b-d,m,np.array([d[:2],c[:2],b[:2],d[:2]])/s,1,.4)
def wallx(x0,x1,z0,z1,h,m,holes=(),mb=None,y0=0):   # a wall running along x (thickness z0..z1) with openings (a,b,bottom,top)
    e=x0
    for a,b,lo,hi in sorted(holes):
        if a>e: box(e,y0,z0,a,h,z1,m,'d',bk=mb or m)
        if lo>y0: box(a,y0,z0,b,lo,z1,m,'dlr',bk=mb or m)
        if hi<h: box(a,hi,z0,b,h,z1,m,'lr',bk=mb or m)
        e=b
    if e<x1: box(e,y0,z0,x1,h,z1,m,'d',bk=mb or m)
def glass(x0,y0,z0,x1,y1,z1,col=1):   # thin pane (shown, lets the baked light through)
    box(x0,y0,z0,x1,y1,z1,'glass','',col); COL[-1].append(1)
def chair(x,z,r,m='leather'):
    with at(x,0,z,r):
        cyl(0,0,0,.27,.04,'black',10,1,0,den=.5); cyl(0,.04,0,.03,.4,'steel',6,0,0,den=.4); box(-.25,.43,-.25,.25,.53,.25,m,'',1); box(-.24,.6,.2,.24,1.12,.28,m,'',1); box(-.03,.5,.24,.03,.64,.28,'black','ud',0,.5)
        for s in (-1,1): box(s*.28-.025,.66,-.16,s*.28+.025,.7,.16,'black','',0,.5); box(s*.28-.02,.46,-.02,s*.28+.02,.66,.02,'black','ud',0,.4)
def desk(x,z,r,mon=1):
    with at(x,0,z,r):
        box(-.9,.72,-.42,.9,.77,.42,'wood'); box(-.88,0,-.4,-.45,.72,.4,'panel','ud'); box(.84,0,-.4,.88,.72,.4,'panel','ud',0); box(-.45,.2,-.4,.84,.72,-.37,'panel','',0)
        if mon: box(-.28,.9,-.1,.28,1.26,-.07,'black','',0,fr='screen'); box(-.03,.78,-.1,.03,.92,-.07,'black','ud',0,.5); box(-.12,.77,-.18,.12,.785,.02,'black','d',0,.5); box(-.22,.77,.1,.22,.79,.24,'black','d',0,.7)
        box(.5,.77,-.1,.72,.8,.2,'plaster','d',0,.6)
def plant(x,z,s=1,seed=0):
    r=np.random.default_rng(seed); cyl(x,0,z,.24*s,.5*s,'dark',12,1,1)
    cyl(x,.5*s,z,.03,.5*s,'panel',5,0,0,den=.4)
    for i in range(6): a=i*1.05+seed; ball(x+np.cos(a)*.22*s,(.95+r.uniform(0,.55))*s,z+np.sin(a)*.22*s,(.2+r.uniform(0,.09))*s,'leaf',6,.8)
# ---------- shell ----------
H=4.6; HB=3.2
box(-10,-.2,-3.4,10,0,6,'floor','dlrfb'); box(-10,-.2,-9,10,0,-3.4,'carpet','dlrfb'); box(-10,-.2,-14,1.8,0,-9,'carpet','dlrfb'); box(1.8,-.2,-14,10,0,-9,'concrete','dlrfb')
wallx(-10.2,10.2,6,6.3,5.6,'brick',[(-8.6,-5.4,.9,3.4),(-4.6,-2.4,.9,3.4),(-1.5,1.5,0,2.7),(2.4,4.6,.9,3.4),(5.4,8.6,.9,3.4)],'wall')
box(-10.3,0,-14.3,-10,H,6,'plaster','d',rt='wall'); box(10,0,-14.3,10.3,H,6,'plaster','d',lt='wall')
wallx(-10,10,-14.3,-14,H,'plaster',[])
box(-10,H,-3.4,10,H+.2,6,'ceil','ulrfb'); box(-10,HB,-14,10,HB+.2,-3.4,'ceil','ulrb',fr='plaster'); box(-10,HB,-3.42,10,H,-3.4,'wall','ulrb',0)
box(-3.6,3.42,-3.4,3.6,4.3,-3.32,'brass','',0,fr='sign')
# base boards and a cornice in the lobby
for s in (-1,1):
    x=s*10; a,b=sorted((x,x-s*.04)); box(a,0,-3.4,b,.22,6,'dark','d',0,.6); a,b=sorted((x,x-s*.16)); box(a,H-.28,-3.4,b,H,6,'plaster','u',0,.6)
box(-10,H-.28,5.84,10,H,6,'plaster','u',0,.6)
# windows and the entrance
for a,b in ((-8.6,-5.4),(-4.6,-2.4),(2.4,4.6),(5.4,8.6)):
    for c in (a,(a+b)/2,b): box(c-.04,.9,6.08,c+.04,3.4,6.2,'black','ud',0,.5)
    for y in (.9,2.6,3.34): box(a,y,6.08,b,y+.06,6.2,'black','lr',0,.5)
    glass(a,.96,6.13,b,3.36,6.15); box(a-.08,.84,5.86,b+.08,.9,6.02,'dark','',0,.7)
for x in (-1.5,-.04,1.42): box(x,0,6.08,x+.08,2.7,6.2,'brass','ud',0,.5)
box(-1.5,2.62,6.08,1.5,2.7,6.2,'brass','lr',0,.5)
# columns
for x in (-5,5):
    for z in (0,3.6): box(x-.42,0,z-.42,x+.42,.35,z+.42,'dark','d'); cyl(x,.35,z,.31,H-.85,'wall',20,0,1); box(x-.42,H-.5,z-.42,x+.42,H,z+.42,'plaster','u',0)
# lobby lights: two rows of square panels, brass pendant drums
for x in (-7.5,-2.5,2.5,7.5):
    for z in (-1.8,1.8,4.6): box(x-.62,H-.03,z-.62,x+.62,H,z+.62,'plaster','u',0,.6); box(x-.55,H-.035,z-.55,x+.55,H-.03,z+.55,'light','ulrfb',0,.3)
for x in (-8,-4.8,-1.6,1.6,4.8,8):
    for z in (-5.2,-7.6): box(x-.6,HB-.02,z-.3,x+.6,HB-.01,z+.3,'light','ulrfb',0,.3)
for x in (-8,-4.4,-.8):
    for z in (-10.4,-12.8): box(x-.6,HB-.02,z-.3,x+.6,HB-.01,z+.3,'light','ulrfb',0,.3)
for x in (3.2,5.9,8.6):
    for z in (-10.2,-12.7): box(x-.6,HB-.02,z-.3,x+.6,HB-.01,z+.3,'light','ulrfb',0,.3)
box(-10.4,H+.22,-14.4,10.4,H+.3,6.4,'plaster','',0,.15)
# ---------- teller line ----------
for a,b in ((-7.4,7.4),):
    box(a,0,-3.4,b,1.02,-2.85,'panel','d'); box(a-.06,1.02,-3.55,b+.06,1.09,-2.76,'dark'); box(a-.02,0,-2.87,b+.02,.16,-2.8,'dark','d',0,.7)
    for i in range(7): x=a+.4+i*2.1; box(x,.24,-2.85,x+1.7,.94,-2.82,'wood','b',0)
    for i in range(6): x=a+2.3+i*2.1; box(x-.02,1.09,-3.2,x+.02,2.15,-3.14,'brass','d',0,.5)
for i in range(6):
    x=-7.4+2.3+i*2.1; x0=x-2.06 if i else -7.4
    glass(x0,1.36,-3.18,x-.03,2.1,-3.16); box(x0+.72,2.12,-3.2,x0+1.3,2.3,-3.15,'brass','',0,.7,fr='teller')
glass(5.44,1.36,-3.18,7.4,2.1,-3.16)
box(-7.4,2.1,-3.2,7.4,2.15,-3.14,'brass','',0,.5)
for x in (-6.2,-2,2.2,6.3): box(x-.26,1.09,-3.5,x+.26,1.12,-3.3,'black','d',0,.5); box(x-.24,1.2,-3.52,x+.24,1.52,-3.49,'black','',0,.8,bk='screen')
for x in (-10,7.4): box(x,0,-3.4,x+.9,1.02,-3.25,'panel','d') if x<0 else box(9.2,0,-3.4,10,1.02,-3.25,'panel','d')
# ---------- lobby furniture ----------
box(-3,0.004,1.1,3,.012,4.6,'carpet','dlrfb',0)
for x,r in ((-8.9,90),(8.9,-90)):
    with at(x,0,2.2,r):
        for i in (-1,0,1): box(i*.72-.35,.28,-.36,i*.72+.35,.46,.36,'leather')
        box(-1.1,.12,-.4,1.1,.28,.36,'leather','d'); box(-1.1,.46,-.44,1.1,.92,-.26,'leather','d'); 
        for s in (-1,1): box(s*1.17-.08,.1,-.42,s*1.17+.08,.62,.36,'leather','d')
        for a in (-1,1):
            for b in (-.34,.3): box(a*1.05-.03,0,b-.03,a*1.05+.03,.12,b+.03,'brass','ud',0,.4)
box(-8.1,.36,1.7,-7.5,.41,2.7,'dark'); box(-7.85,0,2.1,-7.75,.36,2.3,'brass','ud',0,.5)
with at(0,0,2.9): # writing stand
    box(-.8,1.02,-.32,.8,1.07,.32,'dark'); box(-.1,0,-.1,.1,1.02,.1,'panel','ud'); box(-.45,0,-.25,.45,.06,.25,'dark','d',0); box(-.6,1.07,-.15,-.35,1.085,.1,'plaster','d',0,.6); box(.2,1.07,-.1,.42,1.085,.15,'plaster','d',0,.6)
for x in (-2.6,-.9,.9,2.6):
    for z in (-1.35,.1): cyl(x,0,z,.16,.03,'brass',12,1,0,den=.5); cyl(x,.03,z,.028,.94,'brass',8,1,1,den=.5)
for z in (-1.35,.1):
    for a,b in ((-2.6,-.9),(.9,2.6)): box(a,.86,z-.004,b,.91,z+.004,'leather','lr',0,.4)
for x,z,s,k in ((-9.3,5.3,1.15,1),(9.3,5.3,1.15,2),(-9.3,-2.5,1.05,3),(9.3,.3,1.05,4),(-1.4,-13.5,1,5)): plant(x,z,s,k)
for i,z in enumerate((-1.2,-.2,.8)): box(-10,0,z-.36,-9.62,1.85,z+.36,'black','dl',1,1,rt='atm') if i<2 else 0
box(9.95,1.5,1.2,10,2.7,3.1,'panel','r',0,1,lt='art'); box(-10,1.4,3.6,-9.96,2.8,4.6,'black','l',0,1,rt='poster'); box(9.95,2.9,-2,10,3.5,-1.4,'panel','r',0,1,lt='clock')
# ---------- back office ----------
wallx(-10,10,-9.15,-9,HB,'plaster',[(-5.2,-4.1,0,2.2),(-9,-6,.95,2.3),(3.7,6.3,0,2.45)])
box(-5.24,0,-9.18,-5.2,2.24,-8.97,'wood','ud',0,.5); box(-4.1,0,-9.18,-4.06,2.24,-8.97,'wood','ud',0,.5); box(-5.24,2.2,-9.18,-4.06,2.26,-8.97,'wood','',0,.5); glass(-9,.95,-9.09,-6,2.3,-9.06)
for x,z,r in ((-7,-6.4,0),(-2.6,-6.4,0),(1.6,-6.4,180),(7.6,-6.2,90)):
    desk(x,z,r); 
    a=np.radians(r); chair(x+np.sin(a)*.95,z+np.cos(a)*.95,r+12)
for x in (-1.2,-.5,.2): box(x-.33,0,-8.98,x+.33,1.35,-8.45,'steel','db'); [box(x-.3,.06+i*.43,-8.45,x+.3,.45+i*.43,-8.43,'steel','b',0,.7) for i in range(3)]; [box(x-.08,.3+i*.43,-8.43,x+.08,.33+i*.43,-8.4,'black','b',0,.4) for i in range(3)]
box(9.4,0,-8.9,10,2,-7.6,'wood','dr'); [box(9.42,.1+i*.47,-8.86,9.44,.5+i*.47,-7.64,'panel','r',0,.6) for i in range(4)]
# ---------- manager's office ----------
wallx(1.65,1.8,-14,-9.15,HB,'plaster') if 0 else box(1.65,0,-14,1.8,HB,-9.15,'plaster','d')
desk(-6.4,-12.1,180); chair(-6.4,-13.1,180); chair(-7.1,-10.8,20); chair(-5.7,-10.8,-20)
box(-9.98,0,-13.6,-9.6,2.1,-11.4,'panel','dl'); 
for i in range(4):
    r=np.random.default_rng(i); z=-13.5
    while z<-11.6: w=r.uniform(.04,.09); h=r.uniform(.24,.34); box(-9.62,.14+i*.48,z,-9.56,.14+i*.48+h,z+w,['leather','dark','leaf','carpet','wood'][r.integers(5)],'dlb',0,.4); z+=w+.006
box(-4.2,1.3,-14,-2.6,2.3,-13.96,'panel','b',0,1,fr='art')
# ---------- vault ----------
for z0,z1,f in ((-14,-13.55,'fr'),): box(1.8,0,z0,10,2.6,z1,'steel','db',1,1,fr='boxes')
box(9.55,0,-13.55,10,2.6,-9.6,'steel','dr',1,1,lt='boxes')
box(5,0,-12.2,7,.86,-11.3,'steel','d'); box(4.96,.86,-12.24,7.04,.9,-11.26,'dark','')
r=np.random.default_rng(3)
for i in range(5):
    for j in range(3):
        for k in range(1+int(r.integers(0,4))): x=5.2+i*.34; z=-12.1+j*.27; y=.9+k*.07; box(x,y,z,x+.3,y+.066,z+.2,'money','d',0,.6)
# round vault door: frame ring in the opening, the door itself swung open on the left
for x in (3.7,6.3): box(x-.16,0,-9.3,x+.16,2.6,-8.85,'steel','d')
box(3.54,2.45,-9.3,6.46,2.75,-8.85,'steel','')
with at(3.55,0,-8.8,-78+180):
    cyl(-1.32,1.28,-.02,1.22,.34,'steel',28,1,0,'z'); cyl(-1.32,1.28,.32,1.05,.1,'steel',28,1,0,'z'); cyl(-1.32,1.28,-.12,.98,.1,'steel',28,1,0,'z')
    for i in range(8): a=i*np.pi/4; cyl(-1.32+np.cos(a)*.84,1.28+np.sin(a)*.84,-.2,.06,.1,'brass',8,1,0,'z',den=.6)
    cyl(-1.32,1.28,.42,.1,.12,'brass',12,1,0,'z',den=.6)
    for i in range(3): a=i*np.pi/3; c,s=np.cos(a)*.4,np.sin(a)*.4; quad((-1.32-c-s*.06,1.28-s+c*.06,.54),(2*c,2*s,0),(-s*-.12,c*-.12,0) if 0 else (s*.12,-c*.12,0),'brass',np.array([(0,0),(1,0),(0,.1),(1,.1)]),0,.6); quad((-1.32-c-s*.06,1.28-s+c*.06,.54),(s*.12,-c*.12,0),(2*c,2*s,0),'brass',np.array([(0,0),(0,.1),(1,0),(1,.1)]),0,.6)
    COL.append([*(X@np.array([-1.32,1.28,.16,1]))[:3],2.4,2.5,.4,float(np.arctan2(X[0,2],X[0,0]))])
# ---------- street ----------
box(-30,-.22,6.3,30,-.02,10.5,'concrete','dlrfb',1,.35); box(-30,-.4,10.5,30,-.14,24,'asphalt','dlrfb',1,.25); box(-30,-.3,10.4,30,-.02,10.6,'concrete','dlrb',0,.2)
quad((-45,-1,34),(0,17,0),(90,0,0),'city',np.array([(1,1),(1,0),(0,1),(0,0)]),0,.12)
box(-11.5,0,6.3,-10.2,7,6.6,'brick','d',0,.5); box(10.2,0,6.3,11.5,7,6.6,'brick','d',0,.5); box(-11.5,5.6,6,11.5,7,6.6,'concrete','',0,.5); box(-3.2,4.1,6.3,3.2,4.9,6.36,'brass','b',0,.6,fr='sign')
COL+= [[0,1.5,12.3,40,3,.2,0],[-12,1.5,9,.2,3,8,0],[12,1.5,9,.2,3,8,0],[0,-.1,0,40,.2,40,0]]
# ---------- lightmap atlas ----------
W=2048; D=float(os.environ.get('DEN',.045)); R=[]
for i,(o,a,b,m,uv,tri,den) in enumerate(Q):
    d=den; la,lb=np.linalg.norm(a),np.linalg.norm(b); w=int(np.clip(round(la/D*d)+1,3,900)); h=int(np.clip(round(lb/D*d)+1,3,900)); R.append((h,w,i))
R.sort(reverse=True); x=y=1; rh=0; PL={}
for h,w,i in R:
    if x+w+2>W: x=1; y+=rh+2; rh=0
    PL[i]=(x,y,w,h); x+=w+2; rh=max(rh,h)
Hh=y+rh+1; Hh=int(np.ceil(Hh/256)*256); print(len(Q),'faces, atlas',W,Hh,'colliders',len(COL))
PR=[(0,2.1,1.6,96),(0,1.7,-6.3,64),(-5,1.7,-11.4,64),(5.4,1.7,-10.8,64)]; G=(21,3,27,-10,.35,-14.5,1,.75,.93)
def write():
    with open('scene.txt','w') as f:
        f.write(f'{W} {Hh} {len(Q)} {len(PR)}\n')
        for i,(o,a,b,m,uv,tri,den) in enumerate(Q):
            al=np.clip(AL[m],.02,.85); g=M[m][4]*(AL[m] if m not in('light','lampw') else np.array((1,.93,.82))); f.write(' '.join('%.5f'%v for v in (*o,*a,*b,*al,*g))+' %d %d %d %d %d %d\n'%(tri,m=='glass',*PL[i]))
        for p in PR: f.write('%f %f %f %d\n'%p)
        f.write('%d %d %d %f %f %f %f %f %f\n'%G)
def pack():
    L=np.fromfile('light.f32','<f4').reshape(Hh,W,4)[...,:3]
    RNG=6.; enc=lambda v:(np.sqrt(np.clip(v,0,RNG)/RNG)*255+.5).astype('uint8')
    # spread chart edges into the gaps
    msk=np.zeros((Hh,W),bool)
    for x,y,w,h in PL.values(): msk[y:y+h,x:x+w]=1
    for _ in range(2):
        for dy,dx in ((0,1),(0,-1),(1,0),(-1,0)):
            s=np.roll(L,(dy,dx),(0,1)); sm=np.roll(msk,(dy,dx),(0,1)); t=sm&~msk; L[t]=s[t]; msk|=t
    Image.fromarray(enc(L)).save(OUT+'light.png')
    C=np.fromfile('cube.f32','<f4'); k=0
    for i,p in enumerate(PR): n=p[3]; c=C[k:k+18*n*n].reshape(6,n,n,3); k+=18*n*n; Image.fromarray(enc(np.concatenate(list(c),1))).save(OUT+f'cube{i}.png')
    np.fromfile('grid.f32','<f4').astype('<f2').tofile(OUT+'grid.bin')
    mats=list(dict.fromkeys(q[3] for q in Q)); info=dict(range=RNG,grid=G,col=[[round(float(v),3) for v in c] for c in COL],probes=PR,mats=[]); buf=b''
    for m in mats:
        v=[];ix=[]
        for i,(o,a,b,mm,uv,tri,den) in enumerate(Q):
            if mm!=m: continue
            x,y,w,h=PL[i]; n=np.cross(a,b); n/=np.linalg.norm(n); b0=len(v)
            c=[(o,0,0,0),(o+a,1,0,1),(o+b,0,1,2)]+([] if tri else [(o+a+b,1,1,3)])
            for p,s,t,k in c: v.append((*p,*n,*uv[k],(x+.5+s*(w-1))/W,(y+.5+t*(h-1))/Hh))
            ix+= [b0,b0+2,b0+1] if tri else [b0,b0+2,b0+1,b0+1,b0+2,b0+3]
        v=np.array(v,'<f4'); ix=np.array(ix,'<i4'); info['mats'].append(dict(n=m,tex=M[m][0],shine=M[m][2],rough=M[m][3],glow=M[m][4] if m not in('light','lampw') else 2.5,v=len(v),i=len(ix),at=len(buf))); buf+=v.tobytes()+ix.tobytes()
    open(OUT+'bank.bin','wb').write(buf); json.dump(info,open(OUT+'bank.json','w')); print('packed',len(buf)//1024,'KB', sum(m['i'] for m in info['mats'])//3,'triangles')
if 'pack' not in sys.argv:
    write(); subprocess.check_call(['./bake','scene.txt',os.environ.get('SPP','24')])
pack()
