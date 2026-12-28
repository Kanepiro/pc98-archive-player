import {DOT_FILL} from './paint-dot-fill.js';
import {sampleLuma} from './paint-luma.js';
import {analyzeSurface,motionPrior,surfaceTone} from './paint-surface.js';

import {paintEngine,validatePaintState} from './paint-format.js';

export class SurfacePaintConverter{
 constructor(outline,cell){this.outline=outline;this.cell=cell;this.previous=null;}
 get lastOffsets(){return this.outline.lastOffsets;}
 get lastAudit(){return this.outline.lastAudit;}
 get acceleration(){return this.outline.acceleration+' / CPU 面判定';}
 snapshot(){return {engine:paintEngine(this.cell),previous:this.previous};}
 restore(state){
  const p=state?.previous;
  if(p)validatePaintState(state,this.cell,p.cols,p.rows);
  else if(state&&state.engine!==paintEngine(this.cell))throw Error('モード5の途中データの版が異なります');
  this.previous=p??null;
 }
 async convertAccelerated(pixels,width,rows,options={}){
  const start=performance.now(),cols=width/2;
  const gray=options.paintLuma??sampleLuma(pixels,cols,rows,this.cell);
  const outline=await this.outline.convertAccelerated(pixels,width,rows,{...options,mode5ScoreOrder:true});
  const outlineChars=outline.replace(/[\r\n]/g,""),cpuStart=performance.now();
  const {tiles,shades,history}=analyzeSurface(gray,cols,rows,options,this.previous,options.paintScene,outlineChars);
  const signatures=new Uint8Array(tiles.length*16),fillLevels=new Uint8Array(tiles.length),fillCounts=[0,0,0,0];
  let index=0,painted=0;
  const frame=outline.replace(/[^\r\n]/gu,char=>{
   const c=index++,tile=tiles[c];signatures.set(tile.signature,c*16);
   if(char!=='　'||tile.norm>=1.5)return char;
   const tone=surfaceTone(tile,shades[c],motionPrior(tiles,history,c,cols));
   if(!tone)return char;
   fillLevels[c]=tone;fillCounts[tone-1]++;painted++;
   return DOT_FILL[tone];
  });
  this.previous={cols,rows,scene:options.paintScene,signatures,fillLevels};
  const fillMs=performance.now()-cpuStart;
  this.lastPerf={...this.outline.lastPerf,candidates:39,fillMs,painted,fillCounts,history:!!history,totalMs:performance.now()-start};
  return frame;
 }
}
