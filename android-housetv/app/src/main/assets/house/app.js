/* My House on the TV. Talks only to the owner's own Home Assistant (same address as this page). */
'use strict';
if(!Element.prototype.replaceChildren)Element.prototype.replaceChildren=function(...k){while(this.firstChild)this.removeChild(this.firstChild);this.append(...k)};
const $=q=>document.querySelector(q), Q=new URLSearchParams(location.search), MODE=Q.get('mode')||'app';
const store=window.Tv||{get:k=>localStorage['p_'+k]||'',set:(k,v)=>{v?localStorage['p_'+k]=v:delete localStorage['p_'+k]},find(){},useAddress(){},isSaver:()=>false,saver(){},again(){},isTv:()=>true};
const HERE=location.origin, CLIENT=HERE+'/', BACK=HERE+'/__house/index.html';
const KNOWN=location.hostname!=='house.invalid';
let C=null,S={},ws=null,wsId=1,token='',tokenEnd=0,lastMsg=0,dead=false;
const el=(t,c,h)=>{const e=document.createElement(t);if(c)e.className=c;if(h!=null)e.textContent=h;return e};
const fit=()=>{const d=document.documentElement,w=d.clientWidth,h=innerHeight,up=h>w*1.15,st=$('#stage');
  document.body.classList.toggle('port',up);
  if(up){const k=w/1460;st.style.setProperty('--cw',Math.max(620,Math.min(1320,(h/k-1230-250-2*110-250)/2/.5625))+'px');st.style.transform=`scale(${k})`}
  else{const k=Math.min(w/1920,Math.max(h,w*.42)/1080);st.style.transform=`translate(${Math.max(0,(w-1920*k)/2)}px,0) scale(${k})`}};
addEventListener('resize',fit);fit();

/* ---------- picture ---------- */
const lay={},labs=[];
function build(){
  $('#pic').src=C.picture;
  for(const [n,l] of Object.entries(C.layers)){const i=el('img','lay');i.src=l.src;i.style.cssText=`left:${l.x}px;top:${l.y}px;width:${l.w}px;height:${l.h}px`;$('#lays').append(i);lay[n]=i}
  for(const r of C.rooms){const d=el('div','lab'),b=el('b');d.append(r.name,b);d.style.left=r.x+'px';d.style.top=r.y+'px';$('#labs').append(d);labs.push([r,d,b])}
}
const on=id=>S[id]&&S[id].s==='on';
const num=id=>{const v=parseFloat(S[id]&&S[id].s);return isFinite(v)?v:null};
const held={};
// a person or car stays on the picture a little after the camera stops seeing it
function seen(ids,hold){let yes=false;for(const id of [].concat(ids)){if(on(id))held[id]=Date.now();if(held[id]&&Date.now()-held[id]<hold*1000)yes=true}return yes}
let alert=null;
function draw(){
  if(!C)return;
  for(const [n,l] of Object.entries(C.layers)) lay[n].classList.toggle('on',l.always?true:l.when?seen(l.when,l.hold||15):false);
  for(const [r,d,b] of labs){
    const e=r.climate&&S[r.climate],t=e&&e.a.current_temperature;
    b.textContent=t!=null?Math.round(t)+'°':'';b.style.display=t!=null?'':'none';d.classList.toggle('plain',t==null);
    const act=e&&e.a.hvac_action,set=e&&e.a.temperature;
    d.classList.toggle('heat',act==='heating');d.classList.toggle('cool',act==='cooling');
    d.classList.toggle('cold',t!=null&&act==='heating'&&set!=null&&set-t>=10);
  }
  alert=null;const also=[];
  for(const w of C.watch){if(!seen(w.when,w.hold||20))continue;if(!alert)alert=w;else also.push(w.say)}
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
  $('#note').style.display=quiet?'block':'none';$('#note').textContent='No answer from Home Assistant. Trying again.';
}

