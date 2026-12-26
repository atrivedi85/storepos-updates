/* Finds cars and people in one camera picture, on this device. Nothing leaves it.
   Model: YOLOX-Tiny (Apache-2.0, Megvii). Runtime: onnxruntime-web (MIT, Microsoft). Both are fetched by get-detector.sh. */
'use strict';
var inWorker=typeof importScripts==='function'&&typeof window==='undefined';
if(inWorker)importScripts('ort.wasm.min.js');
var carSess=null;const SZ=416,VEH=[2,5,7];   // car, bus, truck
function carReady(base){
  if(!carSess){ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=base;carSess=ort.InferenceSession.create(base+'yolox_tiny.onnx',{executionProviders:['wasm']})}
  return carSess}
function iou(a,b){const x=Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1])),y=Math.max(0,Math.min(a[4],b[4])-Math.max(a[2],b[2])),i=x*y;return i/((a[3]-a[1])*(a[4]-a[2])+(b[3]-b[1])*(b[4]-b[2])-i+1e-9)}
// rgba: a 416 x 416 square with the picture (fw x fh) in its top left corner. Returns [score, x0, y0, x1, y1, 1 for a person or 0 for a car] as parts of the picture.
async function findCars(base,rgba,fw,fh){
  const s=await carReady(base),n=SZ*SZ,x=new Float32Array(3*n);
  for(let i=0;i<n;i++){x[i]=rgba[i*4+2];x[n+i]=rgba[i*4+1];x[2*n+i]=rgba[i*4]}
  const o=(await s.run({[s.inputNames[0]]:new ort.Tensor('float32',x,[1,3,SZ,SZ])}))[s.outputNames[0]],d=o.data,W=o.dims[2],out=[];let k=0;
  for(const st of [8,16,32]){const g=SZ/st;for(let gy=0;gy<g;gy++)for(let gx=0;gx<g;gx++,k++){const p=k*W,ob=d[p+4];if(ob<.2)continue;
    let best=0;for(const c of VEH)if(d[p+5+c]>best)best=d[p+5+c];const per=d[p+5],who=per>best?1:0,sc=ob*Math.max(best,per);if(sc<.3)continue;   // class 0 is a person
    const cx=(d[p]+gx)*st,cy=(d[p+1]+gy)*st,w=Math.exp(d[p+2])*st,h=Math.exp(d[p+3])*st;out.push([sc,(cx-w/2)/fw,(cy-h/2)/fh,(cx+w/2)/fw,(cy+h/2)/fh,who])}}
  out.sort((a,b)=>b[0]-a[0]);const keep=[];for(const b of out)if(keep.every(a=>a[5]!==b[5]||iou(a,b)<.45))keep.push(b);
  return keep}
if(inWorker)onmessage=e=>{const m=e.data;findCars(m.base,new Uint8ClampedArray(m.rgba),m.fw,m.fh).then(boxes=>postMessage({id:m.id,boxes}),err=>postMessage({id:m.id,err:String(err&&err.message||err)}))};
