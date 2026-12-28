import {parseTSLBytes} from './tsl.js';
import {assertTaslGlyphs} from './tasl-font.js';
import {checkTslBytes} from './tsl-limits.js';

self.onmessage=async({data:file})=>{
 let previous=-1;
 function report(stage,percent){
  const value=Math.floor(percent);
  if(value<=previous)return;
  previous=value;
  self.postMessage({stage,value});
 }
 try{
  checkTslBytes(file.size);
  const bytes=new Uint8Array(file.size);
  const block=2*1024*1024;
  for(let start=0;start<file.size;start+=block){
   const part=await file.slice(start,start+block).arrayBuffer();
   if(part.byteLength!==Math.min(block,file.size-start))throw Error('TSLファイルを最後まで読み取れません');
   bytes.set(new Uint8Array(part),start);
   report('読み込み',25*(start+part.byteLength)/file.size);
  }
  const data=parseTSLBytes(bytes,report);
  const offsets=data.mode4Offsets;
  // Bound the size of each structured clone. Transfer offset buffers once.
  const frames=data.frames;
  for(let i=0;i<frames.length;i++){
   assertTaslGlyphs(frames[i]);
   report('字形の検証',75+20*(i+1)/frames.length);
  }
  for(let i=0;i<frames.length;i+=64){
   const positions=offsets?.slice(i,i+64);
   self.postMessage({frames:frames.slice(i,i+64),positions},positions?.map(v=>v.buffer)??[]);
   report('表示準備',95+4*Math.min(i+64,frames.length)/frames.length);
  }
  delete data.frames;
  delete data.mode4Offsets;
  self.postMessage({data,bytes:bytes.buffer},[bytes.buffer]);
 }catch(e){self.postMessage({error:e.message||String(e)});}
};
