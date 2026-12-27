/* My House on the TV. Talks only to the owner's own Home Assistant (same address as this page). */
'use strict';
if(!Element.prototype.replaceChildren)Element.prototype.replaceChildren=function(...k){while(this.firstChild)this.removeChild(this.firstChild);this.append(...k)};
const $=q=>document.querySelector(q), Q=new URLSearchParams(location.search), MODE=Q.get('mode')||'app';
const store=window.Tv||{get:k=>localStorage['p_'+k]||'',set:(k,v)=>{v?localStorage['p_'+k]=v:delete localStorage['p_'+k]},find(){},useAddress(){},isSaver:()=>false,saver(){},again(){},isTv:()=>true};
const HERE=location.origin, CLIENT=HERE+'/', BACK=HERE+'/__house/index.html';
const KNOWN=location.hostname!=='house.invalid';
let C=null,S={},ws=null,wsId=1,token='',tokenEnd=0,lastMsg=0,dead=false;
const el=(t,c,h)=>{const e=document.createElement(t);if(c)e.className=c;if(h!=null)e.textContent=h;return e};
let scaleK=1;
const fit=()=>{const d=document.documentElement,w=d.clientWidth,h=innerHeight,up=h>w*.8,st=$('#stage');
  document.body.classList.toggle('port',up);d.classList.toggle('port',up);
  if(up){scaleK=w/1460;st.style.transform=`scale(${scaleK})`}
  else{scaleK=Math.min(w/1920,Math.max(h,w*.42)/1080);st.style.transform=`translate(${Math.max(0,(w-1920*scaleK)/2)}px,0) scale(${scaleK})`}
  tall()};
// upright, the page is longer than the screen and scrolls
const tall=()=>{const s=$('#side'),up=document.body.classList.contains('port');document.body.style.height=up?Math.ceil((s.offsetTop+s.offsetHeight+70)*scaleK)+'px':''};
addEventListener('resize',fit);fit();

/* ---------- picture ---------- */
const lay={},labs=[];
let floor='1',pinFloor=0,quietSince=0;
const FL=()=>C.floors||[{id:'1',name:'',picture:C.picture}];
/* ---------- the house as a real 3D model you can turn (only when the pack has model files) ---------- */
let d3=false,d3ok=false,d3busy=false;
function d3size(){if(!d3ok)return;const up=isPort(),w=up?1460:1920,h=1080,px=Math.min(scaleK*(window.devicePixelRatio||1),C.tv||store.isTv()?.67:2);const c=$('#gl');c.style.width=w+'px';c.style.height=h+'px';House3D.size(w,h,Math.max(.4,px),up?0:230)}
// 3D can be too much for a small device (a Fire TV stick): the page is then killed without a word. A mark is left while 3D starts or loads
// and taken away once it has run for a while; a mark still there at the next start means 3D killed the page, so it stays off on this device.
let d3gT=0;function d3guard(){store.set('d3try','1');clearTimeout(d3gT);d3gT=setTimeout(()=>store.set('d3try',''),25000)}
const d3bad=()=>!!store.get('d3bad');
addEventListener('visibilitychange',()=>{if(document.hidden&&store.get('d3try')){clearTimeout(d3gT);store.set('d3try','')}});   // left the app the normal way: not a crash
async function set3d(yes){if(!C.model||d3busy)return;if(yes)d3guard();
  if(yes&&!d3ok){d3busy=true;$('#b3d').textContent='3D …';try{await script('h3d.js');const tv=!!(C.tv||store.isTv());House3D.start($('#gl'),{tv,spin:tv||MODE==='saver',tags:$('#gltags'),onCam:camPop});d3ok=true}catch(e){console.log('3d: '+(e&&e.message||e));d3busy=false;$('#b3d').textContent='3D';note3d('This device cannot show the 3D view.');return}d3busy=false;$('#b3d').textContent='3D'}
  if(!yes&&(floor==='out'||siteOf(floor))){floor='1';$('#pic').src=FL().find(f=>f.id==='1').picture}
  d3=yes;store.set('d3',yes?'1':'');outBar();document.body.classList.toggle('d3',yes);$('#b3d').classList.toggle('on',yes);if(d3ok){House3D.run(yes);if(yes)d3size()}draw()}
let noteHold=0;function note3d(t){const n=$('#note');noteHold=Date.now()+6000;n.textContent=t;n.style.display='block';setTimeout(()=>{if(n.textContent===t)n.style.display=''},6000)}
// the whole property: bottom buttons (places, roofs, cameras)
let outRoof=false,outCams=true,outMade=false,popRun=0;
// a small window with the live picture of the camera that was tapped in the 3D view; tap the picture for the big view
function camPop(n,ent,say){const p=$('#campop'),run=++popRun;if(!n){p.style.display='none';return}
  const e=ent||camEnt(n),t=e&&tiles.find(t=>t.c.camera===e),im=p.querySelector('.im');p.querySelector('p').textContent=say||(t?t.c.name:n);im.replaceChildren();im.classList.toggle('none',!t);p.style.display='block';
  p.querySelector('.im').onclick=ev=>{ev.stopPropagation();if(t)openBig(t)};p.querySelector('b').onclick=ev=>{ev.stopPropagation();if(d3ok&&!ent)House3D.unpick();else camPop(null)};
  if(!t){im.textContent='No picture from this camera in the app';return}
  (async()=>{while(run===popRun&&!dead){const i=await snap(e,640,360).catch(()=>null);if(run!==popRun)return;if(i){i.alt='';im.replaceChildren(i)}else if(!im.firstChild)im.textContent='Waiting for the picture…';await sleep(far()?2500:1200)}})()}
// another place with its own 3D drawing (config: sites:[{id,name,src,cams:{name:camera}}])
const siteOf=id=>(C.sites||[]).find(s=>s.id===id),camEnt=n=>((siteOf(floor)||C.prop||{}).cams||{})[n];
function outBar(){const b=$('#outbar'),key=siteOf(floor)?floor:'out',on=d3&&(!!C.prop||!!siteOf(floor));b.style.display=on?'flex':'none';$('#gltags').style.display=on&&outCams?'block':'none';document.body.classList.toggle('isout',floor==='out'||!!siteOf(floor));
  if(on&&outMade!==key&&d3ok&&House3D.placeKey()===key&&House3D.places().length){outMade=key;b.replaceChildren();const mk=(t,f)=>{const d=el('div','',t);d.setAttribute('role','button');d.onclick=e=>{e.stopPropagation();f(d)};b.append(d);return d};
    mk('Cameras',d=>{outCams=!outCams;d.classList.toggle('on',outCams);House3D.cams(outCams);outBar()}).classList.toggle('on',outCams);mk('Roofs off',d=>{outRoof=!outRoof;d.classList.toggle('on',outRoof);House3D.roof(outRoof)}).classList.add('oo');House3D.places().forEach((n,i)=>{mk(n,()=>House3D.go(i)).classList.add('oo')});House3D.cams(outCams);$('#gltags').style.display=outCams?'block':'none'}
  if(!on)camPop(null);else if(outCams)shotLoop()}
// small live pictures next to the camera dots: one camera after another, only those the 3D view has room for
let shotAt=0,shotBusy=false;
async function shotLoop(){if(shotBusy)return;shotBusy=true;
  while(!dead&&d3&&outCams){const l=d3ok?House3D.shots():[];if(!l.length||$('#big').style.display==='block'){await sleep(700);continue}
    const [n,box]=l[shotAt++%l.length],e=camEnt(n);if(!e||!S[e]){if(!box.textContent&&!box.firstChild)box.textContent='no picture';await sleep(150);continue}
    const i=await snap(e,320,180).catch(()=>null);if(i){i.alt='';box.replaceChildren(i)}await sleep(Math.max(250,(far()?2600:1300)/l.length))}
  shotBusy=false}
