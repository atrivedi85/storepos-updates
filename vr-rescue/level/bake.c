// Light baker: path traces a scene of parallelograms/triangles into a lightmap, room reflection cubemaps and a grid of light for the people.
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#include <stdint.h>
#include <pthread.h>
typedef struct{float x,y,z;}V;
static inline V v(float x,float y,float z){V r={x,y,z};return r;}
static inline V add(V a,V b){return v(a.x+b.x,a.y+b.y,a.z+b.z);} static inline V sub(V a,V b){return v(a.x-b.x,a.y-b.y,a.z-b.z);}
static inline V mul(V a,float s){return v(a.x*s,a.y*s,a.z*s);} static inline V had(V a,V b){return v(a.x*b.x,a.y*b.y,a.z*b.z);}
static inline float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;} static inline V cross(V a,V b){return v(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);}
static inline V norm(V a){return mul(a,1/sqrtf(dot(a,a)+1e-20f));}
typedef struct{V o,a,b,n,alb,em;int tri,lx,ly,lw,lh,glass;float iaa,ibb,iab,idet,area;}Q;
Q*q;int nq;int*ix;typedef struct{float lo[3],hi[3];int l,r,s,n;}N;N*nd;int nn;
static void bb(int i,float*lo,float*hi){Q*k=q+i;V p[4]={k->o,add(k->o,k->a),add(k->o,k->b),k->tri?k->o:add(add(k->o,k->a),k->b)};for(int j=0;j<4;j++){float*f=(float*)(p+j);for(int d=0;d<3;d++){if(f[d]<lo[d])lo[d]=f[d];if(f[d]>hi[d])hi[d]=f[d];}}}
static int ax;static int cmp(const void*x,const void*y){Q*a=q+*(int*)x,*b=q+*(int*)y;V c=add(mul(a->o,2),add(a->a,a->b)),e=add(mul(b->o,2),add(b->a,b->b));float f=((float*)&c)[ax]-((float*)&e)[ax];return f<0?-1:f>0;}
static int build(int s,int n){int m=nn++;N*k=nd+m;for(int d=0;d<3;d++)k->lo[d]=1e9,k->hi[d]=-1e9;for(int i=0;i<n;i++)bb(ix[s+i],k->lo,k->hi);for(int d=0;d<3;d++)k->lo[d]-=1e-4,k->hi[d]+=1e-4;k->s=s;k->n=n;k->l=-1;
 if(n>4){ax=0;for(int d=1;d<3;d++)if(k->hi[d]-k->lo[d]>k->hi[ax]-k->lo[ax])ax=d;qsort(ix+s,n,4,cmp);int h=n/2,l=build(s,h),r=build(s+h,n-h);nd[m].l=l;nd[m].r=r;}return m;}
static int hit(V o,V d,float*tm,int any){int st[64],sp=0,best=-1;float inv[3]={1/d.x,1/d.y,1/d.z},*of=(float*)&o;st[sp++]=0;
 while(sp){N*k=nd+st[--sp];float t0=0,t1=*tm;for(int e=0;e<3;e++){float a=(k->lo[e]-of[e])*inv[e],b=(k->hi[e]-of[e])*inv[e];if(a>b){float t=a;a=b;b=t;}if(a>t0)t0=a;if(b<t1)t1=b;}if(!(t0<=t1))continue;
  if(k->l>=0){st[sp++]=k->l;st[sp++]=k->r;continue;}
  for(int i=0;i<k->n;i++){Q*g=q+ix[k->s+i];if(g->glass)continue;float dn=dot(d,g->n);if(fabsf(dn)<1e-7f)continue;float t=dot(sub(g->o,o),g->n)/dn;if(t<1e-4f||t>=*tm)continue;V p=sub(add(o,mul(d,t)),g->o);float pa=dot(p,g->a),pb=dot(p,g->b);
   float u=(pa*g->ibb-pb*g->iab)*g->idet,w=(pb*g->iaa-pa*g->iab)*g->idet;if(u<0||w<0||(g->tri?u+w>1:(u>1||w>1)))continue;*tm=t;best=ix[k->s+i];if(any)return best;}}
 return best;}
