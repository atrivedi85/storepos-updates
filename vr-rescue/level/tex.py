# Makes every surface texture from scratch (numpy + PIL): no downloads, no other people's pictures.
import numpy as np, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.ndimage import gaussian_filter, map_coordinates
O='../game/tex/'; os.makedirs(O,exist_ok=True); rng=np.random.default_rng(5)
def noise(n,s,oct=5,p=.5,seed=0,ax=(1,1)):
    r=np.random.default_rng(seed); o=np.zeros((n,n)); a=1
    for i in range(oct):
        k=s/2**i
        if k<.6: break
        g=gaussian_filter(r.standard_normal((n,n)),(k*ax[0],k*ax[1]),mode='wrap'); o+=a*g/g.std(); a*=p
    return o/o.std()
def mix(a,b,t): t=np.clip(t,0,1)[...,None]; return np.array(a)*(1-t)+np.array(b)*t
def save(n,a,q=93): Image.fromarray(np.clip(a,0,255).astype('uint8')).save(O+n+'.png')
def marble(n,base,vein,seed,amt=1):
    w=noise(n,90,6,.55,seed); y,x=np.mgrid[0:n,0:n]/n
    v=np.abs(noise(n,70,6,.6,seed+1)*.5+w*.35); t=np.exp(-v*9)*.75+np.exp(-np.abs(noise(n,40,5,.6,seed+2))*16)*.35
    c=mix(base,np.array(base)*.9,noise(n,60,5,.5,seed+3)*.35+.4); return mix((0,0,0),(1,1,1),np.zeros((n,n)))+c*(1-np.clip(t*amt,0,1))[...,None]+np.array(vein)*np.clip(t*amt,0,1)[...,None]
def tiles(img,k,gap,col,seed=0,var=6):
    n=img.shape[0]; r=np.random.default_rng(seed); s=n//k
    for i in range(k):
        for j in range(k): img[i*s:(i+1)*s,j*s:(j+1)*s]+=r.uniform(-var,var)
    for i in range(k): img[i*s:i*s+gap]=col; img[:,i*s:i*s+gap]=col
    return img
f=marble(1024,(226,218,203),(150,138,122),1); f=tiles(f,2,3,(150,141,128),2,5)
dk=marble(1024,(62,48,42),(140,112,92),9,.8); s=512
yy,xx=np.mgrid[0:1024,0:1024]; X=np.minimum(xx%s,s-xx%s); Y=np.minimum(yy%s,s-yy%s); f=np.where(((X+Y)<74)[...,None],dk,f); save('floor',f)
save('wall',tiles(marble(1024,(214,200,176),(172,152,124),21,.7),2,3,(150,136,114),4,4))
save('dark',marble(512,(38,44,52),(120,126,132),31,.6))
def wood(n,a,b,seed,plank=0):
    g=noise(n,10,5,.6,seed,(14,1))*.5+noise(n,3,3,.6,seed+1,(40,.6))*.5; y,x=np.mgrid[0:n,0:n]/n; r=np.sin((x*9+noise(n,120,3,.5,seed+2,(3,1))*.35)*6.28)*.25
    c=mix(a,b,.5+g*.22+r*.5)
    if plank:
        k=n//plank; q=np.random.default_rng(seed)
        for i in range(plank): c[:,i*k:(i+1)*k]*=q.uniform(.86,1.1); c[:,i*k:i*k+3]*=.35
    return c
