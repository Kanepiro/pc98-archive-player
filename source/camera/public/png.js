import { renderShot } from './still.js';

// One conversion at a time. A new heavy atlas replaces the previous worker
// so switching cell sizes cannot accumulate all atlas/heap allocations.
let tail=Promise.resolve(), worker, atlasKey;
export function warmPng(){
 if(!worker&&globalThis.Worker&&globalThis.OffscreenCanvas){
  try{worker=new Worker(new URL('./png-compiled.js',import.meta.url),{type:'module'});}catch{}
 }
}
function dispose(){worker?.terminate();worker=undefined;}
async function encode(shot, onStage) {
  onStage?.('converting');
  if (globalThis.Worker && globalThis.OffscreenCanvas) {
    const key=['artisan','paint'].includes(shot.mode) ? shot.mode+shot.size : '';
    if (key && atlasKey && key!==atlasKey) dispose();
    if (key) atlasKey=key;
    try {
      worker ??= new Worker(new URL('./png-compiled.js',import.meta.url),{type:'module'});
      return await new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>{
          if(data.stage==='encoding') onStage?.('encoding');
          else if(data.blob) resolve(data.blob);
          else reject(Error(data.error));
        };
        worker.onerror=e=>reject(Error(e.message));
        worker.postMessage(shot);
      });
    } catch {dispose();}
  }
  // Cloning keeps the original uncorrected input available for a save retry.
  const canvas=await renderShot(structuredClone(shot));
  onStage?.('encoding');
  try {
    if(canvas.convertToBlob) return await canvas.convertToBlob({type:'image/png'});
    return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNGの生成に失敗しました'))));
  } finally {canvas.width=canvas.height=1;}
}
export function pngBlob(shot, onStage) {
  const work=tail.then(()=>encode(shot, onStage)).then(blob=>shot.mode?withInfo(blob,shot):blob);
  tail=work.catch(()=>{});
  return work;
}
// Standard ancillary PNG tEXt chunk. Browsers still display an ordinary PNG.
async function withInfo(blob,{mode,size,requested,exposure}) {
  const bytes=new TextEncoder().encode('TASL\0'+JSON.stringify({mode,size,requested,exposure,modeNumber:['legacy', 'halftone', 'quality', 'artisan', 'paint', 'shift', 'aa5', 'aa5paint'].indexOf(mode)+1,version:'0.3.54-rc1'}));
  const chunk=new Uint8Array(12+bytes.length), view=new DataView(chunk.buffer);
  view.setUint32(0,bytes.length);chunk.set([116,69,88,116],4);chunk.set(bytes,8);
  let crc=-1;
  for(const b of chunk.subarray(4,-4)){
    crc^=b; for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  view.setUint32(chunk.length-4,~crc);
  return new Blob([blob.slice(0,33),chunk,blob.slice(33)],{type:'image/png'});
}
