# Building blocks for every stage, and the packer: scene -> light baker -> mesh + light for the game (../game/level/NAME.*)
import numpy as np, sys, os, subprocess, json
from PIL import Image
T='../game/tex/'; OUT='../game/level/'; os.makedirs(OUT,exist_ok=True)
# name: texture, metres per repeat (0 = picture fills the face), shine 0..1, roughness, glow
M={'floor':('floor',2.4,.5,.12,0),'wall':('wall',2.4,.28,.3,0),'dark':('dark',1.6,.55,.12,0),'wood':('wood',1.6,.22,.4,0),'panel':('panel',1.6,.2,.45,0),'carpet':('carpet',1,0,1,0),
'plaster':('plaster',2,0,1,0),'ceil':('ceil',.6,0,1,0),'steel':('steel',1,.75,.3,0),'brass':('brass',1,.8,.25,0),'leather':('leather',.7,.18,.45,0),'concrete':('concrete',2.5,0,1,0),
'brick':('brick',1.2,0,1,0),'asphalt':('asphalt',2,0,1,0),'black':('black',.5,.25,.4,0),'leaf':('leaf',.5,.06,.7,0),'boxes':('boxes',1.6,.5,.35,0),'sign':('sign',0,.2,.4,0),'teller':('teller',0,.1,.5,0),
'screen':('screen',0,.1,.3,1.3),'atm':('atm',0,.25,.3,.35),'art':('art',0,.1,.4,0),'poster':('poster',0,.2,.3,.25),'money':('money',.16,0,.9,0),'clock':('clock',0,.1,.5,0),'city':('city',0,0,1,0),
'velvet':('velvet',.8,.04,.8,0),'curtain':('curtain',2,.03,.9,0),'cinecarpet':('cinecarpet',1.6,0,1,0),'foam':('foam',1.2,0,1,0),'rubber':('rubber',1,.05,.7,0),'white':('white',1,.1,.4,0),'yellow':('yellow',1,.12,.5,0),
'cred':('red',1.5,.42,.2,0),'cblue':('blue',1.5,.42,.2,0),'csilver':('silver',1.5,.42,.2,0),'rust':('rust',1,.05,.7,0),'cglass':('black',1,.6,.08,0),'road':('road',4,.34,.22,0),
'cinesign':('cinesign',0,.1,.4,1.6),'snack':('snack',0,.1,.4,1.2),'film1':('film1',0,.15,.3,.7),'film2':('film2',0,.15,.3,.7),'film3':('film3',0,.15,.3,.7),'rangesign':('rangesign',0,.1,.4,.5),
'front1':('front1',0,.04,.4,.55),'front2':('front2',0,.04,.4,.45),'front3':('front3',0,.04,.4,.55),'front4':('front4',0,.04,.4,.45),'night':('night',0,0,1,1.0),
'lane1':('lane1',0,0,.6,.1),'lane2':('lane2',0,0,.6,.1),'lane3':('lane3',0,0,.6,.1),'lane4':('lane4',0,0,.6,.1),'lane5':('lane5',0,0,.6,.1),
'screenm':('white',1,0,1,11,(.62,.78,1.)),'strip':('white',1,0,1,40,(1.,.62,.25)),'sconce':('white',1,0,1,160,(1.,.66,.34)),'sodium':('white',1,0,1,2600,(1.,.68,.36)),'neonp':('white',1,0,1,45,(1.,.16,.42)),'neonb':('white',1,0,1,45,(.2,.6,1.)),'fire':('white',1,0,1,300,(1.,.42,.10)),'warm':('white',1,0,1,85,(1.,.80,.55)),'marq':('white',1,0,1,7,(1.,.80,.55)),'rlight':('white',1,0,1,34,(1.,.95,.88)),'lampf':('white',1,0,1,30,(1.,.9,.7)),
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

def finish(name,PR,BOXES,G,sun=(-.42,.62,.66,7,6.3,5.1),sky=(1.3,1.4,1.5,.45,.75,1.4,.5,.5,.48),extra=None):
    """PR: reflection points (x,y,z,size); BOXES: the room each one belongs to (lo, hi); G: light grid for the people."""
    W=2048; D=float(os.environ.get('DEN',.045)); R=[]
    for i,(o,a,b,m,uv,tri,den) in enumerate(Q):
        d=den; la,lb=np.linalg.norm(a),np.linalg.norm(b); w=int(np.clip(round(la/D*d)+1,3,900)); h=int(np.clip(round(lb/D*d)+1,3,900)); R.append((h,w,i))
    R.sort(reverse=True); x=y=1; rh=0; PL={}
    for h,w,i in R:
        if x+w+2>W: x=1; y+=rh+2; rh=0
        PL[i]=(x,y,w,h); x+=w+2; rh=max(rh,h)
    Hh=y+rh+1; Hh=int(np.ceil(Hh/256)*256); print(name,len(Q),'faces, atlas',W,Hh,'colliders',len(COL),flush=True)
    def write():
        with open('scene_'+name+'.txt','w') as f:
            f.write(f'{W} {Hh} {len(Q)} {len(PR)}\n')
            for i,(o,a,b,m,uv,tri,den) in enumerate(Q):
                al=np.clip(AL[m],.02,.85); g=M[m][4]*(np.array(M[m][5]) if len(M[m])>5 else AL[m] if m not in('light','lampw') else np.array((1,.93,.82))); f.write(' '.join('%.5f'%v for v in (*o,*a,*b,*al,*g))+' %d %d %d %d %d %d\n'%(tri,m=='glass',*PL[i]))
            for p in PR: f.write('%f %f %f %d\n'%p)
            f.write('%d %d %d %f %f %f %f %f %f\n'%G)
    def pack():
        L=np.fromfile('light_'+name+'.f32','<f4').reshape(Hh,W,4)[...,:3]
        RNG=6.; enc=lambda v:(np.sqrt(np.clip(v,0,RNG)/RNG)*255+.5).astype('uint8')
        # spread chart edges into the gaps
        msk=np.zeros((Hh,W),bool)
        for x,y,w,h in PL.values(): msk[y:y+h,x:x+w]=1
        for _ in range(2):
            for dy,dx in ((0,1),(0,-1),(1,0),(-1,0)):
                s=np.roll(L,(dy,dx),(0,1)); sm=np.roll(msk,(dy,dx),(0,1)); t=sm&~msk; L[t]=s[t]; msk|=t
        Image.fromarray(enc(L)).save(OUT+name+'_light.png')
        C=np.fromfile('cube_'+name+'.f32','<f4'); k=0
        for i,p in enumerate(PR): n=p[3]; c=C[k:k+18*n*n].reshape(6,n,n,3); k+=18*n*n; Image.fromarray(enc(np.concatenate(list(c),1))).save(OUT+f'{name}_cube{i}.png')
        np.fromfile('grid_'+name+'.f32','<f4').astype('<f2').tofile(OUT+name+'_grid.bin')
        mats=list(dict.fromkeys(q[3] for q in Q)); info=dict(range=RNG,grid=G,col=[[round(float(v),3) for v in c] for c in COL],probes=PR,boxes=BOXES,extra=extra or {},mats=[]); buf=b''
        for m in mats:
            v=[];ix=[]
            for i,(o,a,b,mm,uv,tri,den) in enumerate(Q):
                if mm!=m: continue
                x,y,w,h=PL[i]; n=np.cross(a,b); n/=np.linalg.norm(n); b0=len(v)
                c=[(o,0,0,0),(o+a,1,0,1),(o+b,0,1,2)]+([] if tri else [(o+a+b,1,1,3)])
                for p,s,t,k in c: v.append((*p,*n,*uv[k],(x+.5+s*(w-1))/W,(y+.5+t*(h-1))/Hh))
                ix+= [b0,b0+2,b0+1] if tri else [b0,b0+2,b0+1,b0+1,b0+2,b0+3]
            v=np.array(v,'<f4'); ix=np.array(ix,'<i4'); info['mats'].append(dict(n=m,tex=M[m][0],shine=M[m][2],rough=M[m][3],glow=.9 if m=='marq' else min(M[m][4],2.5),col=list(M[m][5]) if len(M[m])>5 else [1,1,1],v=len(v),i=len(ix),at=len(buf))); buf+=v.tobytes()+ix.tobytes()
        open(OUT+name+'.bin','wb').write(buf); json.dump(info,open(OUT+name+'.json','w')); print('packed',len(buf)//1024,'KB', sum(m['i'] for m in info['mats'])//3,'triangles')
    if 'pack' not in sys.argv:
        write(); subprocess.check_call(['./bake','scene_'+name+'.txt',os.environ.get('SPP','24'),name]+[str(v) for v in (*sun,*sky)])
    pack()

def prism(P,w,m,uvs=1.5,side=None,den=1):   # side outline (z,y), pulled out to a width along x; P runs so that the outside is on the left
    P=[np.array(p,float) for p in P]; n=len(P); s=M[m][1] or 1; c=sum(P)/n; L=0
    for i in range(n):
        a,b=P[i],P[(i+1)%n]; d=np.linalg.norm(b-a); o=np.array((-w/2,a[1],a[0])); e=np.array((0,b[1]-a[1],b[0]-a[0])); x=np.array((w,0,0)); uv=np.array([(0,L),(0,L+d),(w,L),(w,L+d)])/s; q=(e,x,uv) 
        if np.dot(np.cross(e,x)[1:],np.array((a+b)/2-c)[::-1])<0: q=(x,e,uv[[0,2,1,3]])
        quad(o,q[0],q[1],m,q[2],0,den); L+=d
        for sg in (-1,1):
            o=np.array((sg*w/2,c[1],c[0])); A=np.array((0,*(a-c)[::-1])); C=np.array((0,*(b-c)[::-1]))
            if np.cross(A,C)[0]*sg<0: A,C=C,A
            quad(o,A,C,side or m,np.array([(c[0],c[1]),(c[0]+A[2],c[1]+A[1]),(c[0]+C[2],c[1]+C[1]),(0,0)])/s,1,den)
def car(x,z,r,m='cred',wreck=0,lamps=0):
    with at(x,0,z,r):
        body=[(-2.15,.32),(2.12,.32),(2.2,.5),(2.16,.72),(1.98,.80),(1.15,.90),(.55,1.36),(.2,1.42),(-.95,1.42),(-1.3,1.36),(-1.95,.96),(-2.2,.90),(-2.24,.5)]
        prism(body,1.68,m,den=.7)
        for sg in (-1,1):
            X0=sg*.845; g=[(-1.55,.95),(.98,.95),(.50,1.31),(-.95,1.36),(-1.22,1.31)]; c=np.mean(np.array(g),0)
            for i in range(5):
                a,b=np.array(g[i]),np.array(g[(i+1)%5]); A=np.array((0,*(a-c)[::-1])); C=np.array((0,*(b-c)[::-1]))
                if np.cross(A,C)[0]*sg<0: A,C=C,A
                quad((X0,c[1],c[0]),A,C,'cglass',np.zeros((4,2)),1,.4)
            for zz in (-1.35,1.33): cyl(0,0,0,0,0,m,3,0,0) if 0 else None; wheel(sg*.80,zz)
        quad((-.74,.93,1.125),(1.48,0,0),(0,.40,-.525),'cglass',np.zeros((4,2)),0,.5); quad((-.70,1.34,-1.33),(0,-.34,-.56),(1.40,0,0),'cglass',np.zeros((4,2)),0,.5) 
        for sg in (-1,1): box(sg*.62-.16,.60,2.12,sg*.62+.16,.72,2.21,'lampf' if lamps else 'white','b',0,.4); box(sg*.66-.12,.70,-2.26,sg*.66+.12,.84,-2.2,'cred','f',0,.4)
        box(-.86,.34,2.12,.86,.46,2.24,'black','b',0,.4); box(-.86,.34,-2.28,.86,.46,-2.18,'black','f',0,.4)
        p=X@np.array([0,.55,0,1]); COL.append([*p[:3],1.75,1.1,4.5,float(np.arctan2(X[0,2],X[0,0]))]); p=X@np.array([0,1.2,-.3,1]); COL.append([*p[:3],1.6,.5,2.0,float(np.arctan2(X[0,2],X[0,0]))])
def wheel(x,z):
    n=12; A=np.arange(n+1)*2*np.pi/n; r=.33; w=.11
    for i in range(n):
        a,b=A[i],A[i+1]; p=np.array((x-w,r+np.sin(a)*r,z+np.cos(a)*r)); q=np.array((x-w,r+np.sin(b)*r,z+np.cos(b)*r)); quad(p,q-p,(2*w,0,0),'rubber',np.array([(0,0),(.2,0),(0,.2),(.2,.2)]),0,.3)
        for sg in (-1,1):
            o=np.array((x+sg*w,r,z))
            for k,rr,mm in ((0,r,'rubber'),(.004,.2,'csilver')):
                u,v_=np.array((sg*k,np.sin(a)*rr,np.cos(a)*rr)),np.array((sg*k,np.sin(b)*rr,np.cos(b)*rr)); o2=o+np.array((sg*k,0,0)); u=u-np.array((sg*k,0,0)); v_=v_-np.array((sg*k,0,0)); 
                if np.cross(u,v_)[0]*sg<0: u,v_=v_,u
                quad(o2,u,v_,mm,np.array([(0,0),(.1,0),(0,.1),(0,0)]),1,.3)
