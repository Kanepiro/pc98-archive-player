import {AAConverter,isAA,aaEngine,validateAA} from './aa5.js';
import {shiftGrid} from './tsl-shift-grid.js';
import {shiftEngine,validateShiftState,shiftBrushCounts} from './shift-state.js';
import {paintGrid,paintEngine,validatePaintState,isContourMode} from './paint-format.js';
import {ensureTaslFont} from './tasl-font.js';
import {makePlan,fitRect,densityRamp,TSLWriter,optionsFor,pc98GridFromPixels,pc98SourceDrawRect} from './tsl-converter-core.js';
import {drawTSL} from './tsl.js';
import {makeGlyphAtlas} from './tsl-quality.js';
import {mode4Grid,makeMode4Atlas,mode4Engine,mode4Cell,isMode4Grid} from './tsl-mode4.js';
import {fileIdentity,fingerprint,readCheckpoint,beginCheckpoint,appendCheckpoint} from './tsl-checkpoint.js';

const aborted=()=>new DOMException('変換を中止しました','AbortError');
function check(signal){if(signal?.aborted)throw aborted();}
function mediaEvent(video,event,signal,trigger) {
 return new Promise((resolve,reject)=>{
  check(signal);
  const finish=error=>{clearTimeout(timer);video.removeEventListener(event,ok);video.removeEventListener('error',fail);signal?.removeEventListener('abort',cancel);error?reject(error):resolve();};
  const ok=()=>finish(),fail=()=>finish(Error('この動画をデコードできません。H.264形式のMP4を選んでください。')),cancel=()=>finish(aborted());
  const timer=setTimeout(()=>finish(Error('動画の読み取りがタイムアウトしました')),30000);
  video.addEventListener(event,ok,{once:true});video.addEventListener('error',fail,{once:true});signal?.addEventListener('abort',cancel,{once:true});
  try{trigger?.();}catch(e){finish(e);}
 });
}
export function calibrateRamp(){
 const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});
 return densityRamp(char=>{
  drawTSL(canvas,{width:1,height:1,frames:[char]},0);
  const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
  let sum=0;for(let i=0;i<pixels.length;i+=4)sum+=pixels[i]+pixels[i+1]+pixels[i+2];
  return sum;
 });
}
function convertFrame(worker,pixels,width,height,options,signal) {
 return new Promise((resolve,reject)=>{
  check(signal);
  const finish=(error,frame)=>{clearTimeout(timer);worker.onmessage=null;worker.onerror=null;signal?.removeEventListener('abort',cancel);error?reject(error):resolve(frame);};
  const cancel=()=>finish(aborted()),timer=setTimeout(()=>finish(Error('文字変換がタイムアウトしました')),isContourMode(options.conversionMode)?300000:30000);
  signal?.addEventListener('abort',cancel,{once:true});
  worker.onmessage=({data:d})=>finish(d.error?Error(d.error):null,d);
  worker.onerror=e=>finish(Error(e.message||'文字変換ワーカーの起動に失敗しました'));
  worker.postMessage({pixels:pixels.buffer,width,height,options},options.paintLuma?[pixels.buffer,options.paintLuma.buffer]:[pixels.buffer]);
 });
}
function readQualityState(worker,signal){
 check(signal);
 return new Promise((resolve,reject)=>{
  check(signal);
  const finish=(error,state)=>{
   clearTimeout(timer);worker.onmessage=null;worker.onerror=null;
   signal?.removeEventListener('abort',cancel);
   error?reject(error):resolve(state);
  };
  const cancel=()=>finish(aborted());
  const timer=setTimeout(()=>finish(Error('文字状態の保存がタイムアウトしました')),30000);
  signal?.addEventListener('abort',cancel,{once:true});
  worker.onerror=e=>finish(Error(e.message||'文字状態の保存に失敗しました'));
  worker.onmessage=({data:d})=>finish(d.error?Error(d.error):null,d.state);
  worker.postMessage({type:'snapshot'});
 });
}
export async function convertVideo(file,{signal,onProgress=()=>{},onCheckpointIssue=()=>{},checkpointConfig={},...input}={}) {
 if(['legacy','quality'].includes(input.conversionMode??'legacy'))await ensureTaslFont();
 check(signal);const taskStarted=performance.now();let options=optionsFor({...input,...(isContourMode(input.conversionMode)?{mode4CellSize:input.mode4CellSize??((isAA(input.conversionMode)||input.conversionMode==='shift')?20:60),mode4Cell60:(input.mode4CellSize??((isAA(input.conversionMode)||input.conversionMode==='shift')?20:60))===60}:{})});
 const {fit='contain',positionX=.5,positionY=.5,sourceGrid=false}=input;
 if(!['contain','cover'].includes(fit)||![positionX,positionY].every(x=>Number.isFinite(x)&&x>=0&&x<=1))throw Error('切り抜き設定が不正です');
 if(!file||file.size===0)throw Error('空のファイルです');
 if(file.size>2*1024**3)throw Error('動画ファイルは2GB以下にしてください');
 if(!/\.(mp4|m4v|webm)$/i.test(file.name))throw Error('MP4を選んでください。WebMはこのブラウザーで読み取れる場合に利用できます。');
 const video=document.createElement('video'),url=URL.createObjectURL(file);
 video.muted=true;video.playsInline=true;video.preload='auto';
 let paintSource,worker,vision,timeline=null,frameReader=null,metricsId=null,metricFrames=[];
 const finishInterrupted=()=>{
  if(!metricsId)return;
  const url='/api/metrics/'+metricsId+'/finish';
  metricsId=null;
  // A per-frame report can exceed the keepalive byte budget on page exit.
  fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
   appVersion:'0.3.52',status:'interrupted',framesProcessed:metricFrames.length}),keepalive:true}).catch(()=>{});
 };
 if(input.exactNative)window.addEventListener('pagehide',finishInterrupted);
 try {
  if(input.exactNative)try{const r=await fetch('/api/metrics/start',{method:'POST'});if(r.ok)metricsId=(await r.json()).id;}catch{}
  onProgress({phase:'loading'});
  await mediaEvent(video,'loadeddata',signal,()=>{video.src=url;video.load();});
  if(!video.videoWidth||!video.videoHeight)throw Error('映像トラックがありません');
  if(video.videoWidth*video.videoHeight>3840*2160)throw Error('動画の解像度は4K（約830万画素）以下にしてください');
  // Source-resolution PC-98 mode always derives the grid from actual decoded
  // video metadata, never a size preset or a stale UI value.
  const paint=options.conversionMode==='paint',aa=isAA(options.conversionMode),shift=aa||options.conversionMode==='shift';
  if(paint){
   options=optionsFor({...options,...paintGrid(options.outputWidth||video.videoWidth,options.outputHeight||video.videoHeight,mode4Cell(options))});
   const {PaintSource}=await import('./paint-source.js');
   paintSource=new PaintSource(signal??new AbortController().signal,(stage,done,total)=>onProgress({phase:'loading',done,total}));
   await paintSource.preparePaintSource(file);
  }else if(shift||options.conversionMode==='artisan')options=optionsFor({...options,...(shift?shiftGrid:mode4Grid)(options.outputWidth||video.videoWidth,options.outputHeight||video.videoHeight,mode4Cell(options))});
  else if(sourceGrid){
   const native=pc98GridFromPixels(video.videoWidth,video.videoHeight);
   options=optionsFor({...options,width:native.width,height:native.height,native16:true});
  }
  const plan=makePlan(paintSource?.videoEnd??video.duration,options);
  const canvas=document.createElement('canvas'),sample=options.conversionMode==='artisan'
   ?(plan.width*plan.height<=3000?10:6):options.conversionMode==='quality'?6:4;
  canvas.width=isMode4Grid(options)?plan.width*mode4Cell(options)/2:plan.width*sample;canvas.height=isMode4Grid(options)?plan.height*mode4Cell(options):plan.height*sample;
  const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false});
  if(!ctx)throw Error('作業用メモリが不足しています。他のタブを閉じて再試行してください。');
  const rect=isMode4Grid(options)&&options.outputWidth?fitRect(video.videoWidth,video.videoHeight,options.shiftWidth??canvas.width,options.shiftHeight??canvas.height,1,fit,positionX,positionY):isMode4Grid(options)?{x:Math.floor((canvas.width-video.videoWidth)/2),y:Math.floor((canvas.height-video.videoHeight)/2),width:video.videoWidth,height:video.videoHeight}:sourceGrid?
   pc98SourceDrawRect(video.videoWidth,video.videoHeight,canvas.width,canvas.height,positionX,positionY):
   fitRect(video.videoWidth,video.videoHeight,canvas.width,canvas.height,.5,fit,positionX,positionY);
  if(shift&&options.outputWidth){rect.x+=Math.floor((canvas.width-options.shiftWidth)/2);rect.y+=Math.floor((canvas.height-options.shiftHeight)/2);}
  if(paint&&(rect.width>video.videoWidth||rect.height>video.videoHeight))ctx.imageSmoothingQuality='high';
  const ramp=options.conversionMode==='legacy'?calibrateRamp():undefined;
  let writer=new TSLWriter(plan),checkpoint=null,checkpointEnabled=true,resumeStart=0,saved=0,resumeState=null;
  // Each checkpoint is keyed by the source, content sample, conversion settings and video metadata.
  // The video itself is deliberately NOT persisted.
  try{
   const identity=fileIdentity(file);
   const baseEngineVersion=aa?aaEngine(options.conversionMode):shift?shiftEngine(mode4Cell(options)):paint?paintEngine(mode4Cell(options)):options.conversionMode==='artisan'?mode4Engine(mode4Cell(options)):options.conversionMode==='quality'?(options.native16?48:47):options.conversionMode==='halftone'?(options.native16?2055:2054):(options.native16?43:42);
   const engineVersion=baseEngineVersion+(!isMode4Grid(options)&&sourceGrid?20:0);
   const signature=JSON.stringify([engineVersion,identity,await fingerprint(file),
    [options.mode4ScoreLimit,options.mode4BlurSigma,options.mode4EdgeHigh,options.mode4EdgeLow,options.mode4MinEdge,options.width,options.height,options.fps,options.brightness,options.contrast,options.gamma,options.edge,options.conversionMode,options.native16,sourceGrid,fit,positionX,positionY,...(options.outputWidth?[options.outputWidth,options.outputHeight]:[])],
    [video.videoWidth,video.videoHeight,video.duration,plan.count],!!input.exactNative,!!input.legacyLayout]);
   const previous=await readCheckpoint(signature,aa?options.conversionMode:shift?'shift':paint);
   if(previous){
    try{
     if(aa&&previous.job.done)validateAA(previous.qualityState,options.conversionMode,plan.width/2,plan.height);
     else if(shift&&previous.job.done){
      if(previous.job.engineVersion!==baseEngineVersion)throw Error('モード6の保存形式が異なります');
      validateShiftState(previous.qualityState,mode4Cell(options),plan.width/2,plan.height,shiftBrushCounts[mode4Cell(options)]);
     }
     if(paint&&previous.job.done){
      validatePaintState(previous.qualityState,mode4Cell(options),plan.width/2,plan.height);
      if(previous.job.engineVersion!==baseEngineVersion)throw Error('モード5の保存形式が異なります');
     }
     for(const chunk of previous.chunks)writer.resumeChunk(chunk);
     if(writer.frames!==previous.job.done)throw Error('途中データの画面数が一致しません');
     if(['quality','artisan','paint','shift','aa5','aa5paint'].includes(options.conversionMode)&&writer.frames>0){
      if(!previous.qualityState)throw Error('文字の時間状態が保存されていません');
      resumeState=previous.qualityState;
     }
     checkpoint=previous.job;
     resumeStart=saved=writer.frames;
    }catch(e){
     writer=new TSLWriter(plan);
     onCheckpointIssue(Error('保存データが不完全だったため、最初から変換します'));
    }
   }
   if(!checkpoint){
    check(signal);
    checkpoint={id:crypto.randomUUID(),signature,identity,engineVersion,config:checkpointConfig,
     total:plan.count,width:plan.width,height:plan.height,createdAt:Date.now()};
    await beginCheckpoint(checkpoint);
   }
  }catch(e){checkpointEnabled=false;onCheckpointIssue(e);}
  check(signal);
  if(resumeStart>0)onProgress({phase:'resumed',done:resumeStart,total:plan.count,plan,saved});
  const started=performance.now();
  let pending=[],startIndex=resumeStart,acceleration='CPU';
  if(resumeStart<plan.count){
   worker=new Worker(new URL('./tsl-converter-worker.js',import.meta.url),{type:'module'});
   {
    const atlas=isContourMode(options.conversionMode)
     ?await makeMode4Atlas(mode4Cell(options),options.conversionMode)
     :options.conversionMode==='quality'?makeGlyphAtlas(sample):null;
    await new Promise((resolve,reject)=>{
     check(signal);
     const timeout=setTimeout(()=>finish(Error('文字パレットの準備がタイムアウトしました')),120000);
     const finish=error=>{
      clearTimeout(timeout);worker.onmessage=null;worker.onerror=null;
      signal?.removeEventListener('abort',cancel);
      error?reject(error):resolve();
     };
     const cancel=()=>finish(aborted());
     signal?.addEventListener('abort',cancel,{once:true});
     worker.onerror=e=>finish(Error(e.message||'変換ワーカーを開始できませんでした'));
     worker.onmessage=({data:d})=>finish(d.error?Error(d.error):null);
     worker.postMessage({type:'init',atlas,sample,mode4CellSize:mode4Cell(options)||60,state:resumeState,width:plan.width,height:plan.height,mode:options.conversionMode,
      exactNative:input.exactNative===true,legacyLayout:input.legacyLayout===true});
    });
   }

  }
  // Only overlap frames when the timestamp-checked reader owns the surfaces.
  // Use serial HTMLVideo seeks when WebCodecs cannot decode the source.
  if(paint&&resumeStart<plan.count){
   frameReader=await paintSource.reader(plan.steps.slice(resumeStart).map(step=>step.time),{
    pw:canvas.width,ph:canvas.height,rect,cell:mode4Cell(options),smoothing:ctx.imageSmoothingQuality
   });
  }else if((shift||options.conversionMode==='artisan')&&resumeStart<plan.count){
   const {createVideoFrameReader}=await import('./video-frame-reader.js');
   frameReader=await createVideoFrameReader(file,
    plan.steps.slice(resumeStart).map(s=>s.time),{signal});
  }
  if(!isContourMode(options.conversionMode)&&resumeStart<plan.count){
   if(typeof VideoDecoder!=='undefined'&&input.directDecode!==false){
    try{
     const {createVideoFrameReader}=await import('./video-frame-reader.js');
     frameReader=await createVideoFrameReader(file,plan.steps.slice(resumeStart).map(s=>s.time),{signal});
    }catch(e){check(signal);}
   }
   if(!frameReader)
   try{
    const {createSeekTimeline}=await import('./video-frame-reader.js');
    timeline=await createSeekTimeline(file);
   }catch{} // Retain HTML-only decoding when the container lacks a usable index.
  }
  const readAhead=()=>{const start=performance.now();return frameReader.read().then(frame=>({frame,decodeMs:performance.now()-start}),error=>({error}));};
  let nextRead=frameReader&&resumeStart<plan.count?readAhead():null;
  // One captured frame may overlap the previous worker/GPU conversion.
  // The same video surface, canvas, pixels and frame order are retained.
  const captureFrame=async i=>{
   check(signal);
   const time=Math.min(plan.steps[i].time,Math.max(0,video.duration-.001));
   let sourceFrame=video,decodedFrame=null,decodeMs=0;const decodeWaitStart=performance.now();
   if(frameReader){
    const decoded=await nextRead;
    if(decoded.error){
     if(decoded.error.name==='AbortError'||isMode4Grid(options))throw decoded.error;
     await frameReader.close();frameReader=null;capturePipeline=false;
     try{const {createSeekTimeline}=await import('./video-frame-reader.js');timeline=await createSeekTimeline(file);}catch{}
     await mediaEvent(video,'seeked',signal,()=>{video.currentTime=time;});
    }else{decodedFrame=decoded.frame;decodeMs=decoded.decodeMs;sourceFrame=decodedFrame.image;}
   }
   else if(i>0||time!==video.currentTime){
    let interval=null;
    if(timeline){
     try{interval=await timeline.at(time);}catch{timeline.close();timeline=null;}
    }
    const seekTime=Math.min(interval?.seek??time,video.duration-.000001);
    await mediaEvent(video,'seeked',signal,()=>{video.currentTime=seekTime;});
    if(interval&&typeof VideoFrame!=='undefined'){
     // seeked can precede the decoded surface being presented. Use the
     // indexed PTS to distinguish a delayed surface from repeated VFR frames.
     const expected=Math.round(interval.timestamp*1e6);
     for(let attempt=0;;attempt++){
      check(signal);
      let presented;
      try{presented=new VideoFrame(video);}catch{break;}
      const valid=Math.abs(presented.timestamp-expected)<=1;
      presented.close();
      if(valid)break;
      if(attempt===100)throw Error('指定時刻の動画フレームを読み取れませんでした（'+time.toFixed(3)+'秒）');
      await new Promise(resolve=>setTimeout(resolve,10));
     }
    }
   }
   check(signal);
   const decodeWaitMs=performance.now()-decodeWaitStart,captureStart=performance.now();
   const detections=await vision?.detect(sourceFrame,rect,canvas.width,canvas.height,time)||[];
   // Recognition affects importance, never the user-selected framing.
   const frameRect=rect,semantic=detections;
   if(frameRect.x>0||frameRect.y>0||frameRect.x+frameRect.width<canvas.width||frameRect.y+frameRect.height<canvas.height){ctx.fillStyle=isMode4Grid(options)?'#fff':'#000';ctx.fillRect(0,0,canvas.width,canvas.height);}
   if(decodedFrame?.draw)decodedFrame.draw(ctx,frameRect.x,frameRect.y,frameRect.width,frameRect.height);
   else ctx.drawImage(sourceFrame,frameRect.x,frameRect.y,frameRect.width,frameRect.height);
   const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
   decodedFrame?.close?.();
   const captureMs=performance.now()-captureStart;
   if(frameReader&&i+1<plan.count)nextRead=readAhead();
   return {pixels,semantic,time,paintLuma:decodedFrame?.paintLuma,paintScene:decodedFrame?.sceneId,decodedSecond:decodedFrame?.timestamp??null,decodeMs,decodeWaitMs,captureMs,
    visionMetric:vision?{backend:vision.backend||'MediaPipe CPU',timing:vision.timing}:null};
  };
  // Only CanvasSink-owned frames may overlap conversion. HTMLVideo seeks stay
  // serial: overlap exposed a stale frame at 90 s in the 120 s parity test.
  let capturePipeline=!!frameReader&&input.capturePipeline!==false;
  const prefetch=i=>captureFrame(i).then(value=>({value}),error=>({error}));
  let captured=null;
  for(let i=resumeStart;i<plan.count;i++){
   check(signal);
   const ready=captured?await captured:{value:await captureFrame(i)};
   if(ready.error)throw ready.error;
   const {pixels,semantic,time,decodedSecond,decodeMs,decodeWaitMs,captureMs,visionMetric}=ready.value;
   // This canvas has alpha:false, so its alpha channel is exactly 255.
   const converting=convertFrame(worker,pixels,plan.width,plan.height,{...options,...(paint?{paintLuma:ready.value.paintLuma,paintScene:ready.value.paintScene}:shift?{shiftScene:ready.value.paintScene}:{}),ramp,sample,semantic,mode4Opaque:true},signal);
   captured=capturePipeline&&i+1<plan.count?prefetch(i+1):null;
   const converted=await converting;
   converted.perf??={};Object.assign(converted.perf,{workerMs:converted.workerMs,decodeMs,decodeWaitMs,captureMs,capturePipeline});
   acceleration=converted.acceleration||'CPU';
   if(metricsId)metricFrames.push({frame:i,sourceSecond:time,decodedSecond,backend:acceleration,perf:converted.perf,
    gpu:converted.adapterInfo,fallbackReason:converted.gpuReason,vision:vision?{backend:vision.backend||'MediaPipe CPU',timing:vision.timing}:null});
   pending.push(writer.append(converted.frame,converted.offsets));
   // Commit small batches atomically; at most 15 latest frames are lost on an abrupt close.
   if(pending.length>=16||i===plan.count-1){
    if(checkpointEnabled){
     try{
      const state=['quality','artisan','paint','shift','aa5','aa5paint'].includes(options.conversionMode)?await readQualityState(worker,signal):null;
      await appendCheckpoint(checkpoint,startIndex,pending,state);
      saved=i+1;
     }catch(e){
      if(e.name==='AbortError')throw e;
      checkpointEnabled=false;onCheckpointIssue(e);
     }
    }
    startIndex=i+1;pending=[];
   }
   const elapsed=(performance.now()-started)/1000,processed=i+1-resumeStart;
   onProgress({phase:'converting',done:i+1,total:plan.count,seconds:time,elapsed,
    remaining:elapsed/processed*(plan.count-i-1),plan,saved,acceleration,
    visionBackend:vision?(vision.backend||'MediaPipe CPU'):'利用不可',audit:converted.audit,perf:converted.perf,adapterInfo:converted.adapterInfo,gpuReason:converted.gpuReason});
  }
  check(signal);
  const blob=writer.finish();
  const paintTimings=paintSource?await paintSource.finish():undefined;
  let metricsUrl=null;
  if(metricsId)try{
   const r=await fetch('/api/metrics/'+metricsId+'/finish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    appVersion:'0.3.52',source:{name:file.name,bytes:file.size,width:video.videoWidth,height:video.videoHeight,duration:video.duration},
    settings:options,plan,resumedFrom:resumeStart,totalConversionSeconds:(performance.now()-taskStarted)/1000,frames:metricFrames,status:'completed'})});
   if(r.ok){metricsUrl=(await r.json()).url;metricsId=null;}
  }catch{}
  return {blob,plan,ramp,...(paintTimings?{paintTimings}:{}),metricsUrl,source:{width:video.videoWidth,height:video.videoHeight,duration:video.duration},elapsed:(performance.now()-started)/1000};
 } finally {
  window.removeEventListener('pagehide',finishInterrupted);
  finishInterrupted();
  paintSource?.close();worker?.terminate();vision?.close();timeline?.close();await frameReader?.close();video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
}
