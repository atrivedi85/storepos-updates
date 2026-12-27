// pretend Home Assistant: node pretend-ha.mjs ASSETS PACK PORT   (ASSETS: the app's own page files, PACK: the folder with the house)
import http from 'http';import fs from 'fs';import crypto from 'crypto';import {createRequire} from 'module';
const [,,A,P,PORT]=process.argv;const cfg=JSON.parse(fs.readFileSync(P+'/config.json'));
const ST={};const st=(i,s,a={})=>ST[i]={s:String(s),a,c:'x',lc:1};
const socks=new Set();let seq=0;
const all=new Set();const add=x=>[].concat(x||[]).forEach(i=>all.add(i));Object.values(cfg.layers).forEach(l=>add(l.when));cfg.watch.forEach(w=>{add(w.when);add(w.camera)});cfg.rotate.forEach(w=>add(w.camera));(cfg.tags||[]).forEach(t=>{add(t.when);add(t.motion)});Object.values(cfg.layers).forEach(l=>add(l.motion));(cfg.spots||[]).forEach(t=>add(t.camera));(cfg.people||[]).forEach(t=>add(t.camera));add(cfg.keep.camera);
for(const i of all)i.startsWith('camera.')?st(i,'recording',{access_token:'tok'}):st(i,'off');
st('climate.living_room','heat',{current_temperature:58,temperature:75,hvac_action:'heating'});st('climate.kitchen','off',{current_temperature:75});st('climate.upper_level','off',{current_temperature:73});st(cfg.weather,'sunny',{temperature:38});
cfg.power.solar.forEach((i,k)=>st(i,[4723,4758,3561][k]));cfg.power.use.forEach((i,k)=>st(i,[1060,762,951][k]));cfg.power.battery.forEach((i,k)=>st(i,[57,51,63][k]));
const CAMS=process.env.CAMS||'';const ty={glb:'model/gltf-binary',wasm:'application/wasm',onnx:'application/octet-stream',jpg:'image/jpeg',svg:'image/svg+xml',html:'text/html',js:'text/javascript',json:'application/json',webp:'image/webp',woff2:'font/woff2'};
// the house itself: kept in Home Assistant's media folder (only for signed-in people), announced by sensor.my_house_pack
const MEDIA={};function setPack(f){const d=fs.readFileSync(f),sha=crypto.createHash('sha256').update(d).digest('hex'),n='my-house-'+sha.slice(0,16)+'-0.png';MEDIA[n]=d;ST['sensor.my_house_pack']={s:sha.slice(0,16),a:{v:1,ver:sha.slice(0,16),sha256:sha,size:d.length,parts:[n]},c:'x',lc:1};return ST['sensor.my_house_pack']}
if(process.env.PACKZIP)setPack(process.env.PACKZIP);
const srv=http.createServer((q,r)=>{const ch=[];q.on('data',d=>ch.push(d)).on('end',()=>{const raw=Buffer.concat(ch),b=raw.toString('latin1'),u=new URL(q.url,'http://x'),J=(o,c=200)=>{r.writeHead(c,{'content-type':'application/json'});r.end(JSON.stringify(o))};
 if(u.pathname.startsWith('/__house/')){const f=u.pathname.slice(9),p=[P+'/'+f,A+'/'+f].find(x=>fs.existsSync(x));if(!p){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':ty[f.split('.').pop()]});return r.end(fs.readFileSync(p))}
 if(u.pathname==='/auth/login_flow')return J({type:'form',flow_id:'f1',step_id:'init'});
 if(u.pathname==='/auth/login_flow/f1'){const j=JSON.parse(b);return J(j.password==='right'?{type:'create_entry',result:'CODE'}:{type:'form',step_id:'init',flow_id:'f1',errors:{base:'invalid_auth'}})}
 if(u.pathname==='/revoke'){globalThis.REV=true;return J({})}
 if(u.pathname==='/auth/token'){const p=new URLSearchParams(b);if(p.get('refresh_token')==='bad'||(globalThis.REV&&p.get('grant_type')==='refresh_token'))return J({error:'invalid_grant'},400);return J({access_token:'AT'+(++seq),refresh_token:'RT',expires_in:1800})}
 if(u.pathname.startsWith('/api/camera_proxy/')){const cf=CAMS+'/'+u.pathname.split('/').pop()+'.jpg';if(CAMS&&fs.existsSync(cf)){r.writeHead(200,{'content-type':'image/jpeg'});return r.end(fs.readFileSync(cf))}const n=u.pathname.split('.').pop();const h=crypto.createHash('md5').update(n).digest();r.writeHead(200,{'content-type':'image/svg+xml'});return setTimeout(()=>r.end(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="hsl(${h[0]},30%,35%)"/><text x="320" y="190" font-size="30" text-anchor="middle" fill="#fff" font-family="sans-serif">test: ${n.replace('_high_resolution_channel','')}</text></svg>`),200)}
 if(u.pathname==='/api/template'){const ids=[...JSON.parse(b).template.matchAll(/states\('([^']+)'\)/g)].map(m=>m[1]);r.writeHead(200,{'content-type':'text/plain'});return r.end(JSON.stringify(ids.map(i=>ST[i]?ST[i].s:'unknown')))}
 if(u.pathname==='/api/media_source/local_source/upload'){if(!(q.headers.authorization||'').startsWith('Bearer '))return J({message:'no key'},401);
  const bd=/boundary=(.+)$/.exec(q.headers['content-type'])[1],m=/name="file"; filename="([^"]+)"\r\nContent-Type: ([^\r]+)\r\n\r\n/.exec(b);if(!m||!/^(image|audio|video)\//.test(m[2]))return J({message:'Only audio, video and image files are allowed'},400);
  const from=m.index+m[0].length,to=b.indexOf('\r\n--'+bd,from);MEDIA[m[1]]=raw.subarray(from,to);return J({media_content_id:'media-source://media_source/local/'+m[1]})}
 if(u.pathname.startsWith('/media/local/')){const n=decodeURIComponent(u.pathname.slice(13));if(!(q.headers.authorization||'').startsWith('Bearer ')&&u.searchParams.get('authSig')!=='ok')return J({message:'no'},401);if(!MEDIA[n]||!/\.(png|jpg|webp|mp4|mp3)$/.test(n)){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':'image/png','content-length':MEDIA[n].length});return r.end(MEDIA[n])}
 if(u.pathname==='/setpack'){const p=setPack(u.searchParams.get('f'));for(const s of socks)s.send({type:'event',id:1,event:{a:{'sensor.my_house_pack':p}}});return J({})}
 if(u.pathname==='/api/')return J({message:'API running.'});
 if(u.pathname.startsWith('/api/states/')){const i=u.pathname.slice(12);if(!(q.headers.authorization||'').startsWith('Bearer '))return J({message:'no key'},401);
  if(q.method==='POST'){const j=JSON.parse(b);ST[i]={s:String(j.state),a:j.attributes||{},c:'x',lc:Date.now()/1000};for(const s of socks)s.send({type:'event',id:1,event:{a:{[i]:ST[i]}}});return J({},201)}
  return ST[i]?J({entity_id:i,state:ST[i].s,attributes:ST[i].a}):J({message:'Entity not found.'},404)}
 if(u.pathname==='/set'){const i=u.searchParams.get('i');ST[i]=ST[i]||{s:'off',a:{}};ST[i].s=u.searchParams.get('s');for(const s of socks)s.send({type:'event',id:1,event:{c:{[i]:{'+':{s:ST[i].s}}}}});return J({})}
 r.writeHead(404);r.end()})});
srv.on('upgrade',(q,s)=>{s.write('HTTP/1.1 101 x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(q.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
 const send=o=>{const d=Buffer.from(JSON.stringify(o));let h;if(d.length<126)h=Buffer.from([129,d.length]);else if(d.length<65536){h=Buffer.alloc(4);h[0]=129;h[1]=126;h.writeUInt16BE(d.length,2)}else{h=Buffer.alloc(10);h[0]=129;h[1]=127;h.writeBigUInt64BE(BigInt(d.length),2)}s.write(Buffer.concat([h,d]))};
 const me={send};let buf=Buffer.alloc(0);s.on('data',d=>{buf=Buffer.concat([buf,d]);while(buf.length>6){let n=buf[1]&127,o=2;if(n===126){n=buf.readUInt16BE(2);o=4}if(buf.length<o+4+n)return;const op=buf[0]&15,m=buf.subarray(o,o+4),p=Buffer.from(buf.subarray(o+4,o+4+n)).map((x,i)=>x^m[i%4]);buf=buf.subarray(o+4+n);if(op===8)return s.end();if(op!==1)continue;const j=JSON.parse(p);
  if(j.type==='auth')send({type:'auth_ok'});else if(j.type==='ping')send({type:'pong',id:j.id});else if(j.type==='auth/sign_path')send({id:j.id,type:'result',success:true,result:{path:j.path+'?authSig=ok'}});else if(j.type==='subscribe_entities'){socks.add(me);send({type:'result',id:j.id,success:true});const a={};for(const i of j.entity_ids){if(ST[i])a[i]=ST[i];}send({type:'event',id:j.id,event:{a}})}}});
 s.on('error',()=>{});s.on('close',()=>socks.delete(me));send({type:'auth_required'})});
srv.listen(+PORT,'0.0.0.0',()=>console.log('up'));