static inline float rnd(uint64_t*s){*s^=*s<<13;*s^=*s>>7;*s^=*s<<17;return (*s>>40)*(1.f/16777216.f);}
static V SUN={-.42f,.62f,.66f},SC={7.f,6.3f,5.1f};int*L;int nl;float*lc;
static V SA,SB,SG;static V sky(V d){float t=d.y<0?0:sqrtf(d.y);V a=SA,b=SB;if(d.y<0)return SG;return add(mul(a,1-t),mul(b,t));}
static V cosd(V n,uint64_t*s){float a=6.2831853f*rnd(s),r=rnd(s),c=sqrtf(1-r),e=sqrtf(r);V t=norm(cross(fabsf(n.y)<.9f?v(0,1,0):v(1,0,0),n)),b=cross(n,t);return add(add(mul(t,e*cosf(a)),mul(b,e*sinf(a))),mul(n,c));}
static V direct(V p,V n,uint64_t*s){V r=v(0,0,0);
 if(SC.x>0){V d=norm(add(SUN,mul(v(rnd(s)-.5f,rnd(s)-.5f,rnd(s)-.5f),.012f)));float c=dot(d,n);if(c>0){float t=1e6;if(hit(p,d,&t,1)<0)r=mul(SC,c/3.14159265f);}}
 if(nl){Q*bg=0;V bx=v(0,0,0);float bw=0,sw=0;for(int k=0;k<10;k++){float u=rnd(s)*lc[nl-1];int lo=0,hi=nl-1;while(lo<hi){int m=(lo+hi)/2;if(lc[m]<u)lo=m+1;else hi=m;}Q*g=q+L[lo];float pr=(lc[lo]-(lo?lc[lo-1]:0))/lc[nl-1]/g->area,a=rnd(s),b=rnd(s);if(g->tri&&a+b>1)a=1-a,b=1-b;V x=add(g->o,add(mul(g->a,a),mul(g->b,b))),d=sub(x,p);float D=dot(d,d),l=sqrtf(D),c=dot(d,n)/l,e=-dot(d,g->n)/l;if(c<=0||e<=0)continue;float ph=(g->em.x+g->em.y+g->em.z)*c*e/(D+.01f),w=ph/pr;sw+=w;if(rnd(s)*sw<w){bg=g;bx=x;bw=ph;}}
  if(bg){V d=sub(bx,p);float D=dot(d,d),l=sqrtf(D);d=mul(d,1/l);float c=dot(d,n),e=-dot(d,bg->n),t=l-2e-3f;if(hit(p,d,&t,1)<0)r=add(r,mul(bg->em,c*e/(D+.01f)/3.14159265f*(sw/10/bw)));}}
 return r;} // radiance factor: multiply by albedo
static V path(V o,V d,uint64_t*s,int see,int dep){V T=v(1,1,1),r=v(0,0,0);for(int b=0;b<dep;b++){float t=1e6;int i=hit(o,d,&t,0);if(i<0){r=add(r,had(T,sky(d)));break;}Q*g=q+i;V n=dot(g->n,d)<0?g->n:mul(g->n,-1);if(see&&dot(g->n,d)<0)r=add(r,had(T,g->em));see=0;V p=add(add(o,mul(d,t)),mul(n,1e-3f));T=had(T,g->alb);{V k=had(T,direct(p,n,s));float m=k.x+k.y+k.z;if(m>6)k=mul(k,6/m);r=add(r,k);}if(b>2){float k=fmaxf(T.x,fmaxf(T.y,T.z));if(k<.05f||rnd(s)>k)break;T=mul(T,1/k);}o=p;d=cosd(n,s);}
 return r;}