// people the cameras outside report: drawn where that camera looks
function outPeople(){const P=window.HouseProp,o=[];if(!P||!C.prop)return o;const by={};for(const [n,e] of Object.entries(C.prop.cams))by[e]=n;
  const have=new Set();for(const l of Object.values(C.layers))[].concat(l.when||[]).forEach(i=>have.add(i));
  for(const w of C.watch){const c=P.CAMS.find(c=>c[0]===by[w.camera]);if(!c||c[3]||!w.when||[].concat(w.when).some(i=>have.has(i))||!seen(w.when,w.hold||20))continue;o.push({id:c[0],x:c[1][0]*.35+c[2][0]*.65,z:c[1][2]*.35+c[2][2]*.65})}
  return o}
function draw3d(){if(!d3||!d3ok)return;const st=siteOf(floor);
  if(st){House3D.show({floor,site:st.src,layers:{},at:[]}).then(()=>outBar()).catch(e=>{console.log('3d: '+(e&&e.message||e));setFloor('1');note3d('That place did not load.')});return}
  const out=floor==='out',fl=out?'1':floor,m=C.model[fl];if(!m)return;const L={};for(const [n,l] of Object.entries(C.layers))if((l.floor||'1')===fl)L[n]={v:l.v,dim:l.dim};
  const xc={};if(out)for(const s of C.spots||[])if(cars[s.id]&&cars[s.id].on)xc[s.id]=true;
  House3D.show({floor,src:m.src,info:m,layers:L,at:C.figure?at:[],prop:C.prop?C.prop.src:null,people:out?outPeople():[],cars:xc}).then(()=>{if(outMade!=='out')outBar()}).catch(e=>{console.log('3d: '+(e&&e.message||e));set3d(false);note3d('The 3D view did not load.')})}
