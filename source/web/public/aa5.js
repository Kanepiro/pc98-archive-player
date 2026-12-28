import {SurfacePaintConverter} from './paint-converter.js';
import {validatePaintState} from './paint-format.js';
export const isAA=mode=>mode==='aa5'||mode==='aa5paint';
export const aaEngine=mode=>mode==='aa5'?71020:81020;
let modulePromise;
async function load(){
 const source=globalThis.TASL_WASM || await fetch(new URL('./aa5.wasm',import.meta.url)).then(r=>{if(!r.ok)throw Error('5px輪郭処理の読み込みに失敗しました');return r.arrayBuffer()});
 return globalThis.TASL_WASM?new WebAssembly.Module(source):WebAssembly.compile(source);
}
export function validateAA(s,mode,cols,rows){
 if(!s||s.engine!==aaEngine(mode)||s.cols!==cols||s.rows!==rows||!(s.ids instanceof Uint8Array)||s.ids.length!==cols*rows||s.ids.some(i=>i>126))throw Error('5px輪郭の途中データが不正です');
 if(mode==='aa5paint')validatePaintState(s.paint,20,cols,rows);
}
class Lines{
 constructor(atlas){this.atlas=atlas;this.acceleration='CPU・5px AA';}
 async init(cols,rows){
  const stub=()=>8, mod=await(modulePromise??=load().catch(e=>{modulePromise=null;throw e}));
  const {exports:k}=new WebAssembly.Instance(mod,{wasi_snapshot_preview1:{fd_write:stub,fd_close:stub,fd_seek:stub,poll_oneoff:stub}});
  k._initialize();this.k=k;
  new Uint8Array(k.memory.buffer,k.atlas(),15600).set(this.atlas);
  this.ptr=k.setup(cols*20,rows*20);
  if(!this.ptr)throw Error('画像が大きすぎます。解像度を下げてください。');
  const a=new Int32Array(k.memory.buffer,k.chars(),126*3);
  this.brushes=Array.from({length:126},(_,i)=>[String.fromCharCode(a[3*i]),60+a[3*i+1],60+a[3*i+2]]);
  this.brushes.push(['　',60,60]);
  this.cols=cols;this.rows=rows;
 }
 async convertAccelerated(pixels,width,rows,options={}){
  const cols=width/2,n=cols*rows,t=performance.now();
  if(!Number.isInteger(cols)||pixels.length!==1600*n)throw Error('5px輪郭の寸法が一致しません');
  if(!this.k||cols!==this.cols||rows!==this.rows)await this.init(cols,rows);
  const k=this.k, input=new Uint8Array(k.memory.buffer,this.ptr,pixels.length);
  if(this.ids)new Uint8Array(k.memory.buffer,k.state(),n).set(this.ids);
  else new Uint8Array(k.memory.buffer,k.state(),n).fill(126);
  const {brightness:b=0,contrast:c=1,gamma:g=1}=options;
  if(b===0&&c===1&&g===1)input.set(pixels);
  else{
   const lut=Uint8Array.from({length:256},(_,i)=>Math.round(255*Math.pow(Math.min(1,Math.max(0,((i-127.5)*c+127.5+b*2.55)/255)),g)));
   for(let i=0;i<input.length;i++)input[i]=lut[pixels[i]];
  }
  const t1=performance.now();
  const changed=k.different();if(changed)k.detect();
  const t2=performance.now();if(changed)k.clean();const t3=performance.now();k.match();
  const ids=this.ids=new Uint8Array(k.memory.buffer,k.state(),n).slice(),pos=this.lastOffsets=new Uint8Array(n*2);
  let frame='';
  for(let i=0;i<n;i++){
   const [ch,x,y]=this.brushes[ids[i]];frame+=ch;pos[2*i]=x;pos[2*i+1]=y;
   if((i+1)%cols===0)frame+='\r\n';
  }
  this.lastPerf={prepareMs:t1-t,edgeMs:t2-t1,cleanMs:t3-t2,matchMs:performance.now()-t3,totalMs:performance.now()-t};
  return frame;
 }
}
// The contour and Mode 5 tone histories are checkpointed independently.
export class AAConverter{
 constructor(atlas,mode){
  this.mode=mode;this.lines=new Lines(atlas);
  this.convert=mode==='aa5'?this.lines:new SurfacePaintConverter(this.lines,20);
 }
 get acceleration(){return this.convert.acceleration;}
 get lastOffsets(){return this.lines.lastOffsets;}
 get lastPerf(){return this.convert.lastPerf;}
 snapshot(){return {engine:aaEngine(this.mode),cols:this.lines.cols,rows:this.lines.rows,ids:this.lines.ids,paint:this.convert.snapshot?.()};}
 restore(s){
  if(s)validateAA(s,this.mode,s.cols,s.rows);
  this.lines.ids=s?.ids;this.convert.restore?.(s?.paint??null);
 }
 convertAccelerated(...args){return this.convert.convertAccelerated(...args);}
}
