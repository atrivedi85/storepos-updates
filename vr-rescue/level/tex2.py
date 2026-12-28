# Textures for the theater, the night street and the range. Same rule: everything drawn here.
exec(open('tex.py').read().split("f=marble(1024")[0])
import math
B='/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'; S='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'; ft=lambda p,s:ImageFont.truetype(p,s)
def pic(n,w,h,fn): im=Image.new('RGB',(w,h)); fn(im,ImageDraw.Draw(im)); im.save(O+n+'.png'); return im
def flat(n,c,g=6,s=1,q=512): a=np.zeros((q,q,3))+np.array(c); a+=(noise(q,s,3,.6,hash(n)%999)*g)[...,None]; save(n,a)
flat('velvet',(122,20,26),9,1); flat('rubber',(40,40,42),7,3); flat('white',(230,230,228),1,2,256); flat('yellow',(214,170,30),6,2,256); flat('red',(150,24,20),4,2,256); flat('blue',(30,62,128),4,2,256); flat('silver',(150,154,160),4,2,256); flat('rust',(110,58,34),20,6)
y,x=np.mgrid[0:512,0:512]; c=np.zeros((512,512,3))+np.array((104,16,22)); f=.5+.5*np.sin(x/512*2*np.pi*8+np.sin(y/512*2*np.pi)*.4); c*=(.28+.9*f)[...,None]; c+=(noise(512,1,2,.6,7)*3)[...,None]; save('curtain',c)
c=np.zeros((512,512,3))+np.array((38,14,40)); im=Image.fromarray(c.astype('uint8')); d=ImageDraw.Draw(im); r=np.random.default_rng(3)
for i in range(60):
    a,b=r.integers(20,490,2); q=int(r.integers(7,22)); k=[(214,150,50),(180,40,60),(60,110,170)][i%3]
    if i%2: d.ellipse((a-q,b-q,a+q,b+q),outline=k,width=3)
    else: d.polygon([(a+math.cos(t*math.pi/5)*(q if t%2==0 else q*.4),b+math.sin(t*math.pi/5)*(q if t%2==0 else q*.4)) for t in range(10)],fill=k)
c=np.asarray(im).astype(float)+(noise(512,1,2,.6,9)*5)[...,None]; save('cinecarpet',c)
c=np.zeros((512,512,3))+np.array((40,42,48)); s=64
for i in range(8):
    for j in range(8):
        yy,xx=np.mgrid[0:s,0:s]/s; w=np.minimum(xx,1-xx) if (i+j)%2 else np.minimum(yy,1-yy); c[i*s:(i+1)*s,j*s:(j+1)*s]*=(.45+1.3*np.abs(((w*8)%1)-.5))[...,None]
save('foam',c)
def cine(im,d):
    im.paste((60,10,16),(0,0,*im.size)); d.rectangle((8,8,1015,119),outline=(255,206,96),width=5)
    for i in range(34): d.ellipse((14+i*30,3,24+i*30,13),fill=(255,236,170)); d.ellipse((14+i*30,114,24+i*30,124),fill=(255,236,170))
    d.text((512,66),'STARLIGHT CINEMA',font=ft(B,78),fill=(255,226,140),anchor='mm')
pic('cinesign',1024,128,cine)
def snack(im,d): im.paste((250,214,90),(0,0,*im.size)); d.text((512,64),'POPCORN    DRINKS    CANDY',font=ft(S,52),fill=(140,20,20),anchor='mm')
pic('snack',1024,128,snack)
def post(n,bg,fg,title,tag,draw):
    def f(im,d): 
        g=np.linspace(0,1,700)[:,None,None]; a=np.array(bg[0])*(1-g)+np.array(bg[1])*g; im.paste(Image.fromarray(np.broadcast_to(a,(700,480,3)).astype('uint8'))); draw(d); d.text((240,560),title,font=ft(B,50 if len(title)<13 else 42),fill=fg,anchor='mm'); d.text((240,626),tag,font=ft(S,21),fill=fg,anchor='mm')
    pic(n,480,700,f)
