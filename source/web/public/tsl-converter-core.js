import {AAConverter,isAA,aaEngine,validateAA} from './aa5.js';
import {paintSizes,usesDotPalette,encodeShiftFrame} from './paint-format.js';
import {shiftSizes,validateShiftFrame,validateShiftOffsets} from './tsl-shift-grid.js';
// TASL 1.08: unchanged ASCII mode 1 / Shift-JIS quality mode 3.
import {validateOutputSize} from './tsl-output-presets.js';
import {positionHeader} from './mode4-position60.js';
import {validateOffsets,mode4Cell,isMode4Grid} from './tsl-mode4.js';
import {qualityColumns,encodeQualityFrame} from './tsl-quality.js';
import {halftoneColumns,encodeHalftoneFrame} from './tsl-halftone.js';
import {artisanColumns,encodeArtisanFrame} from './tsl-artisan.js';
import {validateGridFrame,encodeGridFrame} from './tsl-mode4-grid.js';
import {validateGridFrame as validate60,encodeGridFrame as encode60} from './tsl-mode4-grid60.js';
export const CANDIDATE_RAMP = ' .:|/(%YVO8D@0#$';
import {MAX_FRAMES,MAX_TSL_BYTES as MAX_OUTPUT_BYTES,BYTE_LIMIT,FRAME_LIMIT} from './tsl-limits.js';
export {MAX_FRAMES,MAX_OUTPUT_BYTES};
export const DEFAULTS = Object.freeze({width:79,height:27,fps:10,brightness:0,contrast:1,gamma:1,edge:.6,conversionMode:'legacy',native16:false});
export function optionsFor(input={}) {
 const o={...DEFAULTS,...input};
 if(isAA(o.conversionMode)&&(o.mode4CellSize!==20||o.mode4Cell120))throw Error('モード7・8は20px固定です');
 if(o.outputWidth!==undefined||o.outputHeight!==undefined)validateOutputSize(o.outputWidth,o.outputHeight);
 if(o.mode4CellSize!==undefined&&!(isAA(o.conversionMode)?[20]:o.conversionMode==='shift'?shiftSizes:o.conversionMode==='paint'?paintSizes:[30,40,60]).includes(o.mode4CellSize))throw Error('モード4のセルサイズが不正です');
 if(o.conversionMode==='shift'&&(!shiftSizes.includes(o.mode4CellSize)||o.mode4Cell120))throw Error('モード6のセルサイズが不正です');
 if(o.conversionMode==='paint'&&(!paintSizes.includes(o.mode4CellSize)||o.mode4Cell120))throw Error('モード5のセルサイズが不正です');
 if(typeof o.native16!=='boolean')throw Error('16ドット表示の設定が不正です');
 for(const [k,min,max] of [['width',(isMode4Grid(o)||o.mode4Cell120)?2:4,isMode4Grid(o)?512:o.native16?480:160],['height',(isMode4Grid(o)||o.mode4Cell120)?1:4,isMode4Grid(o)?256:o.native16?240:100],['fps',1,30],['brightness',-100,100],['contrast',.25,3],['gamma',.4,2.5],['edge',0,1]]) {
  if(!Number.isFinite(o[k])||o[k]<min||o[k]>max)throw Error('設定値が範囲外です: '+k);
 }
 if(!Number.isInteger(o.width)||!Number.isInteger(o.height))throw Error('文字数は整数で指定してください');
 if(!['legacy','halftone','quality','artisan','paint','shift','aa5','aa5paint'].includes(o.conversionMode))throw Error('変換方式が不正です');
 return o;
}
export function makePlan(duration,input={}) {
 const o=optionsFor(input);
 if(!Number.isFinite(duration)||duration<=0||duration>7200)throw Error('動画は0秒より長く、7200秒以内にしてください');
 const totalTicks=Math.max(1,Math.round(duration*60));
 const count=Math.max(1,Math.ceil(duration*o.fps));
 if(count>MAX_FRAMES)throw Error('指定fpsでは'+FRAME_LIMIT+'。動画を分割してください');
 const steps=Array.from({length:count},(_,i)=>{
  const start=Math.round(i*totalTicks/count),end=Math.round((i+1)*totalTicks/count);
  return {time:(isMode4Grid(o)||o.mode4Cell120)?i/o.fps:start/60,ticks:end-start};
 });
 const plan={...o,steps,totalTicks,count,sourceDuration:duration,duration:totalTicks/60,effectiveFps:count/duration,reduced:false};
 const {header,schedule}=tslPrefix(plan,[]);
 const bytes=header.length+schedule.length+1+count*((o.width+2)*o.height+3);
 if(bytes>MAX_OUTPUT_BYTES)throw Error('指定fpsでは'+BYTE_LIMIT+'。動画を分割してください');
 // The position block is optional. Use its exact encoded length for the estimate.
 const positions=isMode4Grid(o)?steps.reduce((n,_,i)=>n+('# TASL_MODE4_OFFSETS '+i+' \r\n').length+4*Math.ceil(o.width*o.height/3),0):0;
 if(usesDotPalette(o.conversionMode)&&bytes+positions>MAX_OUTPUT_BYTES)throw Error('文字位置を含めると'+BYTE_LIMIT+'。動画を分割してください');
 return {...plan,estimatedBytes:bytes+positions};

}
export function portraitGrid(aspect=9/16,columns=90) {
 if(!Number.isFinite(aspect)||aspect<.25||aspect>1||!Number.isInteger(columns)||columns<4||columns>160)throw Error('縦画面の比率または文字数が不正です');
 let width=columns,height=Math.round(width*.5/aspect);
 if(height>100){height=100;width=Math.round(height*aspect/.5);}
 return {width,height,targetAspect:aspect};
}
// The separate 16x16 menu choice uses a native-style grid; all 16-256px choices
// keep their original Full-HD-equivalent density and legacy rendering.
export const DEFAULT_FONT_PIXELS = 24;
export function portraitGridForPixels(aspect=9/16,fontPixels=DEFAULT_FONT_PIXELS) {
 if(!Number.isInteger(fontPixels)||fontPixels<16||fontPixels>256)throw Error('文字サイズは16〜256pxの整数で指定してください');
 if(!Number.isFinite(aspect)||aspect<.25||aspect>1)throw Error('縦画面の比率が不正です');
 const referenceWidth=Math.min(1080,Math.round(1920*aspect));
 const columns=Math.max(4,Math.min(160,Math.round(referenceWidth/(fontPixels*.6))));
 return portraitGrid(aspect,columns);
}
// A separate explicit menu entry renders native-style PC-98 8x16 / 16x16 cells.
// For 16:9 at Full HD: 240 halfwidth columns x 67 rows = 1920x1072.
export function native16LandscapeGrid(){return {width:240,height:67,targetAspect:16/9};}
export function native16PortraitGrid(aspect=9/16){
 if(!Number.isFinite(aspect)||aspect<.25||aspect>1)throw Error('縦画面の比率が不正です');
 return {width:Math.max(4,Math.min(240,Math.round(240*aspect))),height:120,targetAspect:aspect};
}

