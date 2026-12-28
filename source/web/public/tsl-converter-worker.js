import {AAConverter,isAA,aaEngine,validateAA} from './aa5.js';
import {isContourMode} from './paint-format.js';
import {rgbaToASCII} from './tsl-converter-core.js';
import {QualityConverter} from './tsl-quality.js';
import {createMode4Converter,isMode4Grid} from './tsl-mode4.js';
import {rgbaToHalftone} from './tsl-halftone.js';
import {GpuToneConverter} from './tsl-tone-webgpu.js';
let quality=null,tones=null,gpuUnavailableReason='';
self.onmessage=async({data:d})=>{
 try{
  if(d.type==='init'){
   if(d.mode==='legacy'||d.mode==='halftone'){
    try{tones=await GpuToneConverter.create(d.mode,d.sample,d.width,d.height);}
    catch(e){tones=null;gpuUnavailableReason=String(e);}
   }else{
    quality=isContourMode(d.mode)?createMode4Converter(d.atlas,d.mode4CellSize??60,d.mode):new QualityConverter(d.atlas,d.sample);
    quality.restore(d.state);
    if(d.mode==='shift')quality.enableAcceleration();
    else if(!isContourMode(d.mode))await quality.enableWebGPU(d.width,d.height);
   }
   self.postMessage({ready:true,gpuAvailable:!!quality?.gpuMatcher||!!tones});return;
  }
  if(d.type==='snapshot'){
   if(!quality)throw Error('モード3が初期化されていません');
   self.postMessage({state:quality.snapshot()});return;
  }
  const pixels=new Uint8ClampedArray(d.pixels);
  const t0=performance.now();let frame,acceleration='CPU';
  if(['artisan','quality','paint','shift','aa5','aa5paint'].includes(d.options.conversionMode)){
   frame=await quality.convertAccelerated(pixels,d.width,d.height,d.options);
   acceleration=quality.acceleration;
  }else{
   if(tones){
    try{
     frame=await tones.convert(pixels,d.options);
     acceleration=tones.acceleration;
    }catch{tones.dispose();tones=null;}
   }
   if(frame===undefined)frame=d.options.conversionMode==='halftone'
    ?rgbaToHalftone(pixels,d.width,d.height,d.options)
    :rgbaToASCII(pixels,d.width,d.height,d.options);
  }
  self.postMessage({workerMs:performance.now()-t0,frame,offsets:isMode4Grid(d.options)?quality?.lastOffsets:null,acceleration,audit:quality?.lastAudit||null,
   perf:isContourMode(d.options.conversionMode)?quality.lastPerf:null,
   adapterInfo:quality?.gpuMatcher?.adapterInfo||tones?.adapterInfo||null,
   gpuReason:quality?.gpuError||gpuUnavailableReason||''});
 }catch(e){self.postMessage({error:e.message});}
};