function setFloor(id,pin){const f=FL().find(f=>f.id===id);if(!f)return;if(pin)pinFloor=Date.now()+120000;if(floor===id)return draw();floor=id;$('#pic').src=f.picture;outBar();if(d3)d3guard();if((id==='out'||siteOf(id))&&!d3)return set3d(true);draw()}
function build(){
  $('#pic').src=FL().find(f=>f.id===floor).picture;
  if(C.floors&&C.prop&&C.model&&!C.floors.some(f=>f.id==='out'))C.floors.push({id:'out',name:'Outside',picture:C.picture});
  if(C.floors&&C.model)for(const s of C.sites||[])if(!C.floors.some(f=>f.id===s.id))C.floors.push({id:s.id,name:s.name,picture:C.picture});
  if(C.floors)for(const f of C.floors){new Image().src=f.picture;const d=el('div','',f.name);d.onclick=e=>{e.stopPropagation();if(MODE==='app')setFloor(f.id,true)};$('#floors').append(d);f.el=d}
  if(C.model){const d=el('div','',  '3D');d.id='b3d';d.setAttribute('role','button');d.setAttribute('aria-label','Turn the house in 3D');d.onclick=e=>{e.stopPropagation();if(MODE==='app'){store.set('d3bad','');set3d(!d3)}};$('#floors').append(d);const c=$('#gl');for(const t of ['touchstart','touchmove','touchend'])c.addEventListener(t,e=>e.stopPropagation());addEventListener('resize',()=>setTimeout(d3size,50))}
  for(const [n,l] of Object.entries(C.layers)){const i=el('img','lay');i.src=l.src;i.style.cssText=`left:${l.x}px;top:${l.y}px;width:${l.w}px;height:${l.h}px`;$('#lays').append(i);lay[n]=i}
  for(const r of C.rooms){const d=el('div','lab'),b=el('b');d.append(r.name,b);d.style.left=r.x+'px';d.style.top=r.y+'px';$('#labs').append(d);labs.push([r,d,b])}
  for(const t of C.tags||[]){const d=el('div','lab tag',t.say);d.style.left=t.x+'px';d.style.top=t.y+'px';$('#labs').append(d);t.el=d}
}
const on=id=>S[id]&&S[id].s==='on';
const num=id=>{const v=parseFloat(S[id]&&S[id].s);return isFinite(v)?v:null};
const held={};
// a person or car stays on the picture a little after the camera stops seeing it
function seen(ids,hold){let yes=false;for(const id of [].concat(ids)){if(on(id))held[id]=Date.now();if(held[id]&&Date.now()-held[id]<hold*1000)yes=true}return yes}
let alert=null,alert2=null,popAl='';const began={};
function draw(){
  if(!C||!HAS)return;
  if(!helping()&&at.length)at=[];const free=new Set(C.figure?at.map(p=>p.k):[]);
  const act={},go={};   // act: anything moving on a floor (the dot); go: a person there (the view follows people, not every movement)
  for(const [n,l] of Object.entries(C.layers)){const f=l.floor||'1',who=!!(l.when&&seen(l.when,l.hold||15)||sawOwn(l.own)),mov=!l.spot&&!!(l.motion&&seen(l.motion,15)),v=!!(l.always||l.spot&&cars[l.spot]&&cars[l.spot].on||who||mov);l.v=v&&!(l.own&&free.has(l.own));l.dim=mov&&!who;if(!l.spot){if(who)act[f]=go[f]=true;else if(mov)act[f]=true}}
  if(C.floors){const now=Date.now();
    // with nobody choosing: go to the floor where someone is, and back to the 1st floor when it is quiet
    if(floor==='out'||siteOf(floor)){}else if(now>pinFloor){if(go[floor]||act[floor])quietSince=0;else{const o=C.floors.find(f=>go[f.id]);if(o){quietSince=0;floor=o.id;$('#pic').src=o.picture}else if(floor!=='1'){quietSince=quietSince||now;if(now-quietSince>20000){floor='1';$('#pic').src=FL().find(f=>f.id==='1').picture}}}}
    for(const f of C.floors){f.el.classList.toggle('on',f.id===floor);f.el.classList.toggle('who',!!act[f.id])}}
  for(const [n,l] of Object.entries(C.layers)){lay[n].classList.toggle('on',l.v&&(l.floor||'1')===floor);lay[n].classList.toggle('dim',!!l.dim)}
  for(const t of C.tags||[]){const who=!!(seen(t.when,t.hold||20)||sawOwn(t.own)),mov=!!(t.motion&&seen(t.motion,15)),x=who||!t.say2?t.say:t.say2;t.el.classList.toggle('on',t.not!==floor&&(who||mov));if(t.el.textContent!==x)t.el.textContent=x}
  figures();draw3d();carText();
  for(const t of tiles){const w=C.watch.find(w=>w.camera===t.c.camera&&seen(w.when,w.hold||20)),x=w?w.say:t.c.name+(t.d.classList.contains('none')?': no picture':'');t.d.classList.toggle('hot',!!w);if(t.p.textContent!==x)t.p.textContent=x}
  tall();
  for(const [r,d,b] of labs){d.classList.toggle('off',(r.floor||'1')!==floor);
    const e=r.climate&&S[r.climate],t=e&&e.a.current_temperature;
    b.textContent=t!=null?Math.round(t)+'°':'';b.style.display=t!=null?'':'none';d.classList.toggle('plain',t==null);
    const act=e&&e.a.hvac_action,set=e&&e.a.temperature;
    d.classList.toggle('heat',act==='heating');d.classList.toggle('cool',act==='cooling');
    d.classList.toggle('cold',t!=null&&act==='heating'&&set!=null&&set-t>=10);
  }
  // a camera that reports a person or a car comes up at once: the newest in the top picture, the one before it in the second
  const al=[];C.watch.forEach((w,k)=>{if(!seen(w.when,w.hold||20)){delete began[k];return}began[k]=began[k]||Date.now();al.push([began[k],w])});
  al.sort((a,b)=>b[0]-a[0]);const one=al.filter((a,i)=>al.findIndex(b=>b[1].camera===a[1].camera)===i);
  alert=one[0]?one[0][1]:null;alert2=one[1]?one[1][1]:null;const also=one.slice(2).map(a=>a[1].say);
  // a phone held upright has no camera column on screen: there the camera comes up in the small window
  if(MODE==='app'&&isPort()&&!big){const k=alert?alert.camera+one[0][0]:'';if(k&&k!==popAl&&alert.camera){popAl=k;camPop(alert.name,alert.camera,alert.say)}else if(!k&&popAl){popAl='';camPop(null)}}
  const a=$('#also'),k=also.slice(0,2).join('|');if(a.dataset.k!==k){a.dataset.k=k;a.replaceChildren(...also.slice(0,2).map(t=>el('div','',t)))}
  const w=S[C.weather];
  const now=new Date(),h=now.getHours();
  $('#clock').replaceChildren(`${h%12||12}:${String(now.getMinutes()).padStart(2,'0')}`,Object.assign(el('span','',h<12?'AM':'PM'),{id:'ap'}));
  const words={sunny:'sunny','clear-night':'clear',cloudy:'cloudy',partlycloudy:'partly cloudy',rainy:'rain',pouring:'heavy rain',snowy:'snow','snowy-rainy':'sleet',fog:'fog',windy:'windy','windy-variant':'windy',lightning:'storms','lightning-rainy':'storms',hail:'hail'};
  $('#date').replaceChildren(now.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'}),el('br'),w&&w.a.temperature!=null?`${Math.round(w.a.temperature)}° and ${words[w.s]||w.s}`:'');
  const P=C.power;
  if(P){const sum=l=>{const v=l.map(num).filter(x=>x!=null);return v.length?v.reduce((a,b)=>a+b,0):null},pv=sum(P.solar),use=sum(P.use),soc=P.battery.map(num).filter(x=>x!=null),kw=x=>(x/1000).toFixed(1)+' kW';
    const b=$('#power');b.replaceChildren();
    if(soc.length){const p=Math.round(soc.reduce((a,b)=>a+b,0)/soc.length),i=el('i');i.style.width=p+'%';const r=el('div');r.id='bar';r.append(i);b.append(`Battery ${p}%`,r)}
    if(pv!=null)b.append(el('span','',`Solar ${kw(pv)}${use!=null?`, house using ${kw(use)}`:''}`))}
  // move everything a few pixels now and then so an OLED screen does not wear in one spot
  const m=Math.floor(Date.now()/90000)%8,sh=[[0,0],[6,0],[6,5],[0,5],[-6,5],[-6,0],[-6,-5],[0,-5]][m];$('#shift').style.transform=`translate(${sh[0]}px,${sh[1]}px)`;
  const quiet=token&&Date.now()-lastMsg>60000;
  if(Date.now()>noteHold){$('#note').style.display=quiet?'block':'none';$('#note').textContent='No answer from Home Assistant. Trying again.'}
}

/* ---------- cameras: one picture after another, the next one only when the last has arrived ---------- */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function snap(cam,pw=640,ph=360){
  const e=S[cam];if(!e||!e.a.access_token||e.s==='unavailable')return Promise.resolve(null);
  return new Promise(ok=>{const i=new Image(),t=setTimeout(()=>{i.src='';ok(null)},12000);
    i.onload=()=>{clearTimeout(t);ok(i)};i.onerror=()=>{clearTimeout(t);ok(null)};
    i.src=`${HERE}/api/camera_proxy/${cam}?token=${encodeURIComponent(e.a.access_token)}&width=${pw}&height=${ph}&n=${Date.now()}`});
}
async function camLoop(box,pick){
  const im=box.querySelector('.im'),p=box.querySelector('p');let shown=null,miss=0;
  while(!dead){
    const w=pick();if(!w||isPort()){await sleep(1000);continue}
    const i=await snap(w.camera);
    if(pick()!==w)continue;   // changed while the picture was coming
    if(i){miss=0;im.replaceChildren(i);shown=w.camera}else{miss++;if(Object.keys(S).length&&miss>1)bad[w.camera]=Date.now()+600000;if(shown!==w.camera||miss>4)im.replaceChildren()}
    const hot=w===alert||w===alert2;box.classList.toggle('hot',hot);p.textContent=i||miss<=4&&shown===w.camera?(hot?w.say:w.name):w.name+(Object.keys(S).length?': no picture right now':'');
    await sleep(i?700:2500);
  }
}
// top camera: the one with something happening, else every camera in turn; tap it or press left/right for the next one
const bad={};let pin=-1,pinEnd=0,cur=0,curT=0;
function pickTop(){
  const l=C.rotate,now=Date.now();
  if(now<pinEnd)return l[pin];
  if(alert&&alert.camera)return alert;
  if(now-curT>12000||bad[l[cur].camera]>now){curT=now;for(let k=0;k<l.length;k++){cur=(cur+1)%l.length;if(!(bad[l[cur].camera]>now))break}}
  return l[cur]}
// second camera: stays on the one that was chosen (the app remembers it); starts on the one from the house's own setup
const l2=()=>[C.keep,...C.rotate.filter(r=>r.camera!==C.keep.camera)];
function pick2(){if(alert2&&alert2.camera)return alert2;const l=l2();return l.find(c=>c.camera===store.get('cam2'))||l[0]}
function step2(d){const l=l2(),w=l[(l.indexOf(pick2())+d+l.length)%l.length];store.set('cam2',w===l[0]?'':w.camera);$('#c2 p').textContent=w.name;$('#c2 .im').replaceChildren()}
function step(d){const l=C.rotate;pin=((Date.now()<pinEnd?pin:cur)+d+l.length)%l.length;cur=pin;curT=Date.now();pinEnd=Date.now()+60000;const p=$('#c1 p');p.textContent=l[pin].name;$('#c1 .im').replaceChildren()}

/* ---------- phone held upright: every camera in a grid; tap one to see it big ---------- */
const tiles=[];let big=null,bigUrl='';const isPort=()=>document.body.classList.contains('port'),far=()=>HERE.startsWith('https');
function grid(){
  for(const c of [C.keep,...C.rotate.filter(r=>r.camera!==C.keep.camera)]){const d=el('div','tile'),im=el('div','im'),p=el('p','',c.name),t={c,d,im,p,at:0,miss:0,bad:0};d.append(im,p);$('#grid').append(d);d.onclick=e=>{e.stopPropagation();openBig(t)};tiles.push(t)}
  gridLoop();if(!far())gridLoop();
  $('#big').onclick=e=>e.stopPropagation();$('#bX').onclick=closeBig;$('#bLive').onclick=()=>big&&openBig(big);$('#bRec').onclick=()=>big&&recordings(big,false)}
function closeBig(){big=null;bigMode='live';$('#big .im').replaceChildren();$('#recs').replaceChildren();$('#big').style.display='none'}
async function gridLoop(){
  while(!dead){
    if(!isPort()||big||!Object.keys(S).length){await sleep(700);continue}
    const H=innerHeight,now=Date.now();let best=null;
    for(const t of tiles){if(t.busy||t.bad>now)continue;const r=t.d.getBoundingClientRect();if(r.bottom<-40||r.top>H+40)continue;if(!best||t.at<best.at)best=t}
    if(!best||now-best.at<2500){await sleep(300);continue}
    best.busy=true;const i=await snap(best.c.camera,far()?320:480,far()?180:270);best.busy=false;best.at=Date.now();
    if(i){best.miss=0;best.im.replaceChildren(i);best.d.classList.remove('none')}
    else if(++best.miss>1){best.bad=Date.now()+600000;best.d.classList.add('none');best.im.replaceChildren();$('#grid').append(best.d)}   // no picture: to the end, try again in ten minutes
    await sleep(far()?400:120)}}
let bigMode='live',bigRun=0;
function openBig(t){big=t;bigMode='live';const b=$('#big'),run=++bigRun;b.querySelector('p').textContent=t.c.name;b.querySelector('.im').replaceChildren(...[...t.im.children].map(n=>n.cloneNode()));$('#recs').replaceChildren();$('#bLive').classList.add('on');$('#bRec').classList.remove('on');b.style.display='block';b.scrollTop=0;
  (async()=>{while(!dead&&big===t&&bigMode==='live'&&run===bigRun){const i=await snap(t.c.camera);if(big!==t||bigMode!=='live'||run!==bigRun)return;if(i)b.querySelector('.im').replaceChildren(i);await sleep(i?500:2000)}})()}

/* ---------- recordings: what UniFi Protect kept, asked for through Home Assistant ---------- */
const pend={};
const call=(type,more)=>new Promise((ok,no)=>{if(!ws||ws.readyState!==1)return no(Error('Home Assistant is not connected right now.'));const id=wsId++;pend[id]=[ok,no];ws.send(JSON.stringify(Object.assign({id,type},more)));setTimeout(()=>{if(pend[id]){delete pend[id];no(Error('Home Assistant did not answer.'))}},25000)});
const browse=id=>call('media_source/browse_media',{media_content_id:id});
const abs=u=>/^https?:/.test(u)?u:HERE+u;
// "12/25/26 17:38:13 18s Audio Detection - Speak" -> when, how long, what
function recTitle(s){const m=/^(\d+)\/(\d+)\/(\d+) (\d+):(\d+):(\d+) (.*?s) (.*)$/.exec(s);if(!m)return{when:null,line:s,what:''};
  const d=new Date(2000+ +m[3],m[1]-1,+m[2],+m[4],+m[5],+m[6]),k=m[8],what=/person/i.test(k)?'Person':/vehicle|licen/i.test(k)?'Car':/animal/i.test(k)?'Animal':/package/i.test(k)?'Package':/ring/i.test(k)?'Doorbell':/audio/i.test(k)?'Sound':/motion/i.test(k)?'Movement':k;
  const day=new Date().toDateString()===d.toDateString()?'Today':new Date(Date.now()-864e5).toDateString()===d.toDateString()?'Yesterday':d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
  return{when:d,line:day+' '+d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}),what:what+', '+m[7]}}