def moon(d): d.ellipse((90,80,390,380),fill=(216,214,204)); [d.ellipse((a,b,a+q,b+q),fill=(188,186,178)) for a,b,q in ((150,140,60),(260,220,80),(180,280,40),(300,130,34))]; d.polygon([(200,470),(280,470),(262,400),(240,340),(218,400)],fill=(30,34,48)); d.polygon([(0,470),(480,440),(480,520),(0,520)],fill=(40,44,58))
def train(d): d.polygon([(140,460),(340,460),(300,200),(180,200)],fill=(24,26,34)); d.ellipse((205,250,275,320),fill=(255,240,180)); [d.line((240-20*i,470+i*0,240-60*i,520),fill=(120,120,130),width=4) for i in (-3,3)]; d.polygon([(240,285),(-40,520),(520,520)],outline=(255,240,180))
def ship(d): [d.arc((-60+i*40,330+i*30,540-i*10,470+i*30),190,350,fill=(120,190,190),width=5) for i in range(4)]; d.polygon([(130,330),(350,330),(310,390),(170,390)],fill=(20,30,34)); d.line((240,330,240,130),fill=(20,30,34),width=8); d.polygon([(248,140),(330,310),(248,310)],fill=(160,210,200)); d.polygon([(232,170),(160,310),(232,310)],fill=(130,190,184))
post('film1',((8,12,40),(60,40,90)),(240,240,230),'MOONBASE NINE','Nobody up there is alone',moon); post('film2',((90,30,20),(20,10,14)),(255,214,150),'THE LAST TRAIN','Leaves at midnight',train); post('film3',((20,60,70),(6,18,24)),(210,250,240),'GHOST HARBOR','The tide brings them back',ship)
def tgt(im,d):
    im.paste((236,226,200),(0,0,*im.size)); d.polygon([(206,40),(306,40),(326,90),(318,150),(296,176),(400,220),(440,330),(440,620),(72,620),(72,330),(112,220),(216,176),(194,150),(186,90)],fill=(26,28,32))
    for i,q in enumerate((150,116,82,48,20)): d.ellipse((256-q,390-q,256+q,390+q),outline=(236,226,200),width=3); 
    for t,q in zip('678910' if 0 else ['6','7','8','9','X'],(133,99,65,34,0)): d.text((256,390-q),t,font=ft(S,22),fill=(236,226,200),anchor='mm')
    d.ellipse((222,70,290,138),outline=(236,226,200),width=3); d.text((256,104),'10',font=ft(S,22),fill=(236,226,200),anchor='mm')
pic('target',512,680,tgt)
def rsign(im,d): im.paste((24,26,30),(0,0,*im.size)); d.rectangle((8,8,1015,119),outline=(230,180,40),width=5); d.text((512,64),'INDOOR FIRING RANGE',font=ft(S,66),fill=(240,196,60),anchor='mm')
pic('rangesign',1024,128,rsign)
def lane(k):
    def f(im,d): im.paste((230,180,40),(0,0,128,128)); d.text((64,66),str(k),font=ft(S,96),fill=(20,20,22),anchor='mm')
    return f
