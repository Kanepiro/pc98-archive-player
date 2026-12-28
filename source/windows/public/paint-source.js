import {cutAt,neutral} from './paint-scenes.js';
import {outlineSettings} from './paint-outline-gpu.js';

export class PaintSource {
 constructor(signal,progress){
  this.signal=signal;this.progress=progress;
  this.worker=new Worker(new URL('./paint-filter-worker.js',import.meta.url),{type:'module'});
 }
 close(){this.worker.terminate();}
 call(data){
  const {worker,signal}=this;signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
   const finish=(error,result)=>{
    worker.onmessage=worker.onerror=null;signal.removeEventListener('abort',cancel);
    error?reject(error):resolve(result);
   };
   const cancel=()=>{worker.terminate();finish(signal.reason);};
   signal.addEventListener('abort',cancel,{once:true});
   worker.onmessage=({data:d})=>{
    if('progress' in d){this.progress('場面を解析中',d.progress,d.total,'秒',d.frames+' フレーム');return;}
    finish(d.error?Error(d.error):null,d.result);
   };
   worker.onerror=e=>finish(Error(e.message||'映像処理ワーカーを開始できません'));
   worker.postMessage(data);
  });
 }
 async readImageAt(time){
  const {time:pts}=await this.call({type:'at',time});
  return (await this.call({type:'render',profile:cutAt(this.cuts,pts).profile??neutral})).image;
 }
 async preparePaintSource(file){
  const info=await this.call({type:'init',file,allowWebm:true,detail:outlineSettings.detail});
  this.cuts=info.cuts;this.width=info.width;this.height=info.height;this.videoStart=Math.max(0,info.first);this.videoEnd=info.duration;
 }
 async reader(times,paintGeometry=null){
  let visible=0;
  while(visible+1<times.length&&times[visible+1]<=this.videoStart)visible++;
  await this.call({type:'sequence',times:times.slice(visible)});
  let index=0,blank;
  return {read:async()=>{
   if(index++<visible){
    if(!blank){blank=new OffscreenCanvas(this.width,this.height);const c=blank.getContext('2d',{alpha:false});c.fillRect(0,0,this.width,this.height);}
    return {image:blank,timestamp:times[index-1]};
   }
   const {time}=await this.call({type:'next'});
   const cut=cutAt(this.cuts,time);
   const frame=await this.call({type:'render',profile:cut.profile??neutral,paintGeometry});
   return {...frame,sceneId:cut.id,close:()=>frame.image.close()};
  },close:async()=>{}};
 }
 async finish(){return {kernelMilliseconds:await this.call({type:'timings'})};}
}

