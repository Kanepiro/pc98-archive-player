import {SHIFT} from './shift-profiles.js';
import {LumaSampler,sampleLuma} from './paint-luma.js';

import {DOT_FILL} from './paint-dot-fill.js';
import {analyzeSurface,dot,motionPrior,surfaceTone} from './paint-surface.js';
import {shiftEngine,validateShiftState} from './shift-state.js';
const KEEP=6, shortCount=12;
function coarse(a){
 const v=new Float32Array(16);
 for(let y=0;y<8;y++)for(let x=0;x<8;x++)v[(y>>1)*4+(x>>1)]+=a[y*8+x];
 const norm=Math.sqrt(dot(v,v))||1;for(let i=0;i<16;i++)v[i]/=norm;
 return v;
}
function axis(mask){
 let n=0,x=0,y=0,xx=0,yy=0,xy=0;
 for(let i=0;i<64;i++){const v=mask[i],u=i%8,w=i>>3;n+=v;x+=v*u;y+=v*w;xx+=v*u*u;yy+=v*w*w;xy+=v*u*w;}
 if(!n)return [0,0];
 const a=xx-x*x/n,b=yy-y*y/n,c=2*(xy-x*y/n),scale=Math.max(1,a+b);
 return [(a-b)/scale,c/scale];
}
// Encode contact at each edge as a bit mask of eight possible crossings.
function contacts(a,threshold){
 const sides=[0,0,0,0];
 for(let i=0;i<8;i++){
  if(Math.max(a[8*i],a[8*i+1]*.55)>threshold)sides[0]|=1<<i;
  if(Math.max(a[8*i+7],a[8*i+6]*.55)>threshold)sides[1]|=1<<i;
  if(Math.max(a[i],a[8+i]*.55)>threshold)sides[2]|=1<<i;
  if(Math.max(a[56+i],a[48+i]*.55)>threshold)sides[3]|=1<<i;
 }
 return sides;
}
function makeBrushes(masks,cell){
 const blank={char:'　',dx:0,dy:0,id:0,side:[0,0,0,0]},all=[blank],flat={};
 const profile=SHIFT.profiles[cell];
 if(!profile||masks.length!==39*cell*cell)throw Error('モード6の字形寸法が一致しません');
 const {bounds,step}=profile;
 const shift=step*Math.max(1,Math.round(cell/(6*step)));
 for(let g=0;g<bounds.length;g++){
  const char=SHIFT.chars[g];
  const [l,t,r,b]=bounds[g];
  const placements=[[0,0],[-shift,0],[shift,0],[0,-shift],[0,shift]];
  if('─－￣＿ー│｜／＼ノ'.includes(char)){
   for(let v=step;v<cell&&v<=60;v+=step)for(const sign of [-1,1]){
    if(v!==shift)placements.push([sign*v,0],[0,sign*v]);
   }
  }
  for(const [dx,dy] of placements){
   if(l+dx<0||t+dy<0||r+dx>cell||b+dy>cell)continue;
   const mask=new Float32Array(64);
   for(let y=t;y<b;y++)for(let x=l;x<r;x++)
    mask[Math.floor((y+dy)*8/cell)*8+Math.floor((x+dx)*8/cell)]+=masks[g*cell*cell+y*cell+x];
   const peak=Math.max(...mask);if(!peak)continue;
   for(let i=0;i<64;i++)mask[i]/=peak;
   const complexity='─－￣＿ー│／＼｜ノし（）く⌒∩'.includes(char)?0:'┘└┌┐∧∨ヽつ∪'.includes(char)?.025:.10;
   const brush={id:all.length,char,dx,dy,mask,complexity,axis:axis(mask),small:coarse(mask),side:contacts(mask,.22),norm:Math.sqrt(dot(mask,mask))};
   all.push(brush);if(!dx&&!dy)flat[char]=brush;
  }
 }
 return {all,flat};
}
function bestFew(list,entry,limit){
 if(list.length===limit&&entry.cost>=list[limit-1].cost)return;
 let i=list.length;while(i&&list[i-1].cost>entry.cost)i--;
 list.splice(i,0,entry);if(list.length>limit)list.pop();
}
// Four quadrants may move by one sample while scoring. An improvement must
// pay for displacement; the unwarped shape still contributes most of the score.
function fit(t,g){
 let exact=0,gain=0;
 for(let by=0;by<8;by+=4)for(let bx=0;bx<8;bx+=4){
  let center=0,up=0,down=0,left=0,right=0;
  for(let y=by;y<by+4;y++)for(let x=bx;x<bx+4;x++){
   const i=y*8+x,v=g.mask[i];center+=v*t.tile[i];
   if(y)up+=v*t.tile[i-8];if(y<7)down+=v*t.tile[i+8];
   if(x)left+=v*t.tile[i-1];if(x<7)right+=v*t.tile[i+1];
  }
  exact+=center;gain+=Math.max(0,Math.max(up,down,left,right)-center-.32);
 }
 return 1-(exact+.38*gain)/(t.norm*g.norm);
}
function candidates(t,shade,prior,library){
 const blank=library.all[0],options=[];
 function add(g,cost){
  const adjusted=cost-(prior?.id===g.id?prior.weight:0);
  if(!options.some(o=>o.g===g))bestFew(options,{g,cost:adjusted},KEEP);
 }
 t.fillLevel=surfaceTone(t,shade,prior);
 if(t.fillLevel){
  add(library.flat[DOT_FILL[t.fillLevel]],.05);add(blank,.33);return options;
 }
 add(blank,Math.min(.94,Math.max(.05,.23+.145*t.norm)));
 if(t.norm<.65)return options;
 const target=coarse(t.tile),short=[];
 for(let i=1;i<library.all.length;i++){
  const g=library.all[i];
  if(t.straight==='h'&&!'─－￣＿ー'.includes(g.char)||t.straight==='v'&&!'│｜'.includes(g.char))continue;
  const axisError=Math.sqrt((t.axis[0]-g.axis[0])**2+(t.axis[1]-g.axis[1])**2);
  bestFew(short,{g,cost:1-dot(target,g.small)+.23*axisError+g.complexity},shortCount);
 }
 const old=prior&&library.all[prior.id];
 if(!t.straight&&old?.mask&&!short.some(o=>o.g===old))short.push({g:old});
 for(const {g} of short){
  const axisError=Math.hypot(t.axis[0]-g.axis[0],t.axis[1]-g.axis[1]);
  add(g,fit(t,g)+.23*axisError+g.complexity+.014*Number(g.dx!==0||g.dy!==0)+.018);
 }
 return options;
}
const expand=b=>(b|(b<<1)|(b>>1))&255;
function seam(a,b,sourceA,sourceB){
 const crossing=expand(sourceA)&expand(sourceB);
 if(!crossing)return 0;
 const left=expand(a)&crossing,right=expand(b)&crossing;
 if(left&right)return -.15;
 return (left||right) ? .10 : .17;
}
// Each Viterbi pass solves a whole row exactly for its fixed vertical neighbours.
function layout(tiles,lists,cols,rows){
 const chosen=lists.map(list=>list[0].g);
 for(let pass=0;pass<2;pass++)for(let r=0;r<rows;r++){
  const y=pass?rows-1-r:r,begin=y*cols,back=new Uint8Array(cols*KEEP);
  let last=null;
  for(let x=0;x<cols;x++){
   const c=begin+x,list=lists[c],next=new Float64Array(list.length);
   for(let j=0;j<list.length;j++){
    const {g,cost}=list[j];let v=cost;
    if(y)v+=seam(chosen[c-cols].side[3],g.side[2],tiles[c-cols].side[3],tiles[c].side[2]);
    if(pass&&y+1<rows)v+=seam(g.side[3],chosen[c+cols].side[2],tiles[c].side[3],tiles[c+cols].side[2]);
    let best=0;
    if(x){
     best=Infinity;
     for(let k=0;k<last.length;k++){
      const p=last[k]+seam(lists[c-1][k].g.side[1],g.side[0],tiles[c-1].side[1],tiles[c].side[0]);
      if(p<best){best=p;back[x*KEEP+j]=k;}
     }
    }
    next[j]=v+best;
   }
   last=next;
  }
  let best=last.indexOf(Math.min(...last));
  for(let x=cols-1;x>=0;x--){chosen[begin+x]=lists[begin+x][best].g;best=back[x*KEEP+best];}
 }
 return chosen;
}
export class ShiftConverter{
 constructor(masks,cell){this.cell=cell;this.library=makeBrushes(masks,cell);this.previous=null;}
 enableAcceleration(surfaceGpu){this.surfaceGpu=surfaceGpu;this.sampler=new LumaSampler();}
 snapshot(){return {engine:shiftEngine(this.cell),previous:this.previous};}
 restore(state){
  if(state)validateShiftState(state,this.cell,state.previous?.cols,state.previous?.rows,this.library.all.length);
  this.previous=state?.previous??null;
 }
 convertAccelerated(pixels,width,rows,o={}){
  const start=performance.now(),cols=width/2,cell=this.cell;
  if(!Number.isInteger(cols)||pixels.length!==cols*rows*cell*cell*4)throw Error('モード6の画像寸法が一致しません');
  if(this.sampler)return this.sampleAndMatch(pixels,cols,rows,o,start);
  return this.matchReference(sampleLuma(pixels,cols,rows,cell),cols,rows,o,start);
 }
 async sampleAndMatch(pixels,cols,rows,o,start){
  const gray=await this.sampler.sample(pixels,cols,rows,this.cell);
  this.nativeGpuInfo={name:this.sampler.gl?.name||this.sampler.backend,software:this.sampler.backend==='CPU'};
  return this.surfaceGpu?this.matchGPU(gray,cols,rows,o,start):this.matchReference(gray,cols,rows,o,start);
 }
 async matchGPU(gray,cols,rows,o,start){
  const sampled=performance.now(),previous=this.previous;
  try{
   const m=await this.surfaceGpu.match(gray,cols,rows,this.cell,o,previous,o.shiftScene);
   const fillCounts=[0,0,0,0],lines=[],offsets=new Uint8Array(2*m.ids.length);let accepted=0;
   for(let y=0;y<rows;y++){let line='';
    for(let x=0;x<cols;x++){const i=y*cols+x,g=this.library.all[m.ids[i]];
     if(!g)throw Error('GPU文字IDが不正です');
     const tone=g.id?m.fillLevels[i]:0;m.fillLevels[i]=tone;
     if(tone)fillCounts[tone-1]++;
     line+=tone?DOT_FILL[tone]:g.char;offsets[2*i]=60+g.dx;offsets[2*i+1]=60+g.dy;if(g.id)accepted++;}
    lines.push(line);}
   this.previous={cols,rows,scene:o.shiftScene,ids:m.ids,signatures:m.signatures,fillLevels:m.fillLevels};this.lastOffsets=offsets;
   this.acceleration=m.backend.toUpperCase()+' 面・字形照合・2方向配置';
   this.gpuError=[this.sampler.reason,...this.surfaceGpu.unavailable.values()].filter(Boolean).join(' / ');
   this.lastPerf={totalMs:performance.now()-start,sampleMs:sampled-start,cells:m.ids.length,accepted,fillCounts,history:m.history,positions:this.library.all.length};
   return lines.join('\r\n')+'\r\n';
  }catch(e){this.gpuError=e.message;this.surfaceGpu=null;return this.matchReference(gray,cols,rows,o,start);}
 }
 matchReference(gray,cols,rows,o,start){
  const sampled=performance.now();
  const previous=this.previous?.ids?.length===cols*rows?this.previous:null;
  const {tiles,shades,history}=analyzeSurface(gray,cols,rows,o,previous,o.shiftScene,null,true);
  for(const t of tiles){if(t.norm>=.65)t.axis=axis(t.tile);t.side=contacts(t.tile,.27);}
  const lists=tiles.map((t,c)=>candidates(t,shades[c],motionPrior(tiles,history,c,cols),this.library));
  const chosen=layout(tiles,lists,cols,rows),lines=[],signatures=new Uint8Array(tiles.length*16);
  const fillLevels=new Uint8Array(tiles.length),fillCounts=[0,0,0,0];
  this.lastOffsets=new Uint8Array(tiles.length*2);
  for(let y=0;y<rows;y++){let line='';for(let x=0;x<cols;x++){
   const c=y*cols+x,g=chosen[c],tone=g.id?tiles[c].fillLevel:0;
   if(tone){fillLevels[c]=tone;fillCounts[tone-1]++;line+=DOT_FILL[tone];}
   else line+=g.char;
   this.lastOffsets[c*2]=60+g.dx;this.lastOffsets[c*2+1]=60+g.dy;
   signatures.set(tiles[c].signature,c*16);
  }lines.push(line);}
  this.previous={cols,rows,scene:o.shiftScene,ids:Uint16Array.from(chosen,g=>g.id),signatures,fillLevels};
  this.acceleration=(this.sampler?.backend||'CPU')+' 輝度 + CPU 文字配置';
  this.lastPerf={totalMs:performance.now()-start,sampleMs:sampled-start,cells:tiles.length,accepted:chosen.filter(g=>g.id).length,fillCounts,history:!!history,positions:this.library.all.length};
  return lines.join('\r\n')+'\r\n';
 }
}
