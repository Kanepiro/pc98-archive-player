const mean = a => a.reduce((s,v)=>s+v,0)/a.length;

// Only two consecutive thumbnails and compact per-frame measurements survive the scan.
export function describe(pixels,w,h){
 const hist=new Uint32Array(64),colors=new Uint32Array(64),gray=new Uint8Array(w*h);
 let sum=0,redDifference=0,blueDifference=0,chroma=0,detail=0,background=0,backgroundCount=0;
 for(let i=0;i<gray.length;i++){
  const r=pixels[4*i],g=pixels[4*i+1],b=pixels[4*i+2];
  const value=(54*r+183*g+19*b+128)>>8;
  gray[i]=value;hist[value>>2]++;colors[(r>>6)*16+(g>>6)*4+(b>>6)]++;sum+=value;
  redDifference+=r-value;blueDifference+=b-value;
  chroma+=Math.max(r,g,b)-Math.min(r,g,b);
  const x=i%w,y=Math.floor(i/w);
  if(x&&y){
   const grad=Math.abs(value-gray[i-1])+Math.abs(value-gray[i-w]);
   detail+=grad;
   if(x<w*.2||x>w*.8||y<h*.15||y>h*.85){background+=grad;backgroundCount++;}
  }
 }
 function percentile(q){let n=0;for(let k=0;k<64;k++){n+=hist[k];if(n>=q*gray.length)return (4*k+1.5)/255;}return 1;}
 return {gray,hist,colors,red:redDifference/(gray.length*255),blue:blueDifference/(gray.length*255),mean:sum/(gray.length*255),low:percentile(.1),high:percentile(.9),
  chroma:chroma/(gray.length*255),detail:detail/(gray.length*255),background:background/Math.max(1,backgroundCount*255)};
}
function difference(a,b){
 const count=a.gray.length,shift=(a.mean-b.mean)*255;
 let centered=0,hist=0,color=0;
 for(let i=0;i<count;i++)centered+=Math.abs(a.gray[i]-b.gray[i]-shift);
 for(let i=0;i<64;i++){hist+=Math.abs(a.hist[i]-b.hist[i]);color+=Math.abs(a.colors[i]-b.colors[i]);}
 return {tint:Math.abs(a.red-b.red)+Math.abs(a.blue-b.blue),shape:centered/(count*255),hist:hist/(2*count),color:color/(2*count),light:Math.abs(shift)/255};
}
export class SceneScan{
 constructor(){this.frames=[];this.boundaries=new Set([0]);this.previous=null;this.before=null;this.motion=0;this.transition=null;}
 add(frame,time,duration){
  const index=this.frames.length;
  let change=0;
  if(this.previous){
   const d=difference(frame,this.previous);
   change=d.shape+.3*d.color+.22*d.light;
   const cut=(d.shape>.062&&(d.hist>.20||d.color>.20)&&change>Math.max(.105,this.motion*1.65))
    ||(d.shape>.15&&change>this.motion*1.85)||(d.color>.52&&d.shape>.018)
    ||(d.light>.25&&d.hist>.60)||(d.shape<.012&&d.color>.80);
   if(cut){this.boundaries.add(index);this.transition=null;}
   // A one-frame global exposure pulse that returns to the same structure.
   // A structurally different insert is retained even when A and C match.
   if(this.before&&this.boundaries.has(index-1)&&this.boundaries.has(index)){
    const back=difference(frame,this.before);
    if(back.shape<.035&&back.color<.19&&d.light>.16&&d.shape<.085&&d.tint<.065){
     this.boundaries.delete(index-1);this.boundaries.delete(index);
    }
   }
   if(!cut){
    if(!this.transition)this.transition={base:this.previous,start:index-1};
    const age=index-this.transition.start,drift=difference(frame,this.transition.base);
    if(age>=4&&age<=32&&drift.color>.43&&drift.hist>.38&&drift.shape>.055){
     this.boundaries.add(Math.floor((index+this.transition.start)/2));this.transition=null;
    }else if(age>32||change<.013)this.transition=null;
   }
   this.motion=.8*this.motion+.2*Math.min(change,.30);
  }
  const {mean,low,high,chroma,detail,background}=frame;
  this.frames.push({time,duration,mean,low,high,chroma,detail,background,change});
  this.before=this.previous;this.previous=frame;
 }
 finish(){
  const frames=this.frames;if(!frames.length)throw Error('表示フレームがありません');
  const starts=[...this.boundaries].sort((a,b)=>a-b);
  return starts.map((first,id)=>{
   const last=(starts[id+1]??frames.length)-1;
   const samples=new Set([first,Math.floor((first+last)/2),last]);
   let peak=first,dark=first,bright=first;
   for(let i=first+1;i<=last;i++){
    if(frames[i].change>frames[peak].change||peak===first)peak=i;
    if(frames[i].mean<frames[dark].mean)dark=i;
    if(frames[i].mean>frames[bright].mean)bright=i;
   }
   if(peak>first&&frames[peak].change>.09){samples.add(peak-1);samples.add(peak);}
   if(frames[bright].mean-frames[dark].mean>.15){samples.add(dark);samples.add(bright);}
   const reps=[...samples].sort((a,b)=>a-b);
   const stats=Object.fromEntries(['mean','low','high','chroma','detail','background'].map(key=>[key,mean(reps.map(i=>frames[i][key]))]));
   return {id:id+1,first,last,start:frames[first].time,end:frames[last].time+frames[last].duration,stats,
    indices:reps,times:reps.map(i=>frames[i].time+Math.min(.0001,frames[i].duration/2))};
  });
 }
}
export const neutral={name:'無補正',gamma:1,contrast:1,local:0,smooth:0,chroma:0};
export function cutAt(cuts,t){
 let lo=0,hi=cuts.length;
 while(lo+1<hi){const mid=(lo+hi)>>1;if(cuts[mid].start<=t+1e-7)lo=mid;else hi=mid;}
 return cuts[lo];
}