save('wood',wood(1024,(96,56,30),(142,90,52),41)); save('panel',wood(1024,(74,42,24),(112,66,38),51,4))
c=np.zeros((512,512,3))+np.array((44,58,88)); c+=(noise(512,1,2,.7,61)*7)[...,None]; u=noise(512,24,3,.5,62); c+=(u*3)[...,None]; save('carpet',c)
c=np.zeros((512,512,3))+np.array((226,222,212)); c+=(noise(512,2,3,.6,71)*1.7+noise(512,60,3,.5,72)*1.6)[...,None]; save('plaster',c)
c=np.zeros((512,512,3))+np.array((238,238,234)); c+=(noise(512,1,2,.7,73)*3)[...,None]; q=rng.integers(0,512,(900,2)); 
for a,b in q: c[a:a+2,b:b+2]-=34
c[:5]=c[:,:5]=(196,196,192); save('ceil',c)
c=np.zeros((512,512,3))+np.array((158,162,168)); c+=(noise(512,1,3,.6,81,(1,60))*9)[...,None]; save('steel',c)
c=np.zeros((512,512,3))+np.array((190,150,78)); c+=(noise(512,1,3,.6,83,(1,60))*9)[...,None]; save('brass',c)
c=np.zeros((512,512,3))+np.array((60,36,26)); u=noise(512,5,4,.6,91); c*=(1+.10*u-.35*(np.abs(noise(512,7,3,.6,92))<.06))[...,None]; save('leather',c)
c=np.zeros((512,512,3))+np.array((146,143,138)); c+=(noise(512,40,6,.6,101)*7+noise(512,1,2,.6,102)*5)[...,None]; save('concrete',c)
c=np.zeros((512,512,3))+np.array((96,88,80)); r_=np.random.default_rng(7)
for i in range(16):
    for j in range(-1,5):
        x=j*128+(i%2)*64; a,b=max(0,x+3),min(512,x+125)
        if b>a: c[i*32+3:i*32+29,a:b]=np.array((116,62,46))*r_.uniform(.78,1.18)
c+=(noise(512,2,4,.7,121)*6)[...,None]; save('brick',c)
c=np.zeros((512,512,3))+np.array((58,59,62)); c+=(noise(512,1,2,.6,103)*9+noise(512,30,5,.6,104)*4)[...,None]; save('asphalt',c)
c=np.zeros((512,512,3))+np.array((34,35,38)); c+=(noise(512,1,2,.6,105)*2)[...,None]; save('black',c)
c=np.zeros((512,512,3))+np.array((44,86,38)); c+=(noise(512,8,5,.7,111)*16)[...,None]*np.array((.7,1,.5)); save('leaf',c)
# deposit boxes: 4 x 8 small doors, each with a number plate and two locks
c=np.asarray(Image.open(O+'steel.png').resize((1024,1024))).astype(float)*.95; im=Image.fromarray(c.astype('uint8')); d=ImageDraw.Draw(im); F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',22)
for i in range(4):
    for j in range(8):
        x,y=i*256,j*128; d.rectangle((x+3,y+3,x+252,y+124),outline=(70,73,78),width=3); d.line((x+7,y+7,x+248,y+7),fill=(222,226,230),width=2); d.line((x+7,y+7,x+7,y+120),fill=(206,210,214),width=2)
        d.rectangle((x+98,y+20,x+158,y+48),fill=(196,158,84),outline=(110,84,40)); d.text((x+128,y+34),str(101+j*4+i),font=F,fill=(40,28,12),anchor='mm')
        for k in (104,152): d.ellipse((x+k-13,y+72,x+k+13,y+98),fill=(120,124,130),outline=(60,62,66)); d.rectangle((x+k-2,y+77,x+k+2,y+93),fill=(24,24,26))
im.save(O+'boxes.png')
# pictures that fill a face
B='/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'; S='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'; ft=lambda p,s:ImageFont.truetype(p,s)
def pic(n,w,h,fn): im=Image.new('RGB',(w,h)); fn(im,ImageDraw.Draw(im)); im.save(O+n+'.png')
def sign(im,d): im.paste((26,36,56),(0,0,*im.size)); d.rectangle((10,10,1013,117),outline=(205,165,88),width=4); d.text((512,66),'FIRST HARBOR BANK',font=ft(B,74),fill=(232,196,118),anchor='mm')
pic('sign',1024,128,sign)
def teller(im,d): im.paste((26,36,56),(0,0,*im.size)); d.text((128,34),'TELLER',font=ft(S,40),fill=(240,240,240),anchor='mm')
pic('teller',256,64,teller)
def scr(im,d):
    im.paste((14,40,82),(0,0,*im.size)); d.rectangle((0,0,512,40),fill=(24,66,130)); d.text((14,20),'First Harbor  |  Accounts',font=ft(S,20),fill='white',anchor='lm')
    for i in range(9): d.rectangle((18,60+i*28,494,82+i*28),fill=(24,58,108) if i%2 else (30,70,128)); d.rectangle((26,66+i*28,26+90+(i*37)%120,76+i*28),fill=(170,200,240)); d.rectangle((400,66+i*28,400+30+(i*23)%50,76+i*28),fill=(150,230,170))