/* ---------- cameras: one picture after another, the next one only when the last has arrived ---------- */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function snap(cam){
  const e=S[cam];if(!e||!e.a.access_token||e.s==='unavailable')return Promise.resolve(null);
  return new Promise(ok=>{const i=new Image(),t=setTimeout(()=>{i.src='';ok(null)},12000);
    i.onload=()=>{clearTimeout(t);ok(i)};i.onerror=()=>{clearTimeout(t);ok(null)};
    i.src=`${HERE}/api/camera_proxy/${cam}?token=${encodeURIComponent(e.a.access_token)}&width=640&height=360&n=${Date.now()}`});
}
async function camLoop(box,pick){
  const im=box.querySelector('.im'),p=box.querySelector('p');let shown=null,miss=0;
  while(!dead){
    const w=pick();if(!w){await sleep(1000);continue}
    const i=await snap(w.camera);
    if(i){miss=0;im.replaceChildren(i);shown=w.camera}else{miss++;if(shown!==w.camera||miss>4)im.replaceChildren()}
    const hot=w===alert;box.classList.toggle('hot',hot);p.textContent=i||miss<=4&&shown===w.camera?(hot?w.say:w.name):w.name+(Object.keys(S).length?': no picture right now':'');
    await sleep(i?700:2500);
  }
}
function pickTop(){if(alert&&alert.camera)return alert;const l=C.rotate;return l[Math.floor(Date.now()/14000)%l.length]}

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
  Object.values(C.layers).forEach(l=>add(l.when));C.rooms.forEach(r=>add(r.climate));C.watch.forEach(w=>{add(w.when);add(w.camera)});C.rotate.forEach(w=>add(w.camera));add(C.keep.camera);
  if(C.power)['solar','use','battery'].forEach(k=>add(C.power[k]));s.delete(undefined);return [...s]}
let retry=1000;
async function connect(){
  try{await fresh()}catch(e){if(e.message==='signin'){MODE==='saver'?say('Open the My House app and sign in again.'):signIn('Please sign in again.')}else{if(retry>=4000)store.again();setTimeout(connect,retry=Math.min(retry*2,30000))}draw();return}
  ws=new WebSocket(HERE.replace(/^http/,'ws')+'/api/websocket');const me=ws;
  ws.onmessage=ev=>{lastMsg=Date.now();for(const m of [].concat(JSON.parse(ev.data)))handle(m)};
  ws.onclose=()=>{if(me===ws&&!dead){ws=null;if(retry>=4000)store.again();setTimeout(connect,retry=Math.min(retry*2,30000))}};
}
function handle(m){
  if(m.type==='auth_required')ws.send(JSON.stringify({type:'auth',access_token:token}));
  else if(m.type==='auth_ok'){retry=1000;ws.send(JSON.stringify({id:wsId++,type:'subscribe_entities',entity_ids:wanted()}))}
  else if(m.type==='auth_invalid'){token='';ws.close()}
  else if(m.type==='event'&&m.event){const e=m.event;
    for(const [i,v] of Object.entries(e.a||{}))S[i]={s:v.s,a:v.a||{}};
    for(const [i,v] of Object.entries(e.c||{})){const o=S[i]||(S[i]={s:'',a:{}}),p=v['+']||{};if(p.s!=null)o.s=p.s;Object.assign(o.a,p.a||{});for(const k of (v['-']&&v['-'].a)||[])delete o.a[k]}
    for(const i of e.r||[])delete S[i];draw()}
}
setInterval(()=>{if(ws&&ws.readyState===1){if(Date.now()-lastMsg>75000)ws.close();else ws.send(JSON.stringify({id:wsId++,type:'ping'}))}},25000);
setInterval(draw,1000);