// Original PC-98 character geometry: fullwidth glyphs are 16x16 dots and
// halfwidth glyphs 8x16. TSL stores its width in HALF-WIDTH columns.
// No screen presets, no upscale, no downscale: derive directly from decoded
// source video dimensions. In 1920x1080 this is 120 fullwidth x 67 rows,
// represented as 240 halfwidth columns x 67 rows in the TSL header.
export function pc98GridFromPixels(pixelWidth,pixelHeight){
 if(!Number.isInteger(pixelWidth)||!Number.isInteger(pixelHeight)||
    pixelWidth<32||pixelHeight<64||pixelWidth*pixelHeight>3840*2160)
  throw Error('PC-98実寸変換に対応する動画解像度ではありません');
 const fullwidth=Math.floor(pixelWidth/16),height=Math.floor(pixelHeight/16);
 const width=fullwidth*2;
 if(width<4||width>480||height<4||height>240)
  throw Error('PC-98実寸文字数が範囲外です');
 return {width,height,fullwidth,usedWidth:fullwidth*16,usedHeight:height*16,
  remainingWidth:pixelWidth%16,remainingHeight:pixelHeight%16,
  sourceWidth:pixelWidth,sourceHeight:pixelHeight};
}

// Crop only leftover source pixels that cannot form a complete 16x16 cell.
// Unlike contain/cover scaling, this does not resize 1920x1080 into 1920x1072;
// it keeps the source image's original dot geometry before the AA sampler.
export function pc98SourceDrawRect(sourceWidth,sourceHeight,canvasWidth,canvasHeight,
 positionX=.5,positionY=.5){
 const grid=pc98GridFromPixels(sourceWidth,sourceHeight);
 if(!(canvasWidth>0&&canvasHeight>0)||![positionX,positionY].every(v=>
   Number.isFinite(v)&&v>=0&&v<=1))throw Error('実寸表示の位置が不正です');
 const xScale=canvasWidth/grid.usedWidth,yScale=canvasHeight/grid.usedHeight;
 return {
  x:grid.remainingWidth?-grid.remainingWidth*positionX*xScale:0,
  y:grid.remainingHeight?-grid.remainingHeight*positionY*yScale:0,
  width:sourceWidth*xScale,height:sourceHeight*yScale
 };
}