async function recordings(t,everything){
  bigMode='rec';const run=++bigRun,box=$('#recs'),im=$('#big .im');$('#bRec').classList.add('on');$('#bLive').classList.remove('on');
  const pick=el('div','pick'),b1=btn('People and cars',()=>recordings(t,false)),b2=btn('Everything',()=>recordings(t,true));(everything?b2:b1).classList.add('on');pick.append(b1,b2);
  box.replaceChildren(pick,el('p','','Getting the last 24 hours'));
  try{
    let n=await browse('media-source://unifiprotect');const want=(t.c.nvr||t.c.name).trim().toLowerCase(),find=n=>(n.children||[]).find(c=>c.title.trim().toLowerCase()===want);
    let cam=find(n);if(!cam&&n.children&&n.children.length===1){n=await browse(n.children[0].media_content_id);cam=find(n)}   // one more step when there is more than one recorder
    if(!cam)throw Error('No recordings were found for this camera.');
    n=await browse(cam.media_content_id);const kind=(n.children||[]).find(c=>(everything?/all/i:/object|smart/i).test(c.title))||(n.children||[])[0];
    n=await browse(kind.media_content_id);const day=(n.children||[]).find(c=>/24/.test(c.title))||(n.children||[])[0];
    n=await browse(day.media_content_id);if(run!==bigRun)return;
    const ev=(n.children||[]).filter(c=>c.can_play).map(c=>Object.assign(recTitle(c.title),{c})).sort((a,b)=>(b.when||0)-(a.when||0)).slice(0,80);
    box.replaceChildren(pick);if(!ev.length)return box.append(el('p','',everything?'Nothing was recorded in the last 24 hours.':'No people or cars in the last 24 hours. Try Everything.'));
    const rows=ev.map(e=>{const r=el('div','rec'),i=el('i'),d=el('div');d.append(el('b','',e.line),el('span','',e.what));r.append(i,d);box.append(r);
      r.onclick=async()=>{for(const x of box.querySelectorAll('.rec.now'))x.classList.remove('now');r.classList.add('now');
        try{const m=await call('media_source/resolve_media',{media_content_id:e.c.media_content_id});if(run!==bigRun)return;
          // The whole clip is fetched first and played from the device: Home Assistant hands a recording over in one piece, and a player that asks for it bit by bit just keeps spinning.
          const msg=t=>{if(run===bigRun)im.replaceChildren(Object.assign(el('p','',t),{style:'padding:6vw;font-size:4.4vw;position:absolute'}))};msg('Getting the recording…');$('#big').scrollTop=0;
          const ac=new AbortController();let got=0,last=Date.now();const slow=setInterval(()=>{if(run!==bigRun||Date.now()-last>45000)ac.abort()},2000);
          let blob;try{const r=await fetch(abs(m.url),{signal:ac.signal});if(!r.ok)throw Error('Home Assistant answered '+r.status);const rd=r.body.getReader(),parts=[];
            for(;;){const x=await rd.read();if(x.done)break;parts.push(x.value);got+=x.value.length;last=Date.now();if(got>400e6)throw Error('too big');msg('Getting the recording… '+(got/1048576).toFixed(1)+' MB')}
            blob=new Blob(parts,{type:'video/mp4'})}catch(e2){clearInterval(slow);if(run===bigRun)msg(e2.name==='AbortError'?'Home Assistant did not send the recording. Try again, or try a shorter one.':'The recording could not be fetched ('+e2.message+').');return}
          clearInterval(slow);if(run!==bigRun)return;if(bigUrl)URL.revokeObjectURL(bigUrl);bigUrl=URL.createObjectURL(blob);
          const v=el('video');v.controls=true;v.autoplay=true;v.playsInline=true;v.setAttribute('playsinline','');
          v.onerror=()=>msg('This device could not play that recording ('+(got/1048576).toFixed(1)+' MB arrived). The camera records in a format this device does not show.');v.src=bigUrl;im.replaceChildren(v);v.play().catch(()=>{})}
        catch(err){d.querySelector('span').textContent=err.message}};
      return[e,i]});
    for(const [e,i] of rows.slice(0,40)){if(run!==bigRun)return;if(!e.c.thumbnail)continue;   // the small pictures, one at a time
      try{const r=await fetch(abs(e.c.thumbnail),{headers:{Authorization:'Bearer '+await fresh()}});if(r.ok)i.style.backgroundImage=`url(${URL.createObjectURL(await r.blob())})`}catch(err){}}
  }catch(e){if(run===bigRun)box.replaceChildren(pick,el('p','',e.message))}
}