for k in range(1,6): pic(f'lane{k}',128,128,lane(k))
# street: building fronts (one picture = 8 m wide, 9 m high), with dark or lit windows
def front(n,wall,name,sg,seed,lit):
    def f(im,d):
        r=np.random.default_rng(seed); W,H=im.size; a=np.zeros((H,W,3))+np.array(wall)
        for i in range(H//14): a[i*14:i*14+2]*=.72
        a+=(np.asarray(Image.fromarray((noise(512,20,5,.6,seed)*20+128).clip(0,255).astype('uint8')).resize((W,H)))[...,None]-128.)*.6; im.paste(Image.fromarray(a.clip(0,255).astype('uint8')))
        for j in range(2):
            for i in range(4):
                X=50+i*240; Y=70+j*270; on=r.random()<lit; d.rectangle((X-10,Y-10,X+150,Y+190),fill=tuple(int(v*.6) for v in wall)); d.rectangle((X,Y,X+140,Y+180),fill=(255,206,120) if on else (16,20,28)); d.line((X+70,Y,X+70,Y+180),fill=(40,38,36),width=6); d.line((X,Y+90,X+140,Y+90),fill=(40,38,36),width=6)
                if not on and r.random()<.35: [d.line((X+int(r.integers(0,140)),Y,X+int(r.integers(0,140)),Y+180),fill=(120,92,60),width=26) for _ in range(2)]
        d.rectangle((0,640,W,1152),fill=tuple(int(v*.45) for v in wall)); d.rectangle((20,650,W-20,740),fill=sg[0]); d.text((W//2,696),name,font=ft(S,58),fill=sg[1],anchor='mm')
        d.rectangle((50,770,560,1060),fill=(14,18,24)); d.rectangle((620,770,790,1140),fill=(30,24,20)); d.rectangle((636,790,774,960),fill=(16,20,26)); d.rectangle((840,770,980,1060),fill=(14,18,24)); [d.line((50+int(r.integers(0,510)),770,50+int(r.integers(0,510)),1060),fill=(60,70,80),width=2) for _ in range(9)]
    im=pic(n,1024,1152,f); a=np.asarray(im).astype(float); m=(a[...,0]>230)&(a[...,1]>180)&(a[...,2]>90)&(a[...,2]<150); return m
front('front1',(96,56,46),'CORNER PHARMACY',((20,70,50),(230,240,230)),1,.25); front('front2',(78,80,86),'HARDWARE',((120,30,20),(250,230,200)),2,.12); front('front3',(110,96,74),'DINER',((24,40,90),(255,220,120)),3,.3); front('front4',(66,58,60),'LAUNDRY',((40,90,120),(240,240,240)),4,.18)
c=np.asarray(Image.open(O+'asphalt.png').resize((1024,1024))).astype(float)*.8; c+=(noise(1024,60,5,.6,77)*5)[...,None]; crack=np.abs(noise(1024,50,6,.6,78))<.025; c[crack]*=.45; save('road',c)
def night(im,d):
    im.paste((8,11,20),(0,0,*im.size)); r=np.random.default_rng(12); x=0
    while x<2048: w=int(r.integers(90,220)); h=int(r.integers(120,420)); d.rectangle((x,512-h,x+w,512),fill=(4,5,9)); [d.rectangle((a,b,a+8,b+10),fill=(150,116,60)) for a in range(x+10,x+w-14,22) for b in range(512-h+14,500,26) if r.random()<.05]; x+=w
pic('night',2048,512,night)
# zombie skins from the people's own pictures: grey green, dark sockets, dirt and dried stains
import glob
for p in ['Male_Adult_03','Male_Adult_12','Female_Adult_03','Female_Adult_08','Male_Adult_20','Construction_Male_03']:
    for k in ('head','body'):
        f=f'../game/people/{p}/{k}_color.png'
        if not os.path.exists(f): continue
        a=np.asarray(Image.open(f).convert('RGB')).astype(float); n=a.shape[0]; g=a.mean(2,keepdims=True); hsv=np.asarray(Image.open(f).convert('HSV')).astype(int); skin=((hsv[...,0]<28)|(hsv[...,0]>245))&(hsv[...,1]>38)&(hsv[...,1]<190)&(hsv[...,2]>70); w=gaussian_filter(skin.astype(float),2)[...,None]*(1 if k=='head' else .9)
        z=g*np.array((.78,.88,.70))*.88+np.array((4,8,2)); a=a*(1-w)+z*w; q=noise(n,34,6,.62,len(p)*7+(k=='head')); dirt=np.clip(q*.8-.2,0,1)[...,None]; a*=1-.5*dirt; st=np.clip((noise(n,26,6,.6,len(p)*3+5)-1.15)*2.2,0,1)[...,None]; a=a*(1-.85*st)+np.array((46,10,8))*.85*st; a+=(noise(n,1,2,.6,3)*4)[...,None]
        Image.fromarray(a.clip(0,255).astype('uint8')).save(f'../game/people/{p}/z{k}_color.png')
