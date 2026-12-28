import {LumaSampler} from './paint-luma.js';
const lumaSampler=new LumaSampler();
import {Input,BlobSource,MP4,WEBM,CanvasSink,VideoSampleSink,VideoSample} from 'mediabunny';
import {OutlineGpu} from './paint-outline-gpu.js';
import {SceneScan,describe,neutral,cutAt} from './paint-scenes.js';
import {frameRequestTime,verifyDecodedFrame} from './video-frame-timing.js';

let input,track,sink,iterator,sample,kernel,frameInfo,first,end,requests,index;
let paintCanvas,paintContext,outlineDetail;
let frameCanvas,frameContext,gpu,gpuChecked=new Set(),gpuReason='';
let inside, stamps, cuts, needed, cache=new Map(), lastCenter=-1;
let gpuDenoiseReason='',denoiseChecks=new Set();
const timings={denoise:0,filteredFrames:0,gpuDenoiseFrames:0,wasmDenoiseFrames:0,read:0,correction:0,outline:0};
const align=n=>(n+15)&~15;
async function scan(){
 const detector=new SceneScan();
 const w=96,h=Math.max(8,Math.min(112,Math.round(96*track.displayHeight/track.displayWidth)));
 const thumbs=new CanvasSink(track,{width:w,height:h,fit:'fill',poolSize:1,alpha:false});
 for await(const frame of thumbs.canvases()){
  if(frame.timestamp+frame.duration<=0)continue;
  const ctx=frame.canvas.getContext('2d');
  detector.add(describe(ctx.getImageData(0,0,w,h).data,w,h),frame.timestamp,frame.duration);
  if(detector.frames.length%24===0)postMessage({progress:Math.max(0,frame.timestamp),total:end,frames:detector.frames.length});
 }
 // The last decode packet can extend past the MP4 track's declared end.
 // Honour an edit within that last frame without discarding any displayed frame.
 const declared=await track.getDurationFromMetadata(),last=detector.frames.at(-1);
 if(last&&Number.isFinite(declared)&&declared>last.time&&declared<end){
  end=declared;last.duration=declared-last.time;
 }
 cuts=detector.finish();
 stamps=Float64Array.from(detector.frames,f=>f.time);
 inside=Float64Array.from(detector.frames,f=>f.time+Math.min(.0001,f.duration/2));
 return {cuts,frames:detector.frames.length,width:track.displayWidth,height:track.displayHeight,duration:end,first};
}
function layout(w,h){
 const n=w*h,c=Math.ceil(w/2)*Math.ceil(h/2),size=n+2*c;
 const lut=align(kernel.__heap_base.value),raw=lut+256,rawUV=raw+n;
 const output=align(raw+size),outUV=output+n,scratch=align(output+size);
 const temp=align(scratch+10*c),current=align(temp+Math.max(4*n,2*c));
 const prev=current+size,next=prev+size,required=next+size;
 const memory=kernel.memory;
 if(memory.buffer.byteLength<required)memory.grow(Math.ceil((required-memory.buffer.byteLength)/65536));
 return {w,h,n,c,lut,raw,rawUV,output,outUV,scratch,temp,current,prev,next};
}
async function unpack(sample){
 if(!sample)throw Error('指定時刻のフレームがありません');
 const start=performance.now(),w=sample.visibleRect.width,h=sample.visibleRect.height,mw=Math.ceil(w/2),mh=Math.ceil(h/2);
 if(w*h>3840*2160||w<1||h<1)throw Error('4K以内の動画を選んでください');
 const {n,c,raw,rawUV,temp}=layout(w,h);
 const bytes=new Uint8Array(kernel.memory.buffer);
 let color=sample.colorSpace,rotation=sample.rotation,flip=sample.flip;
 const original=sample.toVideoFrame();
 try{
  if(['NV12','I420','I420A'].includes(original.format)){
   if(original.format==='NV12'){
    await original.copyTo(bytes.subarray(raw,raw+n+2*c),{layout:[{offset:0,stride:w},{offset:n,stride:mw*2}]});
   }else{
    // I420A includes a fourth plane even for an opaque video.
    const layout=[{offset:0,stride:w},{offset:n,stride:mw},{offset:n+c,stride:mw}];
    if(original.format==='I420A')layout.push({offset:n+2*c,stride:w});
    await original.copyTo(bytes.subarray(raw,raw+n+2*c+(original.format==='I420A'?n:0)),{layout});
    kernel.interleave(c,rawUV,rawUV+c,temp);bytes.copyWithin(rawUV,temp,temp+2*c);
   }
  }else{
   await original.copyTo(bytes.subarray(temp,temp+4*n),{format:'RGBA',colorSpace:'srgb'});
   kernel.rgb420(w,h,temp,raw,rawUV);
   color={matrix:'bt709',primaries:'bt709',transfer:'iec61966-2-1',fullRange:true};
  }
 }finally{original.close();}
 const decoded={w,h,color,rotation,flip,bytes:bytes.slice(raw,raw+n+2*c)};
 for(const key of ['timestamp','duration','microsecondTimestamp','microsecondDuration','squarePixelWidth','squarePixelHeight','displayWidth','displayHeight'])decoded[key]=sample[key];
 timings.read+=performance.now()-start;
 return decoded;
}
// Find the actual neighbours in presentation order, independently of output FPS.
// Analysis seeks and full conversion therefore use identical input for a given PTS.
function sourceIndex(t){
 let lo=0,hi=stamps.length;
 while(lo+1<hi){const mid=(lo+hi)>>1;if(stamps[mid]<=t+.0000001)lo=mid;else hi=mid;}
 return lo;
}
function windowAt(t){
 const center=sourceIndex(t),cut=cutAt(cuts,stamps[center]);
 return [Math.max(cut.first,center-1),center,Math.min(cut.last,center+1)];
}
function* indicesFor(times){
 let last=-1;
 for(const t of times)for(const i of windowAt(t))if(i>last){yield i;last=i;}
}
async function sequence(times){
 await iterator?.return();
 requests=times.map(t=>frameRequestTime(t,first,end));index=0;
 needed=indicesFor(requests);cache.clear();lastCenter=-1;
 const timesForDecode=function*(){
  for(const i of indicesFor(requests))yield inside[i];
 };
 iterator=sink.samplesAtTimestamps(timesForDecode());
}
async function readWindow(){
 const time=requests[index++],[left,id,right]=windowAt(time);
 if(id===lastCenter){verifyDecodedFrame(sample,time);return {time:sample.timestamp};}
 for(const key of cache.keys())if(key<left)cache.delete(key);
 for(const key of new Set([left,id,right])){
  if(cache.has(key))continue;
  const expected=needed.next().value,step=await iterator.next();
  if(expected!==key||!step.value)throw Error('前後フレームを取得できません');
  try{verifyDecodedFrame(step.value,inside[key]);cache.set(key,await unpack(step.value));}
  finally{step.value.close();}
 }
 sample=cache.get(id);verifyDecodedFrame(sample,time);
 const start=performance.now(),{w,h,color,rotation,flip}=sample;
 frameInfo={...layout(w,h),color,rotation,flip};
 const {n,c,raw,rawUV,output,current,prev,next,temp}=frameInfo;
 const bytes=new Uint8Array(kernel.memory.buffer);bytes.set(sample.bytes,current);
 function neighbor(key){
  const f=cache.get(key);
  return key!==id&&f.w===w&&f.h===h&&f.rotation===rotation&&f.flip===flip&&
    f.color.fullRange===color.fullRange&&f.color.matrix===color.matrix?f.bytes:null;
 }
 const a=neighbor(left),b=neighbor(right);
 function fallback(){
  if(a)bytes.set(a,prev);if(b)bytes.set(b,next);
  kernel.denoise(w,h,1,current,a?prev:0,b?next:0,temp,raw);
  kernel.denoise(Math.ceil(w/2),Math.ceil(h/2),2,current+n,a?prev+n:0,b?next+n:0,temp,rawUV);
 }
 let accelerated=false;
 if(gpu&&!gpuDenoiseReason)try{
  gpu.denoise(w,h,sample.bytes,a,b,bytes.subarray(raw,rawUV),bytes.subarray(rawUV,rawUV+2*c));
  const kind=[w,h,!!a,!!b].join('/');
  if(!denoiseChecks.has(kind)){
   bytes.copyWithin(output,raw,rawUV+2*c);fallback();
   for(let i=0;i<n+2*c;i++)if(bytes[raw+i]!==bytes[output+i])throw Error('GPUノイズ除去の画素照合で差を検出');
   denoiseChecks.add(kind);
  }
  accelerated=true;
 }catch(error){gpuDenoiseReason=error.message;}
 if(!accelerated)fallback();
 timings[accelerated?'gpuDenoiseFrames':'wasmDenoiseFrames']++;
 timings.denoise+=performance.now()-start;timings.filteredFrames++;lastCenter=id;
 if(gpu){
  try{gpu.load(w,h,bytes.subarray(raw,raw+n),bytes.subarray(rawUV,rawUV+2*c));}
  catch(error){gpu=null;gpuReason=error.message;}
 }
 return {time:sample.timestamp};
}
function decodedView(bytes,w,h,n,c,color,rotation,flip){
 const frame=new VideoFrame(bytes,{format:'NV12',codedWidth:w,codedHeight:h,
  layout:[{offset:0,stride:w},{offset:n,stride:2*Math.ceil(w/2)}],timestamp:sample.microsecondTimestamp,
  duration:sample.microsecondDuration,colorSpace:color,displayWidth:sample.squarePixelWidth,displayHeight:sample.squarePixelHeight});
 return {frame,view:new VideoSample(frame,{rotation,flip})};
}
async function sourceSurface(geometry){
 const {w,h,n,c,current,color,rotation,flip}=frameInfo;
 const raw=new Uint8Array(kernel.memory.buffer,current,n+2*c);
 const {frame,view}=decodedView(raw,w,h,n,c,color,rotation,flip);
 const {pw:width,ph:height}=geometry;
 try{
   if(!paintCanvas||paintCanvas.width!==width||paintCanvas.height!==height){
    paintCanvas=new OffscreenCanvas(width,height);paintContext=paintCanvas.getContext('2d',{alpha:false,willReadFrequently:true});
   }
   paintContext.imageSmoothingQuality=geometry.smoothing;paintContext.fillStyle='#fff';paintContext.fillRect(0,0,width,height);
   const r=geometry.rect;view.draw(paintContext,r.x,r.y,r.width,r.height);
   return await lumaSampler.sample(paintContext.getImageData(0,0,width,height).data,width/geometry.cell,height/geometry.cell,geometry.cell);
 }finally{view.close();frame.close();}
}
async function render(profile=neutral,lines=true,geometry){
 const {w,h,n,c,lut,output,outUV,scratch,color,rotation,flip}=frameInfo;
 const raw=lines?frameInfo.raw:frameInfo.current,rawUV=raw+n;
 const bytes=new Uint8Array(kernel.memory.buffer),start=performance.now();
 const lower=color.fullRange?0:16,upper=color.fullRange?255:235;
 if(profile.name!==neutral.name){
  for(let i=0;i<256;i++){
   const value=Math.pow(Math.max(0,Math.min(1,(i-lower)/(upper-lower))),profile.gamma);
   bytes[lut+i]=Math.round(lower+(upper-lower)*Math.max(0,Math.min(1,(value-.5)*profile.contrast+.5)));
  }

 }
 bytes.copyWithin(outUV,rawUV,rawUV+2*c);
 let applied=false;
 if(gpu&&lines){
  try{
   const measured=gpu.apply(profile,bytes.subarray(lut,lut+256),lower,upper,bytes.subarray(output,output+n),outlineDetail);
   if(!gpuChecked.has(profile.name===neutral.name)){
    // Verify the device and driver against the original kernel on decoded data.
    bytes.copyWithin(scratch+10*c,output,output+n);
    if(profile.name===neutral.name)bytes.copyWithin(output,raw,raw+n);
    else kernel.correct(w,h,raw,rawUV,output,lut,profile.local,profile.smooth,profile.chroma,lower,upper);
    kernel.outline(w,h,output,outUV,scratch,upper,outlineDetail);
    const saved=scratch+10*c;
    for(let i=0;i<n;i++)if(bytes[saved+i]!==bytes[output+i])throw Error('GPU整数演算の画素照合で差を検出');
    gpuChecked.add(profile.name===neutral.name);
   }
   timings.correction+=measured.correction;timings.outline+=measured.outline;applied=true;
  }catch(error){gpuReason=error.message;gpu=null;}
 }
 if(!applied){
  if(profile.name===neutral.name)bytes.copyWithin(output,raw,raw+n);
  else kernel.correct(w,h,raw,rawUV,output,lut,profile.local,profile.smooth,profile.chroma,lower,upper);
  const outlineStart=performance.now();timings.correction+=outlineStart-start;
  if(lines)kernel.outline(w,h,output,outUV,scratch,upper,outlineDetail);
  timings.outline+=performance.now()-outlineStart;
 }
 const {frame,view}=decodedView(bytes.subarray(output,outUV+2*c),w,h,n,c,color,rotation,flip);
 try{
  const width=geometry?.pw??sample.displayWidth,height=geometry?.ph??sample.displayHeight;
  if(!frameCanvas||frameCanvas.width!==width||frameCanvas.height!==height){
   frameCanvas=new OffscreenCanvas(width,height);frameContext=frameCanvas.getContext('2d',{alpha:false,willReadFrequently:!!geometry});
  }
  frameContext.imageSmoothingQuality='high';
  const rect=geometry?.rect??{x:0,y:0,width,height};
  frameContext.fillStyle=geometry?.background??'#000';frameContext.fillRect(0,0,width,height);
  view.draw(frameContext,rect.x,rect.y,rect.width,rect.height);
  if(geometry)return {pixels:frameContext.getImageData(0,0,width,height).data.buffer};
  return {image:frameCanvas.transferToImageBitmap(),timestamp:sample.timestamp,duration:sample.duration};
 }finally{view.close();frame.close();}
}
async function handle(d){
 switch(d.type){
  case 'init':{
   outlineDetail=d.detail;
   gpuChecked.clear();
   input=new Input({source:new BlobSource(d.file),formats:d.allowWebm?[MP4,WEBM]:[MP4]});
   track=await input.getPrimaryVideoTrack();
   if(!track||!await track.canDecode())throw Error('このブラウザーでデコードできる動画を選んでください');
   first=await track.getFirstTimestamp();end=await track.computeDuration();
   if(!(end>0&&end<=7200)||track.displayWidth*track.displayHeight>3840*2160)throw Error('動画は2時間・4K以内にしてください');
   const response=await fetch(new URL('./paint-outline.wasm',self.location.href));
   if(!response.ok)throw Error('輪郭補正用WebAssemblyを読み込めません');
   const wasm=await WebAssembly.instantiate(await response.arrayBuffer());
   kernel=wasm.instance.exports;
   try{gpu=OutlineGpu.create();if(!gpu)gpuReason='ハードウェアのWebGL 2を利用できません';}catch(e){gpuReason=e.message;}
   sink=new VideoSampleSink(track);
   return scan();
  }
  case 'sequence':await sequence(d.times);return {};
  case 'next':return readWindow();
  case 'at':await sequence([d.time]);return readWindow();
  case 'render':{
   const frame=await render(d.profile,d.lines,d.geometry);
   if(d.paintGeometry)frame.paintLuma=await sourceSurface(d.paintGeometry);
   return frame;
  }
  case 'timings':return {...timings,backend:gpu?.name||'WASM',lumaBackend:lumaSampler.backend,lumaReason:lumaSampler.reason,fallback:gpuReason,denoiseFallback:gpuDenoiseReason};
  default:throw Error('不明な映像処理');
 }
}
self.onmessage=async({data})=>{
 try{const result=await handle(data);postMessage({result},result.paintLuma?[result.image,result.paintLuma.buffer]:result.image?[result.image]:result.pixels?[result.pixels]:[]);}
 catch(e){postMessage({error:e.message});}
};