/* ---------- cars: the app looks at the camera pictures itself and draws a car only where it sees one ---------- */
const cars={};let det=null,detMain=null,detN=1,carsOff=false,carsSeen=false;const waiting={};
const BASE=new URL('.',location.href).href;
const script=u=>new Promise((ok,no)=>{const s=el('script');s.src=u;s.onload=ok;s.onerror=()=>no(Error('could not load '+u));document.head.append(s)});
async function carsIn(px,fw,fh){
  if(!det&&!detMain){try{det=new Worker('detect.js');det.onmessage=e=>{const f=waiting[e.data.id];delete waiting[e.data.id];f&&f(e.data)};det.onerror=()=>{for(const k in waiting){waiting[k]({err:'worker'});delete waiting[k]}}}catch(e){det=null}}
  if(det){const r=await new Promise(ok=>{const id=detN++;waiting[id]=ok;det.postMessage({id,base:BASE,rgba:px.buffer,fw,fh},[px.buffer])});
    if(!r.err)return r.boxes;
    console.log('cars: worker did not work ('+r.err+'), using the page');det.terminate();det=null;detMain=true;return null}
  if(detMain===true){await script('ort.wasm.min.js');await script('detect.js');detMain=findCars}
  return detMain(BASE,px,fw,fh)}
async function look(cam){
  const i=await snap(cam);if(!i)return null;
  const cv=look.cv||(look.cv=Object.assign(el('canvas'),{width:416,height:416})),g=cv.getContext('2d'),r=Math.min(416/i.naturalWidth,416/i.naturalHeight),fw=Math.round(i.naturalWidth*r),fh=Math.round(i.naturalHeight*r);
  g.fillStyle='rgb(114,114,114)';g.fillRect(0,0,416,416);g.drawImage(i,0,0,fw,fh);
  const px=g.getImageData(0,0,416,416).data;let sum=0,n=0;for(let y=4;y<fh;y+=8)for(let x=4;x<fw;x+=8){const p=(y*416+x)*4;sum+=px[p]+px[p+1]+px[p+2];n+=3}
  if(sum/n<16)return null;                       // too dark to tell: keep what was last seen
  const floor={};for(const s of C.spots)if(s.camera===cam&&s.floor)floor[s.id]=bare(px,fw,fh,s.floor,s.ref);
  const boxes=await carsIn(px,fw,fh);return boxes&&{boxes,floor}}
// A parking spot: how much of its floor looks like the bare floor next to it (0 to 1). A parked car hides the floor.
function bare(px,fw,fh,fl,rf){
  const each=(z,f)=>{for(let y=Math.floor(z[1]*fh);y<z[3]*fh;y++)for(let x=Math.floor(z[0]*fw);x<z[2]*fw;x++){const p=(y*416+x)*4,s=px[p]+px[p+1]+px[p+2]+1;f(s/3,px[p]/s*255,px[p+1]/s*255)}};
  let n=0;const m=[0,0,0],q=[0,0,0];each(rf,(a,b,c)=>{n++;m[0]+=a;m[1]+=b;m[2]+=c;q[0]+=a*a;q[1]+=b*b;q[2]+=c*c});if(!n)return 1;
  const lim=[10,3,3].map((lo,i)=>{m[i]/=n;return 3*Math.max(lo,Math.sqrt(Math.max(0,q[i]/n-m[i]*m[i])))});
  let t=0,ok=0;each(fl,(a,b,c)=>{t++;if(Math.abs(a-m[0])<lim[0]&&Math.abs(b-m[1])<lim[1]&&Math.abs(c-m[2])<lim[2])ok++});return t?ok/t:1}
/* ---------- the helper on the Mac: it looks at the cameras for every screen, and this app only shows what it saw ---------- */
const VIEW='sensor.my_house_view',SETUP='sensor.my_house_setup',ASK='sensor.my_house_ask',PACKS='sensor.my_house_pack';
let viewAt=0,asked='',at=[],firstEv=false;const helping=()=>Date.now()-viewAt<60000,figs={};
async function setState(id,s,a){const r=await fetch(HERE+'/api/states/'+id,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await fresh()},body:JSON.stringify({state:s,attributes:a})});if(!r.ok)throw Error('state '+r.status)}
// tell the helper which cameras and parking spots to watch (only when the list changed)
function tellHelper(){if(!(C.spots||C.people))return;const wk=new Set();for(const l of Object.values(C.layers))[].concat(l.when||[]).forEach(i=>wk.add(i));for(const w of C.watch||[])[].concat(w.when||[]).forEach(i=>wk.add(i));for(const t of C.tags||[])[].concat(t.when||[]).forEach(i=>wk.add(i));
  const a={spots:C.spots||[],people:C.people||[],wake:[...wk]},t=JSON.stringify(a);let h=5381;for(let i=0;i<t.length;i++)h=(h*33^t.charCodeAt(i))>>>0;
  a.hash='v1-'+h.toString(16);if(!S[SETUP]||S[SETUP].s!==a.hash)setState(SETUP,a.hash,a).catch(e=>console.log('helper: '+e.message))}
function fromHelper(){const v=S[VIEW];if(!v||!helping())return;const a=v.a||{};
  for(const s of C.spots||[])if(a.cars&&s.id in a.cars)cars[s.id]={on:!!a.cars[s.id],n:0};
  for(const k in own)delete own[k];Object.assign(own,a.own||{});at=a.at||[];carsSeen=true;
  if(asked&&a.asked===asked){asked='';rush=0;$('#redo').classList.remove('busy')}}
// a person the helper found, drawn where they stand
function figures(){const F=C.figure,use={},n={};if(F)for(const p of at){if((p.f||'1')!==floor)continue;const id=p.k+'#'+(n[p.k]=(n[p.k]||0)+1);use[id]=1;
    let i=figs[id];if(!i){i=figs[id]=el('img','lay fig');i.src=F.src;i.style.width=F.w+'px';i.style.height=F.h+'px';$('#lays').append(i);i.style.left=p.x-F.fx*F.w+'px';i.style.top=p.y-F.fy*F.h+'px';i.offsetWidth}
    i.style.left=p.x-F.fx*F.w+'px';i.style.top=p.y-F.fy*F.h+'px';i.classList.add('on')}
  for(const id in figs)if(!use[id]){const i=figs[id];delete figs[id];i.classList.remove('on');setTimeout(()=>i.remove(),800)}}
// what the app itself saw: a person on a camera (own[camera][key]) besides what Home Assistant reports
const own={};const sawOwn=k=>[].concat(k||[]).some(x=>Object.values(own).some(o=>o[x]));
let rush=0,wake=null;const nap=ms=>new Promise(r=>{const t=setTimeout(r,ms);wake=()=>{clearTimeout(t);r()}});
const sure=new Set();
// the round arrow: look at every camera right now and take what it shows at once
function refresh(){if(!(C.spots||C.people))return;
  if(helping()){const mine=asked=String(Date.now());rush=1;$('#redo').classList.add('busy');carText();setState(ASK,mine,{}).catch(e=>console.log('helper: '+e.message));
    setTimeout(()=>{if(asked===mine){asked='';rush=0;$('#redo').classList.remove('busy');draw()}},25000);return}
  if(carsOff)return;sure.clear();rush=-1;$('#redo').classList.add('busy');carText();wake&&wake()}