int W,H,SPP;float*im;static int cur;pthread_mutex_t mx=PTHREAD_MUTEX_INITIALIZER;
static void*job(void*a){for(;;){pthread_mutex_lock(&mx);int i=cur++;pthread_mutex_unlock(&mx);if(i>=nq)return 0;Q*g=q+i;if(g->glass||!g->lw)continue;uint64_t s=88172645463325252ull^((uint64_t)(i+1)*0x9E3779B97F4A7C15ull);
  for(int y=0;y<g->lh;y++)for(int x=0;x<g->lw;x++){V c=v(0,0,0);int k=0;for(int j=0;j<SPP;j++){float u=(x-.5f+(rnd(&s)))/(g->lw-1.f),w=(y-.5f+(rnd(&s)))/(g->lh-1.f);u=u<.002f?.002f:u>.998f?.998f:u;w=w<.002f?.002f:w>.998f?.998f:w;if(g->tri&&u+w>.998f){float e=(u+w-.996f)/2;u-=e;w-=e;if(u<0)u=.002f;if(w<0)w=.002f;}
    V p=add(add(g->o,add(mul(g->a,u),mul(g->b,w))),mul(g->n,2e-3f));
    // inside another solid? then this sample would be black: look for a back face straight ahead
    V d=cosd(g->n,&s);float t=1e6;int h=hit(p,d,&t,0);if(h>=0&&dot(q[h].n,d)>0&&t<.35f)continue;
    c=add(c,add(direct(p,g->n,&s),path(p,d,&s,0,5)));k++;}
   float*o=im+4*((size_t)(g->ly+y)*W+g->lx+x);if(k>SPP/8){c=mul(c,1.f/k);o[0]=c.x;o[1]=c.y;o[2]=c.z;o[3]=1;}else o[3]=.5f;}
  // fill hidden texels from neighbours, then a light blur of the noise
  for(int it=0;it<40;it++){int left=0;for(int y=0;y<g->lh;y++)for(int x=0;x<g->lw;x++){float*o=im+4*((size_t)(g->ly+y)*W+g->lx+x);if(o[3]!=.5f)continue;V c=v(0,0,0);int k=0;for(int Y=-1;Y<2;Y++)for(int X=-1;X<2;X++){int a=x+X,b=y+Y;if(a<0||b<0||a>=g->lw||b>=g->lh)continue;float*e=im+4*((size_t)(g->ly+b)*W+g->lx+a);if(e[3]==1){c=add(c,v(e[0],e[1],e[2]));k++;}}if(k){o[0]=c.x/k;o[1]=c.y/k;o[2]=c.z/k;o[3]=.75f;}else left=1;}
   for(int y=0;y<g->lh;y++)for(int x=0;x<g->lw;x++){float*o=im+4*((size_t)(g->ly+y)*W+g->lx+x);if(o[3]==.75f)o[3]=1;}if(!left)break;}
  float*tmp=malloc(sizeof(float)*3*g->lw*g->lh);for(int pass=0;pass<2;pass++){for(int y=0;y<g->lh;y++)for(int x=0;x<g->lw;x++){float*o=im+4*((size_t)(g->ly+y)*W+g->lx+x),lo=o[0]+o[1]+o[2];float c[3]={0,0,0},sw=0;for(int Y=-2;Y<3;Y++)for(int X=-2;X<3;X++){int A=x+X,B=y+Y;if(A<0||B<0||A>=g->lw||B>=g->lh)continue;float*e=im+4*((size_t)(g->ly+B)*W+g->lx+A),le=e[0]+e[1]+e[2],df=(le-lo)/(lo*.22f+.03f),w=expf(-(X*X+Y*Y)*.22f-df*df);for(int d=0;d<3;d++)c[d]+=e[d]*w;sw+=w;}for(int d=0;d<3;d++)tmp[3*(y*g->lw+x)+d]=c[d]/sw;}
   for(int y=0;y<g->lh;y++)for(int x=0;x<g->lw;x++)memcpy(im+4*((size_t)(g->ly+y)*W+g->lx+x),tmp+3*(y*g->lw+x),12);}free(tmp);}}