// A landscape Full-HD image must remain horizontal throughout video -> TSL -> MP4.
// Text cells are 12 x 24 (aspect .5), so choose integer columns/rows closest to
// 16:9 without rotating any glyphs. Prefer the correct aspect over an exact px hint.
export function landscapeGridForPixels(fontPixels=DEFAULT_FONT_PIXELS) {
 if(!Number.isInteger(fontPixels)||fontPixels<16||fontPixels>256)throw Error('文字サイズは16〜256pxの整数で指定してください');
 const aspect=16/9,targetColumns=Math.min(160,1920/(fontPixels*.6));
 let best;
 for(let width=4;width<=160;width++){
  const height=Math.round(width*.5/aspect);
  if(height<4||height>100)continue;
  const error=Math.abs((width*.5/height)/aspect-1);
  const score=40*error+Math.abs(width/targetColumns-1);
  if(!best||score<best.score)best={width,height,score};
 }
 return {width:best.width,height:best.height,targetAspect:aspect};
}

export function fitRect(sourceWidth,sourceHeight,width,height,cellAspect=.5,fit='contain',positionX=.5,positionY=.5) {
 if(!(sourceWidth>0&&sourceHeight>0))throw Error('動画サイズを取得できません');
 const aspect=sourceWidth/sourceHeight/cellAspect;
 let w=width,h=w/aspect;
 if((fit==='contain'&&h>height)||(fit==='cover'&&h<height)){h=height;w=h*aspect;}
 return {x:(width-w)*positionX,y:(height-h)*positionY,width:w,height:h};
}
export function densityRamp(measure) {
 return [...CANDIDATE_RAMP].map((char,i)=>({char,density:measure(char),i}))
  .sort((a,b)=>a.density-b.density||a.i-b.i).map(x=>x.char).join('');
}
export function rgbaToASCII(pixels,width,height,{brightness=0,contrast=1,gamma=1,edge=0,ramp=CANDIDATE_RAMP,sample=4}={}) {
 if(pixels.length!==width*height*sample*sample*4)throw Error('画素数が一致しません');
 if(ramp.length!==16||new Set(ramp).size!==16||[...ramp].some(c=>!CANDIDATE_RAMP.includes(c)))throw Error('文字パレットが不正です');
 if(!Number.isFinite(gamma)||gamma<.4||gamma>2.5||!Number.isFinite(edge)||edge<0||edge>1)throw Error('ガンマ・輪郭補助が範囲外です');
 const cells=width*height,colors=new Float32Array(cells*3),levels=new Float32Array(cells),stride=width*sample*4;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  let r=0,g=0,b=0;
  for(let dy=0;dy<sample;dy++)for(let dx=0;dx<sample;dx++){
   const p=(y*sample+dy)*stride+(x*sample+dx)*4,a=pixels[p+3]/255;
   r+=pixels[p]*a;g+=pixels[p+1]*a;b+=pixels[p+2]*a;
  }
  const i=y*width+x,c=i*3,denom=sample*sample;
  colors[c]=r/denom;colors[c+1]=g/denom;colors[c+2]=b/denom;
  levels[i]=.2126*colors[c]+.7152*colors[c+1]+.0722*colors[c+2];
 }
 const lines=[];
 for(let y=0;y<height;y++){
  let line='';
  for(let x=0;x<width;x++){
   const i=y*width+x,c=i*3;
   let value=Math.min(255,Math.max(0,(levels[i]-127.5)*contrast+127.5+brightness*2.55));
   if(edge>0){
    // One-sided contour from differences in RGB, even if luminance is equal.
    // Darken contours on bright scenes; lighten them on dark scenes.
    let diff=0;
    for(const neighbor of [x>0?i-1:-1,y>0?i-width:-1]){
     if(neighbor<0)continue;
     const n=neighbor*3;
     diff=Math.max(diff,Math.abs(colors[c]-colors[n]),Math.abs(colors[c+1]-colors[n+1]),Math.abs(colors[c+2]-colors[n+2]));
    }
    const contour=36*edge*Math.min(1,Math.max(0,(diff-24)/112));
    value=Math.min(255,Math.max(0,value+(value<128?contour:-contour)));
   }
   // Gamma below 1 lifts shadows; gamma above 1 helps bright backgrounds.
   const corrected=255*Math.pow(value/255,gamma);
   line+=ramp[Math.round(corrected*15/255)];
  }
  lines.push(line);
 }
 return lines.join('\r\n')+'\r\n';
}
export function tslName(name,conversionMode='legacy') {
 const stem=String(name||'video').replace(/\.[^.]+$/,'').replace(/[\x00-\x1f\\/]/g,'_');
 return (stem||'video')+(conversionMode==='quality'?'_Mode3':conversionMode==='halftone'?'_Mode2':conversionMode==='aa5'?'_Mode7':conversionMode==='aa5paint'?'_Mode8':conversionMode==='shift'?'_Mode6':conversionMode==='paint'?'_Mode5':conversionMode==='artisan'?'_Mode4':'')+'.TSL';
}
function tslPrefix(p,offsets){
  const header=['1.08',p.count,p.width,p.height,1,-1,p.conversionMode==='quality'?'Video conversion - Quality':p.conversionMode==='halftone'?'Video conversion - Halftone':(isAA(p.conversionMode)||p.conversionMode==='shift')?'Video conversion - Level 6 Shift':p.conversionMode==='paint'?'Video conversion - Closed Fill':p.conversionMode==='artisan'?'Video conversion - AA Artisan':'Video conversion',...(p.outputWidth?['# TASL_OUTPUT_SIZE '+p.outputWidth+' '+p.outputHeight]:[]),...(p.native16?['# PC98_FONT_16X16']:[]),...(p.conversionMode==='halftone'?['# TASL_HALFTONE_PROFILE 2001']:[]),...(isMode4Grid(p)?[usesDotPalette(p.conversionMode)?['# TASL_SHIFT_GRID 2',mode4Cell(p),p.shiftWidth??p.width*mode4Cell(p)/2,p.shiftHeight??p.height*mode4Cell(p)].join(' '):'# TASL_MODE4_CELL'+mode4Cell(p),'# TASL_MODE4_TIMING '+p.fps+' '+p.sourceDuration]:[]),...positionHeader(offsets,p.width*p.height),...(p.mode4Cell120?['# TASL_MODE4_CELL120','# TASL_MODE4_TIMING '+p.fps+' '+p.sourceDuration]:[]),'\f'].join('\r\n')+'\r\n';
  const schedule=p.steps.map((s,i)=>(i+1)+' '+s.ticks+'\r\n').join('')+'0 0\r\n\f\r\n';
  return {header,schedule};
}
export class TSLWriter {
 constructor(plan) {if(plan.count>MAX_FRAMES)throw Error(FRAME_LIMIT);this.plan=plan;this.parts=[];this.batch=[];this.offsets=[];this.size=0;this.frames=0;}
 append(frame,offsets=null) {
  const lines=frame.split('\r\n');lines.pop();
  const quality=this.plan.conversionMode==='quality',halftone=this.plan.conversionMode==='halftone',artisan=this.plan.conversionMode==='artisan';
  const dotPalette=usesDotPalette(this.plan.conversionMode);
  if(dotPalette)validateShiftFrame(lines,this.plan.width,this.plan.height);
  else if(isMode4Grid(this.plan))validate60(lines,this.plan.width,this.plan.height);
  else if(this.plan.mode4Cell120)validateGridFrame(lines,this.plan.width,this.plan.height);
  else if(lines.length!==this.plan.height||lines.some(x=>quality?
    qualityColumns(x)!==this.plan.width:artisan?
    artisanColumns(x)!==this.plan.width:halftone?
    halftoneColumns(x)!==this.plan.width:
    x.length!==this.plan.width||[...x].some(c=>!CANDIDATE_RAMP.includes(c))))
   throw Error('画面データが不正です');
  if(this.frames>=MAX_FRAMES)throw Error(FRAME_LIMIT);
  if(this.frames>=this.plan.count)throw Error('画面数が多すぎます');
  const part=dotPalette?encodeShiftFrame(lines):isMode4Grid(this.plan)?encode60(lines):this.plan.mode4Cell120?encodeGridFrame(lines):artisan?encodeArtisanFrame(lines):quality?encodeQualityFrame(lines):halftone?encodeHalftoneFrame(lines):frame+'\f\r\n';this.size+=part.length;
  if(this.size>MAX_OUTPUT_BYTES)throw Error(BYTE_LIMIT);
  if(isMode4Grid(this.plan)){
   const positions=offsets?(dotPalette?validateShiftOffsets:validateOffsets)(lines,this.plan.width,this.plan.height,offsets,mode4Cell(this.plan)):null;
   this.offsets.push(positions);if(positions)part.mode4Offsets=positions;
  }
  this.batch.push(part);this.frames++;
  if(this.batch.length>=64){this.parts.push(new Blob(this.batch));this.batch=[];}
  return part;
 }
 resumeChunk(chunk) {
  if(!chunk||chunk.start!==this.frames||!Number.isInteger(chunk.count)||chunk.count<1||!(chunk.blob instanceof Blob))
   throw Error('途中保存データの順序が不正です');
  if(this.frames+chunk.count>MAX_FRAMES)throw Error(FRAME_LIMIT);
  if(this.size+chunk.blob.size>MAX_OUTPUT_BYTES)throw Error(BYTE_LIMIT);
  if(this.frames+chunk.count>this.plan.count)
   throw Error('途中保存データが出力上限を超えています');
  if(isMode4Grid(this.plan)){
   if(usesDotPalette(this.plan.conversionMode)&&(!chunk.mode4Offsets||chunk.mode4Offsets.some(x=>!x)))throw Error('途中保存に文字位置がありません');
   if(chunk.mode4Offsets&&(!Array.isArray(chunk.mode4Offsets)||chunk.mode4Offsets.length!==chunk.count||chunk.mode4Offsets.some(x=>x!==null&&(!(x instanceof Uint8Array)||x.length!==this.plan.width*this.plan.height))))throw Error('途中保存の文字位置が不正です');
   this.offsets.push(...(chunk.mode4Offsets??Array(chunk.count).fill(null)));
  }
  this.parts.push(chunk.blob);this.size+=chunk.blob.size;this.frames+=chunk.count;
 }
 finish() {
  if(this.frames!==this.plan.count)throw Error('画面データが不足しています');
  const {header,schedule}=tslPrefix(this.plan,this.offsets);
  const result=new Blob([header,schedule,...this.parts,...this.batch,'\x1a'],{type:'application/octet-stream'});if(result.size>MAX_OUTPUT_BYTES)throw Error(BYTE_LIMIT);return result;
 }
}