async function carLoop(){
  const spots=C.spots||[],people=C.people||[];if(!spots.length&&!people.length)return;
  const cams=[...new Set([...spots,...people].map(s=>s.camera))];let k=0,fail=0;
  try{Object.assign(cars,JSON.parse(store.get('cars')||'{}'))}catch(e){}
  while(!dead){
    if(!Object.keys(S).length){await sleep(1000);continue}
    if(helping()){if(rush&&!asked){rush=0;$('#redo').classList.remove('busy')}await sleep(3000);continue}   // the Mac helper is watching: nothing to do here
    if(rush<0)rush=cams.length;
    const cam=cams[k++%cams.length];let got=null;
    try{got=await look(cam);fail=0}catch(e){console.log('cars: '+(e&&e.message||e));if(++fail>=4){carsOff=true;rush=0;$('#redo').classList.remove('busy');for(const s of spots)delete cars[s.id];draw();return}}
    if(got){carsSeen=true;const boxes=got.boxes,log=[],mid=b=>[(b[1]+b[3])/2,(b[2]+b[4])/2],inz=(b,z)=>{const m=mid(b);return m[0]>=z[0]&&m[0]<=z[2]&&m[1]>=z[1]&&m[1]<=z[3]};
      for(const s of spots)if(s.camera===cam){const c=cars[s.id]||(cars[s.id]={on:false,n:0}),f=got.floor[s.id];
        // a spot with no floor check needs a sure, good-sized car
        let hit=boxes.some(b=>!b[5]&&inz(b,s.zone)&&(f!=null||b[0]>=.5&&(b[3]-b[1])*(b[4]-b[2])>=.008));
        if(f!=null){if(f<.35)hit=true;else if(f>.6)hit=false;else if(!hit)hit=c.on}   // the floor decides; in between, the car finder, else no change
        log.push(s.id+(hit?'=car':'=empty')+(f!=null?'('+f.toFixed(2)+')':''));
        if(!sure.has(s.id)){sure.add(s.id);c.on=hit;c.n=0}else if(hit===c.on)c.n=0;else if(++c.n>=(hit?2:3)){c.on=hit;c.n=0}}   // two looks to add a car, three to take one away
      const o=own[cam]={};for(const p of people)if(p.camera===cam){const hit=boxes.some(b=>b[5]&&b[0]>=.45&&b[4]-b[2]>=(p.min||.12)&&(!p.zone||inz(b,p.zone)));o[p.key]=o[p.key]||hit;if(hit)log.push(p.key+'=person')}
      store.set('cars',JSON.stringify(cars));console.log('cars: '+log.join(' ')+' found '+boxes.length);draw()}
    if(rush>0&&--rush===0){$('#redo').classList.remove('busy');draw()}
    if(rush<=0)await nap(k<=cams.length?600:far()?20000:C.tv||store.isTv()?15000:8000)}
}
function carText(){
  const spots=C.spots||[],b=$('#cars');if(!spots.length)return;
  let t;if(rush)t='Checking every camera now';else if(helping()&&!carsSeen)t='Cars: checking the cameras';else if(carsOff&&!helping())t='Cars: this device cannot check the cameras';else if(!carsSeen&&!Object.keys(cars).length)t='Cars: checking the cameras';
  else{const n={};for(const s of spots)if(cars[s.id]&&cars[s.id].on)n[s.where]=(n[s.where]||0)+1;const l=Object.entries(n).map(([w,c])=>c+' '+w);t=l.length?'Cars: '+l.join(', '):'Cars: none seen'}
  if(b.textContent!==t)b.textContent=t}

/* ---------- Home Assistant ---------- */
const post=(u,b,form)=>fetch(HERE+u,{method:'POST',headers:form?{}:{'Content-Type':'application/json'},body:form?new URLSearchParams(b):JSON.stringify(b)});
async function fresh(){
  if(token&&Date.now()<tokenEnd-60000)return token;
  const r=await post('/auth/token',{grant_type:'refresh_token',refresh_token:store.get('refresh'),client_id:store.get('client')||CLIENT},true);
  if(r.status===400||r.status===403){store.set('refresh','');token='';throw Error('signin')}
  if(!r.ok)throw Error('net');
  const j=await r.json();token=j.access_token;tokenEnd=Date.now()+j.expires_in*1000;return token;
}
function wanted(){const s=new Set([C.weather]);const add=x=>[].concat(x||[]).forEach(i=>s.add(i));
  Object.values(C.layers).forEach(l=>add(l.when));C.rooms.forEach(r=>add(r.climate));C.watch.forEach(w=>{add(w.when);add(w.camera)});C.rotate.forEach(w=>add(w.camera));add(C.keep.camera);(C.tags||[]).forEach(t=>{add(t.when);add(t.motion)});Object.values(C.layers).forEach(l=>add(l.motion));(C.spots||[]).forEach(t=>add(t.camera));(C.people||[]).forEach(t=>add(t.camera));if(C.spots||C.people)add([VIEW,SETUP,ASK]);add(PACKS);
  if(C.power)['solar','use','battery'].forEach(k=>add(C.power[k]));s.delete(undefined);return [...s]}
let retry=1000;
async function connect(){
  try{await fresh()}catch(e){if(e.message==='signin'){if(HAS&&store.packClear){store.packClear();store.reload();return}   /* the login was switched off or taken away: the house leaves this device too */
    MODE==='saver'?say('Open the My House app and sign in again.'):signIn('Please sign in again.')}else{if(retry>=4000)store.again();setTimeout(connect,retry=Math.min(retry*2,30000))}draw();return}
  ws=new WebSocket(HERE.replace(/^http/,'ws')+'/api/websocket');const me=ws;
  ws.onmessage=ev=>{lastMsg=Date.now();for(const m of [].concat(JSON.parse(ev.data)))handle(m)};
  ws.onclose=()=>{if(me===ws&&!dead){ws=null;if(retry>=4000)store.again();setTimeout(connect,retry=Math.min(retry*2,30000))}};
}
function handle(m){
  if(m.type==='result'&&pend[m.id]){const p=pend[m.id];delete pend[m.id];m.success?p[0](m.result):p[1](Error(m.error&&m.error.message||'failed'));return}
  if(m.type==='auth_required')ws.send(JSON.stringify({type:'auth',access_token:token}));
  else if(m.type==='auth_ok'){retry=1000;firstEv=true;if(!HAS){packGet();return}ws.send(JSON.stringify({id:wsId++,type:'subscribe_entities',entity_ids:wanted()}))}
  else if(m.type==='auth_invalid'){token='';ws.close()}
  else if(m.type==='event'&&m.event){const e=m.event;
    for(const [i,v] of Object.entries(e.a||{}))S[i]={s:v.s,a:v.a||{}};
    for(const [i,v] of Object.entries(e.c||{})){const o=S[i]||(S[i]={s:'',a:{}}),p=v['+']||{};if(p.s!=null)o.s=p.s;Object.assign(o.a,p.a||{});for(const k of (v['-']&&v['-'].a)||[])delete o.a[k]}
    for(const i of e.r||[])delete S[i];
    if((e.a&&e.a[VIEW])||(e.c&&e.c[VIEW])){viewAt=firstEv?Date.parse(S[VIEW].s)||0:Date.now();fromHelper()}
    if(HAS&&S[PACKS]&&S[PACKS].s&&S[PACKS].s!==store.get('pack')&&store.pack)packGet(true);   // the house was redrawn: fetch the new one
    if(firstEv){firstEv=false;tellHelper()}draw()}
}
setInterval(()=>{if(ws&&ws.readyState===1){if(Date.now()-lastMsg>75000)ws.close();else ws.send(JSON.stringify({id:wsId++,type:'ping'}))}},25000);
setInterval(draw,1000);