pic('screen',512,320,scr)
def atm(im,d):
    im.paste((30,66,120),(0,0,*im.size)); d.rectangle((0,0,256,70),fill=(20,46,88)); d.text((128,36),'ATM',font=ft(S,46),fill='white',anchor='mm'); d.rectangle((36,96,220,220),fill=(150,205,250),outline=(12,18,30),width=6); d.text((128,158),'WELCOME',font=ft(S,28),fill=(12,40,80),anchor='mm')
    for i in range(4):
        for j in range(3): d.rectangle((74+j*38,246+i*30,104+j*38,268+i*30),fill=(200,204,210),outline=(50,54,60))
    d.rectangle((60,388,196,402),fill=(10,10,12)); d.rectangle((60,430,196,440),fill=(10,10,12))
pic('atm',256,512,atm)
def art(im,d):
    a=noise(512,60,5,.6,131)[:360]; y=np.arange(360)[:,None]/360; sea=np.concatenate([mix((236,188,130),(120,150,190),1-y[:200]*1.5+a[:200]*.12),mix((40,84,120),(16,40,70),(y[200:]-.55)*2+a[200:]*.2)]) ; im.paste(Image.fromarray(np.clip(sea,0,255).astype('uint8'))); d.polygon([(300,60),(300,205),(392,205)],fill=(244,238,226)); d.polygon([(292,86),(292,205),(236,205)],fill=(226,216,200)); d.polygon([(226,212),(404,212),(372,238),(256,238)],fill=(84,44,28))
pic('art',512,360,art)
def poster(im,d): im.paste((24,92,104),(0,0,*im.size)); d.ellipse((60,90,452,482),fill=(240,190,92)); d.text((256,250),'5%',font=ft(S,150),fill=(24,60,70),anchor='mm'); d.text((256,372),'SAVINGS',font=ft(S,52),fill=(24,60,70),anchor='mm'); d.text((256,600),'Grow with us',font=ft(B,58),fill='white',anchor='mm')
pic('poster',512,700,poster)
def money(im,d):
    im.paste((176,196,164),(0,0,*im.size))
    for i in range(0,256,8): d.line((0,i,256,i),fill=(140,164,130))
    d.rectangle((96,0,160,256),fill=(236,228,206))
pic('money',256,256,money)
def clock(im,d):
    im.paste((40,30,24),(0,0,*im.size)); d.ellipse((8,8,247,247),fill=(246,243,234),outline=(196,156,84),width=9)
    import math
    for i in range(12): a=i*math.pi/6; d.line((128+math.sin(a)*92,128-math.cos(a)*92,128+math.sin(a)*106,128-math.cos(a)*106),fill=(20,20,20),width=6)
    d.line((128,128,128-50,128-34),fill=(20,20,20),width=8); d.line((128,128,128+30,128-78),fill=(20,20,20),width=5)
pic('clock',256,256,clock)
def city(im,d):
    im.paste((186,204,222),(0,0,*im.size)); r=np.random.default_rng(8); x=0
    while x<2048:
        w=int(r.integers(110,240)); h=int(r.integers(200,470)); c=int(r.integers(90,170)); t=(c,int(c*.95),int(c*.88)); d.rectangle((x,512-h,x+w-4,512),fill=t); 
        for a in range(x+12,x+w-26,28):
            for b in range(512-h+16,480,34): d.rectangle((a,b,a+14,b+20),fill=(60,78,100) if r.random()<.8 else (230,214,160))
        d.rectangle((x,472,x+w-4,512),fill=(60,56,54)); d.rectangle((x+8,480,x+w-14,512),fill=(120,150,170)); x+=w
pic('city',2048,512,city)