/* ---------- boxes: find, sign in, menu ---------- */
const box=$('#box'),inner=$('#box>div');let closable=false;
function show(title,text,kids,err){inner.replaceChildren(el('h1','',title));if(text)inner.append(el('p','',text));if(err)inner.append(el('p','err',err));inner.append(...kids);box.style.display='flex';const f=inner.querySelector('input,button');f&&f.focus()}
const hide=()=>{box.style.display='none';closable=false};
const say=t=>{closable=false;show(t,'',[])};
const btn=(t,f)=>{const b=el('button','',t);b.onclick=f;return b};
const field=(l,type,id,v)=>{const a=el('label','',l),i=el('input');i.type=type;i.id=id;i.value=v||'';i.autocapitalize='off';i.autocomplete='off';i.spellcheck=false;return[a,i]};
window.onBack=()=>{if(box.style.display==='flex'&&closable){hide();return true}return false};
addEventListener('keydown',e=>{
  const open=box.style.display==='flex';
  if(!open){if(['Enter',' ','ArrowDown','ArrowUp','ContextMenu'].includes(e.key)&&MODE==='app'){e.preventDefault();menu()}return}
  const l=[...inner.querySelectorAll('input,button')],i=l.indexOf(document.activeElement);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();(l[i+(e.key==='ArrowDown'?1:-1)]||l[i<0?0:i])?.focus()}
  else if(e.key==='Enter'&&document.activeElement.tagName==='INPUT'){const n=l[i+1];if(n){e.preventDefault();n.focus();if(n.tagName==='BUTTON')n.click()}}
});
addEventListener('click',e=>{if(MODE==='app'&&!e.target.closest('#box')&&box.style.display!=='flex')menu()});
function menu(err){closable=true;const s=store.isSaver(),tv=C.tv||store.isTv(),out=HERE.startsWith('https');show('My House',(out?'Connected from outside your home. ':'Connected on your home network. ')+(!tv?'':s?'This is your screensaver. It comes on by itself when nobody is using the TV.':'It is not your screensaver yet.'),[
  ...(!tv?[]:[s?btn('Put the old screensaver back',()=>store.saver(false)):btn('Make this my screensaver',()=>{say('One moment');store.saver(true)})]),
  btn('Sign out of Home Assistant',()=>{const t=store.get('refresh');store.set('refresh','');post('/auth/revoke',{token:t},true).catch(()=>{});token='';ws&&(ws.onclose=null,ws.close());signIn()}),btn('Close',hide)],err)}
window.onSaver=r=>{
  if(r==='ask')return say('The TV is asking "Allow USB debugging?" Tick "Always allow", then choose OK.');
  if(r==='ok')return menu();
  menu(r.includes('off')?'ADB debugging is off. Turn it on in Settings > My Fire TV > Developer options, then try again.':r.includes('noallow')?'The TV was not given permission. Try again and choose OK when it asks.':'That did not work ('+r.replace(/^fail:/,'')+').')};
let found=false;
function find(err){
  const i=field('Or type its address, like 192.168.1.20','url','ad');
  show('Looking for Home Assistant','This takes a few seconds. The TV has to be on your home Wi-Fi.',[btn('Look again',()=>find()),...i,btn('Use this address',()=>{let a=$('#ad').value.trim().replace(/\/+$/,'');if(!/^https?:\/\//.test(a))a='http://'+a;if(/^http:\/\/[^/:]+$/.test(a))a+=':8123';/^https?:\/\/[\w.-]+(:\d+)?$/.test(a)?store.useAddress(a):find('That address does not look right.')})],err);
  found=false;if(C.address&&!err)return onFound(C.address);store.find();
}
window.onFound=u=>{if(!u||found||KNOWN)return;found=true;show('Found your Home Assistant',u,[btn('Use it',()=>store.useAddress(u)),btn('Look for another one',()=>{C.address='';find()})])};
function signIn(err){
  closable=false;const u=field('Username','text','us'),p=field('Password','password','pw');let busy=false;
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
  const t=await r.json();store.set('refresh',t.refresh_token);store.set('client',CLIENT);token=t.access_token;tokenEnd=Date.now()+t.expires_in*1000;hide();connect();if((C.tv||store.isTv())&&!store.isSaver())setTimeout(menu,4000);
}
(async()=>{
  C=await (await fetch('config.json')).json();build();draw();
  if(KNOWN){camLoop($('#c1'),pickTop);camLoop($('#c2'),()=>C.keep)}
  if(!KNOWN)return MODE==='saver'?say('Open the My House app to set it up.'):find();
  if(!store.get('refresh'))return MODE==='saver'?say('Open the My House app and sign in.'):signIn();
  connect();
})();
addEventListener('pagehide',()=>{dead=true;ws&&ws.close()});