/* ---------- the house itself: not in the app. It comes from Home Assistant after sign-in and is wiped on sign-out ---------- */
let HAS=false,packBusy=false,packTry=0;
async function packGet(quiet){
  if(packBusy||!store.pack)return;packBusy=true;
  try{
    const r=await fetch(HERE+'/api/states/'+PACKS,{headers:{Authorization:'Bearer '+await fresh()}});
    if(r.status===404){packBusy=false;if(!quiet)waitPack('Signed in. Your house is not in Home Assistant yet. It comes from the helper on the Mac; this page tries again by itself.');packTry=setTimeout(()=>packGet(quiet),10000);return}
    if(!r.ok)throw Error('Home Assistant answered '+r.status);
    const a=(await r.json()).attributes||{},paths=[];if(!a.ver||!a.sha256||!Array.isArray(a.parts)||!a.parts.length)throw Error('the house is not ready');
    if(!quiet)waitPack('Getting your house from Home Assistant…');
    for(const n of a.parts){if(!/^[\w.-]+$/.test(n))throw Error('name');paths.push((await call('auth/sign_path',{path:'/media/local/'+n,expires:600})).path)}
    packQuiet=!!quiet;store.pack(a.ver,a.sha256,JSON.stringify(paths));
  }catch(e){packBusy=false;console.log('house: '+(e&&e.message||e));if(!quiet)waitPack('The house could not be fetched ('+(e&&e.message||e)+').',true)}
}
let packQuiet=false;
function waitPack(t,again){closable=false;show('My House',t,[...(again?[btn('Try again',()=>packGet())]:[]),btn('Sign out',signOut)])}
window.onPack=r=>{packBusy=false;if(r==='ok'){if(!packQuiet)store.set('greet','1');store.reload();return}console.log('house: '+r);if(!packQuiet)waitPack('The house could not be fetched ('+r.replace(/^fail:/,'')+').',true)};
function signOut(){clearTimeout(packTry);const t=store.get('refresh');store.set('refresh','');post('/auth/revoke',{token:t},true).catch(()=>{});token='';ws&&(ws.onclose=null,ws.close());
  if(store.packClear){store.packClear();store.reload()}else signIn()}
/* ---------- the app updates itself ---------- */
let upReady='';
let upAsk=false;
window.onUpdate=r=>{if(r.startsWith('ready:')){upReady=r.slice(6);$('#gear').classList.add('up');if(upAsk){upAsk=false;menu()}else if(MODE==='app'&&HAS)note3d('An update is ready. Open the menu to install it.')}
  else if(r==='none'){if(upAsk){upAsk=false;say2('You have the newest version'+(store.version?' ('+store.version()+')':'')+'.')}}else if(r==='getting'){if(upAsk)say2('Downloading the update. This box changes when it is ready.')}
  else if(r==='nonet'){if(upAsk){upAsk=false;say2('Could not reach trivedipos.com to look for an update. Try again in a moment.')}}else if(r==='allow')say2('Allow "My House" to install its own updates on the screen that just opened, then come back and press the update button again.');else if(r.startsWith('fail:'))say2('The update did not install ('+r.slice(5)+').')};
function say2(t){closable=true;show('My House',t,[btn('Close',hide)])}
if(store.update){setTimeout(()=>store.update(),15000);setInterval(()=>store.update(),6*3600*1000)}

/* ---------- boxes: find, sign in, menu ---------- */
const box=$('#box'),inner=$('#box>div');let closable=false;
function show(title,text,kids,err){inner.replaceChildren(el('h1','',title));if(text)inner.append(el('p','',text));if(err)inner.append(el('p','err',err));inner.append(...kids);box.style.display='flex';if(isPort())scrollTo(0,0);const f=inner.querySelector('input,button');f&&f.focus()}
const hide=()=>{box.style.display='none';closable=false};
const say=t=>{closable=false;show(t,'',[])};
const btn=(t,f)=>{const b=el('button','',t);b.onclick=f;return b};
const field=(l,type,id,v)=>{const a=el('label','',l),i=el('input');i.type=type;i.id=id;i.value=v||'';i.autocapitalize='off';i.autocomplete='off';i.spellcheck=false;return[a,i]};
// Back goes one step back inside the app: the menu, the big camera view, the small camera window, then the 1st floor.
// Only a second Back on the 1st floor, right after the first, leaves the app.
let backAt=0;
window.onBack=()=>{
  const open=box.style.display==='flex';if(open&&closable){hide();return true}
  if(!open){                                                                          // a box that must be answered (sign-in) stays; Back twice still leaves
    if($('#big').style.display==='block'){closeBig();return true}
    if($('#campop').style.display==='block'){if(d3ok)House3D.unpick();else camPop(null);return true}
    if(HAS&&floor!=='1'){setFloor('1',true);return true}}
  if(Date.now()-backAt<2500)return false;backAt=Date.now();note3d('Press Back again to leave My House.');return true};
// the remote: left/right walk the top row (menu, check now, the floors, 3D); the floors change at once, the round buttons light up and OK presses them
let foc=null;const focSet=x=>{if(foc)foc.classList.remove('foc');foc=x;if(x)x.classList.add('foc')};
addEventListener('keydown',e=>{
  const open=box.style.display==='flex';
  if(!open){if(MODE!=='app')return;if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();(foc&&foc.id==='c2'?step2:step)(e.key==='ArrowUp'?-1:1)}else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();const fl=C.floors||[],l=[$('#gear'),$('#redo'),...fl.map(f=>f.el),$('#b3d'),...(isPort()?[]:[$('#c1'),$('#c2')])].filter(Boolean),cur=foc||(fl.find(f=>f.id===floor)||{}).el,n=l[(cur?l.indexOf(cur):-1)+(e.key==='ArrowRight'?1:-1)]||(cur?null:l[0]);if(n){const f=fl.find(f=>f.el===n);if(f){focSet(null);setFloor(f.id,true)}else focSet(n)}}else if(e.key==='Enter'||e.key===' '){e.preventDefault();if(foc&&foc.id==='c1')step(1);else if(foc&&foc.id==='c2')step2(1);else if(foc)foc.click();else menu()}else if(e.key==='ContextMenu'){e.preventDefault();menu()}return}
  const l=[...inner.querySelectorAll('input,button')],i=l.indexOf(document.activeElement);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();(l[i+(e.key==='ArrowDown'?1:-1)]||l[i<0?0:i])?.focus()}
  else if(e.key==='Enter'&&document.activeElement.tagName==='INPUT'){const n=l.slice(i+1).find(x=>!x.classList.contains('eye'));if(n){e.preventDefault();n.focus();if(n.tagName==='BUTTON')n.click()}}
});
addEventListener('click',e=>{if(MODE!=='app'||e.target.closest('#box')||box.style.display==='flex')return;if(e.target.closest('#c1'))step(1);else if(e.target.closest('#c2'))step2(1);else if(e.target.closest('#gear'))menu();else if(e.target.closest('#redo'))refresh()});
if(MODE==='app')document.body.classList.add('app');
/* ---------- the house picture: two fingers to zoom, drag to move, double tap to go back ---------- */
(()=>{const h=$('#house'),zm=$('#zoom');let z=1,tx=0,ty=0,g=null,last=0;
  const put=()=>{z=Math.max(1,Math.min(5,z));tx=Math.min(0,Math.max((isPort()?1460:1920)-1920*z,tx));ty=Math.min(0,Math.max(1080-1080*z,ty));zm.style.transform=`translate(${tx}px,${ty}px) scale(${z})`;zm.style.setProperty('--z',z);h.style.touchAction=z>1?'none':'pan-y'};
  const pt=t=>{const r=h.getBoundingClientRect();return[(t.clientX-r.left)/scaleK,(t.clientY-r.top)/scaleK]};
  h.addEventListener('touchstart',e=>{const t=e.touches;
    if(t.length===2){const a=pt(t[0]),b=pt(t[1]);g={d:Math.hypot(a[0]-b[0],a[1]-b[1])||1,z,cx:((a[0]+b[0])/2-tx)/z,cy:((a[1]+b[1])/2-ty)/z}}
    else if(t.length===1){const a=pt(t[0]);g={one:1,x:a[0],y:a[1],tx,ty,moved:0}}},{passive:true});
  h.addEventListener('touchmove',e=>{if(!g)return;const t=e.touches;
    if(t.length===2&&g.d){e.preventDefault();const a=pt(t[0]),b=pt(t[1]);z=Math.max(1,Math.min(5,g.z*Math.hypot(a[0]-b[0],a[1]-b[1])/g.d));tx=(a[0]+b[0])/2-g.cx*z;ty=(a[1]+b[1])/2-g.cy*z;put()}
    else if(t.length===1&&g.one){const a=pt(t[0]),dx=a[0]-g.x,dy=a[1]-g.y;g.moved=Math.max(g.moved,Math.abs(dx)+Math.abs(dy));
      if(z>1){e.preventDefault();tx=g.tx+dx;ty=g.ty+dy;put()}else if(Math.abs(dx)>Math.abs(dy)){tx=g.tx+dx;put()}}},{passive:false});
  h.addEventListener('touchend',e=>{if(e.touches.length){g=null;return}
    if(g&&g.one&&g.moved<14){const n=Date.now();if(n-last<350){z=1;tx=0;ty=0;put();last=0}else last=n}g=null});
  addEventListener('resize',put)})();
