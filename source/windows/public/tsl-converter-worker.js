import {AAConverter,isAA,aaEngine,validateAA} from './aa5.js';
import {SurfaceGPU} from './shift-native-gpu.js';
import {isContourMode} from './paint-format.js';
import {rgbaToASCII} from './tsl-converter-core.js';
import {QualityConverter} from './tsl-quality.js';
import {createMode4Converter,isMode4Grid} from './tsl-mode4.js';
import {rgbaToHalftone} from './tsl-halftone.js';
import {NativeModeConverter} from './tsl-native-modes.js';
let quality=null,tones=null,gpuUnavailableReason='';
self.onmessage=async({data:d})=>{
 try{
  if(d.type==='init'){
   if(d.mode==='legacy'||d.mode==='halftone'){
    tones=null;gpuUnavailableReason='';
    try{tones=await NativeModeConverter.create(d.mode==='legacy'?1:2,d.sample,d.width,d.height);}catch(e){gpuUnavailableReason=String(e);}
   }else{
    quality=isContourMode(d.mode)?createMode4Converter(d.atlas,d.mode4CellSize??60,d.mode):new QualityConverter(d.atlas,d.sample);
    quality.restore(d.state);
    // PC Boost: real Windows DirectCompute D3D11, NOT WebGPU.
    // Fall back to exact C++ CPU when the native GPU is unavailable.
    if(d.mode==='shift')quality.enableAcceleration(new SurfaceGPU());
    else if(d.mode==='artisan')
     await quality.enableNativeGPU(d.width,d.height);
    else if(d.mode!=='paint'&&!isAA(d.mode))await quality.enableNativeGPU(d.width,d.height);
    if(d.mode==='artisan'&&d.exactNative&&d.legacyLayout){quality.fullGpuLayout=null;quality.nativeContour=null;}
   }
   self.postMessage({ready:true,gpuAvailable:!!quality?.native||!!quality?.nativeMode||!!quality?.gpuMatcher||!!tones});return;
  }
  if(d.type==='snapshot'){
   if(!quality)throw Error('モード3が初期化されていません');
   self.postMessage({state:await quality.snapshot()});return;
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
    }catch(e){gpuUnavailableReason=String(e);tones.dispose();tones=null;}
   }
   if(frame===undefined)frame=d.options.conversionMode==='halftone'
    ?rgbaToHalftone(pixels,d.width,d.height,d.options)
    :rgbaToASCII(pixels,d.width,d.height,d.options);
  }
  self.postMessage({workerMs:performance.now()-t0,frame,offsets:isMode4Grid(d.options)?quality?.lastOffsets:null,acceleration,audit:quality?.lastAudit||null,
   perf:quality?.lastPerf||tones?.lastPerf||null,
   adapterInfo:quality?.nativeGpuInfo||quality?.gpuMatcher?.adapterInfo||tones?.adapterInfo||null,
   gpuReason:quality?.gpuError||gpuUnavailableReason||''});
 }catch(e){self.postMessage({error:e.message});}
};