typedef struct{V p;float*o;int n;}CJ;static CJ cj[64];static int ncj,ccj;
static V fd(int f,float u,float w){switch(f){case 0:return v(1,-w,-u);case 1:return v(-1,-w,u);case 2:return v(u,1,w);case 3:return v(u,-1,-w);case 4:return v(u,-w,1);default:return v(-u,-w,-1);}}
static void*cube(void*a){for(;;){pthread_mutex_lock(&mx);int i=ccj++;pthread_mutex_unlock(&mx);if(i>=ncj*6)return 0;CJ*c=cj+i/6;int f=i%6,n=c->n;uint64_t s=1234567891ull*(i+7);for(int y=0;y<n;y++)for(int x=0;x<n;x++){V r=v(0,0,0);int S=96;for(int j=0;j<S;j++){V d=norm(fd(f,2*(x+rnd(&s))/n-1,2*(y+rnd(&s))/n-1));V k=path(c->p,d,&s,1,4);k.x=fminf(k.x,12);k.y=fminf(k.y,12);k.z=fminf(k.z,12);r=add(r,k);}float*o=c->o+3*((size_t)f*n*n+y*n+x);o[0]=r.x/S;o[1]=r.y/S;o[2]=r.z/S;}}}
static float*gr;static int gx,gy,gz,cg;static V go,gs;
static void*grid(void*a){for(;;){pthread_mutex_lock(&mx);int i=cg++;pthread_mutex_unlock(&mx);if(i>=gx*gy*gz)return 0;V p=v(go.x+gs.x*(i%gx),go.y+gs.y*(i/gx%gy),go.z+gs.z*(i/gx/gy));uint64_t s=777767777ull*(i+3);for(int f=0;f<6;f++){V n=fd(f,0,0),r=v(0,0,0);int S=160;for(int j=0;j<S;j++)r=add(r,add(direct(p,n,&s),path(p,cosd(n,&s),&s,0,4)));float*o=gr+(size_t)18*i+3*f;o[0]=r.x/S;o[1]=r.y/S;o[2]=r.z/S;}}}
static void run(void*(*f)(void*)){pthread_t t[2];for(int i=0;i<2;i++)pthread_create(t+i,0,f,0);for(int i=0;i<2;i++)pthread_join(t[i],0);}
int main(int c,char**a){float z[15];for(int i=0;i<15;i++)z[i]=atof(a[4+i]);SUN=v(z[0],z[1],z[2]);SC=v(z[3],z[4],z[5]);SA=v(z[6],z[7],z[8]);SB=v(z[9],z[10],z[11]);SG=v(z[12],z[13],z[14]);FILE*f=fopen(a[1],"r");SPP=atoi(a[2]);int np;if(fscanf(f,"%d %d %d %d",&W,&H,&nq,&np)!=4)return 1;q=calloc(nq,sizeof(Q));ix=malloc(4*nq);nd=malloc(sizeof(N)*2*nq);L=malloc(4*nq);lc=malloc(4*nq);
 for(int i=0;i<nq;i++){Q*g=q+i;float*F=(float*)g;for(int k=0;k<9;k++)if(!fscanf(f,"%f",F+k))return 1;float x[6];for(int k=0;k<6;k++)if(!fscanf(f,"%f",x+k))return 1;if(!fscanf(f,"%d %d %d %d %d %d",&g->tri,&g->glass,&g->lx,&g->ly,&g->lw,&g->lh))return 1;g->alb=v(x[0],x[1],x[2]);g->em=v(x[3],x[4],x[5]);V n=cross(g->a,g->b);g->area=sqrtf(dot(n,n))*(g->tri?.5f:1);g->n=norm(n);g->iaa=dot(g->a,g->a);g->ibb=dot(g->b,g->b);g->iab=dot(g->a,g->b);g->idet=1/(g->iaa*g->ibb-g->iab*g->iab);ix[i]=i;
  float e=x[3]+x[4]+x[5];if(e>0&&!g->glass){lc[nl]=(nl?lc[nl-1]:0)+e*g->area;L[nl++]=i;}}
 build(0,nq);SUN=norm(SUN);im=calloc((size_t)W*H*4,4);
 for(int i=0;i<np;i++){V p;int n;if(fscanf(f,"%f %f %f %d",&p.x,&p.y,&p.z,&n)!=4)return 1;cj[ncj].p=p;cj[ncj].n=n;cj[ncj++].o=malloc(sizeof(float)*18*n*n);}
 if(fscanf(f,"%d %d %d %f %f %f %f %f %f",&gx,&gy,&gz,&go.x,&go.y,&go.z,&gs.x,&gs.y,&gs.z)!=9)return 1;gr=malloc((size_t)gx*gy*gz*72);
 run(job);run(cube);run(grid);
 char nm[200];sprintf(nm,"light_%s.f32",a[3]);f=fopen(nm,"wb");fwrite(im,16,(size_t)W*H,f);fclose(f);sprintf(nm,"cube_%s.f32",a[3]);f=fopen(nm,"wb");for(int i=0;i<ncj;i++)fwrite(cj[i].o,12,(size_t)6*cj[i].n*cj[i].n,f);fclose(f);sprintf(nm,"grid_%s.f32",a[3]);f=fopen(nm,"wb");fwrite(gr,72,gx*gy*gz,f);fclose(f);return 0;}