function menu(err){closable=true;const s=store.isSaver(),tv=C.tv||store.isTv(),out=HERE.startsWith('https');show('My House'+(store.version?' '+store.version():''),(out?'Connected from outside your home. ':'Connected on your home network. ')+(helping()?'The Mac helper is watching the cameras. ':'')+(!tv?'':s?'This is your screensaver. It comes on by itself when nobody is using the TV.':'It is not your screensaver yet.'),[
  ...(!tv?[]:[s?btn('Put the old screensaver back',()=>store.saver(false)):btn('Make this my screensaver',()=>{say('One moment');store.saver(true)})]),
  ...(C.model?[btn(d3?'Show the house as a picture':'Show the house in 3D',()=>{hide();set3d(!d3)})]:[]),
  ...(upReady&&store.install?[btn('Install the update ('+upReady+')',()=>{hide();store.install()})]:store.update?[btn('Check for updates',()=>{upAsk=true;say2('Looking for an update…');store.update()})]:[]),
  btn('Check the cameras now',()=>{hide();refresh()}),
  btn('Sign out of Home Assistant',signOut),btn('Close',hide)],err)}
window.onSaver=r=>{
  if(r==='ask')return say('The TV is asking "Allow USB debugging?" Tick "Always allow", then choose OK.');
  if(r==='ok')return menu();
  menu(r.includes('off')?'ADB debugging is off. Turn it on in Settings > My Fire TV > Developer options, then try again.':r.includes('noallow')?'The TV was not given permission. Try again and choose OK when it asks.':r.includes('closed at')?'The TV closed the door on the app ('+r.replace(/^fail:/,'')+'). Turn ADB debugging off and on again in Settings > My Fire TV > Developer options, then try again.':'That did not work ('+r.replace(/^fail:/,'')+').')};
let found=false;
function find(err){
  const i=field('Or type its address, like 192.168.1.20 or myhome.example.com','url','ad');
  show('Looking for Home Assistant','On your home Wi-Fi it is found by itself in a few seconds. Away from home, type its outside address below.',[btn('Look again',()=>find()),...i,btn('Use this address',()=>{let a=$('#ad').value.trim().replace(/\/+$/,'');if(!/^https?:\/\//.test(a))a=(/[a-z]/i.test(a)&&!/\.local$|^[^.]+$/i.test(a.split(':')[0])?'https://':'http://')+a;if(/^http:\/\/[^/:]+$/.test(a))a+=':8123';/^https?:\/\/[\w.-]+(:\d+)?$/.test(a)?store.useAddress(a):find('That address does not look right.')})],err);
  found=false;if(C.address&&!err)return onFound(C.address);store.find();
}
window.onFound=u=>{if(!u||found||KNOWN)return;found=true;show('Found your Home Assistant',u,[btn('Use it',()=>store.useAddress(u)),btn('Look for another one',()=>{C.address='';find()})])};
function signIn(err){
  closable=false;const u=field('Username','text','us'),p=field('Password','password','pw');let busy=false;
  const row=el('div','pw'),eye=el('button','eye');eye.type='button';
  const pic=open=>{eye.innerHTML='<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#c3d0e0" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'+(open?'':'<path d="M4 3l16 18"/>')+'</svg>';eye.setAttribute('aria-label',open?'Hide the password':'Show the password')};
  pic(false);const pwIn=p[1];eye.onclick=()=>{const i=pwIn,show=i.type==='password';i.type=show?'text':'password';pic(show);i.focus()};row.append(p[1],eye);p[1]=row;
  show('Sign in to Home Assistant','Use the same name and password as in Home Assistant. The password is not kept.',[...u,...p,btn('Sign in',async()=>{
    if(busy)return;busy=true;const us=$('#us').value.trim(),pw=$('#pw').value;
    try{
      let r=await post('/auth/login_flow',{client_id:CLIENT,handler:['homeassistant',null],redirect_uri:BACK});if(!r.ok)throw Error('Home Assistant did not open the sign-in ('+r.status+').');
      let j=await r.json();j=await (await post('/auth/login_flow/'+j.flow_id,{client_id:CLIENT,username:us,password:pw})).json();
      if(j.type==='form'&&j.step_id==='mfa')return code(j.flow_id);
      await finish(j);
    }catch(e){busy=false;signIn(e instanceof TypeError?'Home Assistant is not answering at '+HERE+'.':e.message)}
  }),btn('Use another Home Assistant',()=>store.useAddress(''))],err);
}
function code(flow){show('Enter the code','From your authenticator app.',[...field('Code','tel','mf'),btn('Continue',async()=>{try{await finish(await (await post('/auth/login_flow/'+flow,{client_id:CLIENT,code:$('#mf').value.trim()})).json())}catch(e){signIn(e.message)}})])}
async function finish(j){
  if(j.type!=='create_entry')throw Error('That name or password was not right.');
  const r=await post('/auth/token',{grant_type:'authorization_code',code:j.result,client_id:CLIENT},true);if(!r.ok)throw Error('Sign-in did not finish. Try again.');
  const t=await r.json();store.set('refresh',t.refresh_token);store.set('client',CLIENT);token=t.access_token;tokenEnd=Date.now()+t.expires_in*1000;hide();connect();if(HAS&&(C.tv||store.isTv())&&!store.isSaver())setTimeout(menu,4000);
}
(async()=>{
  // no config.json = no house on this device yet (first start, or signed out)
  try{const r=await fetch('config.json');if(!r.ok)throw 0;C=await r.json();HAS=true}catch(e){C={layers:{},rooms:[],tags:[],watch:[],rotate:[],keep:{}}}
  console.log(HAS?'house: loaded '+store.get('pack'):'house: none');
  if(HAS){build();draw();if(store.get('greet')){store.set('greet','');if((C.tv||store.isTv())&&!store.isSaver()&&MODE==='app')setTimeout(menu,4000)}}
  if(KNOWN&&HAS){camLoop($('#c1'),pickTop);camLoop($('#c2'),pick2);carLoop();grid();if(store.get('d3try')){store.set('d3try','');store.set('d3','');store.set('d3bad','1')}if(d3bad()){store.set('d3bad','');setTimeout(()=>note3d('3D was turned off because the app stopped last time. Choose 3D to turn it on again.'),5000)}else if(C.model&&store.get('d3'))set3d(true)}
  if(!KNOWN)return MODE==='saver'?say('Open the My House app to set it up.'):find();
  if(!store.get('refresh'))return MODE==='saver'?say('Open the My House app and sign in.'):signIn();
  connect();
})();
addEventListener('pagehide',()=>{dead=true;ws&&ws.close();det&&det.terminate()});
