import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {shiftBrushCounts,validateShiftState} from '../public/shift-state.js';
import {ShiftConverter} from '../public/shift-converter.js';
import {validateShiftOffsets as validateOffsets} from '../public/tsl-shift-grid.js';
import {makePlan,TSLWriter,tslName} from '../public/tsl-converter-core.js';
import {parseTSL} from '../public/tsl.js';
import {DOT_FILL} from '../public/paint-dot-fill.js';

test('surface brush tones follow motion history until a cut; CP932 preserves all five levels',()=>{
 assert.equal(new TextDecoder('shift_jis').decode(Uint8Array.of(0x81,0x40,0x81,0x45,0x81,0x46,0x81,0x64,0x81,0x63)),DOT_FILL);
 const cell=20,cols=8,rows=8,w=cols*cell;
 const masks=new Uint8Array(readFileSync(new URL('../public/shift-atlas20.bin',import.meta.url)));
 const engine=new ShiftConverter(masks,cell);
 function render(shade,scene){
  const p=new Uint8ClampedArray(w*w*4).fill(255);
  for(let y=2*cell;y<6*cell;y++)for(let x=2*cell;x<6*cell;x++){
   const i=4*(y*w+x);p[i]=p[i+1]=p[i+2]=255-shade;
  }
  return engine.convertAccelerated(p,cols*2,rows,{shiftScene:scene}).split('\r\n')[3][3];
 }
 assert.equal(render(0,1),'　');
 for(const [index,shade] of [70,95,140,195].entries())assert.equal(render(shade,2+index),DOT_FILL[index+1]);
 assert.equal(render(118,9),'：');assert.equal(render(122,9),'：');
 const saved=structuredClone(engine.snapshot());engine.restore(saved);
 assert.equal(render(123,9),'：');assert.equal(render(123,10),'‥');
 assert.throws(()=>engine.restore({...saved,engine:61020}));
});

for(const cell of [20,30,40,60,80,100,120])test('Level 6 replay, checkpoint and stable strokes at '+cell+'px',async()=>{
 const masks=new Uint8Array(readFileSync(new URL('../public/shift-atlas'+cell+'.bin',import.meta.url)));
 const engine=new ShiftConverter(masks,cell);
 const cols=8,rows=4,width=cols*2,pixels=new Uint8ClampedArray(cols*rows*cell*cell*4).fill(255);
 const blank=engine.convertAccelerated(pixels,width,rows);
 assert.equal(blank.trim(),'');
 for(let x=0;x<cols*cell;x++)for(let y=cell+Math.round(cell*.12);y<cell+Math.round(cell*.26);y++)
  pixels.fill(16,(y*cols*cell+x)*4,(y*cols*cell+x)*4+3);
 const first=engine.convertAccelerated(pixels,width,rows);
 const second=engine.convertAccelerated(pixels,width,rows);
 assert.equal(first,second);
 const line=second.split('\r\n')[1];
 assert.match(line.slice(1,-1),/^[─－￣＿ー]+$/u);
 validateOffsets(second.split('\r\n').slice(0,-1),width,rows,engine.lastOffsets,cell);
 assert.equal(engine.library.all.length,shiftBrushCounts[cell]);
 const corrupt=structuredClone(engine.snapshot());corrupt.previous.ids[0]=engine.library.all.length;
 assert.throws(()=>validateShiftState(corrupt,cell,cols,rows,shiftBrushCounts[cell]));
 assert.throws(()=>validateShiftState(engine.snapshot(),cell,cols+1,rows,shiftBrushCounts[cell]));
 const restored=new ShiftConverter(masks,cell);restored.restore(structuredClone(engine.snapshot()));
 assert.equal(restored.convertAccelerated(pixels,width,rows),second);
 assert.deepEqual(restored.lastOffsets,engine.lastOffsets);
 const plan=makePlan(.1,{width,height:rows,mode4CellSize:cell,conversionMode:'shift',fps:10});
 const writer=new TSLWriter(plan);writer.append(second,engine.lastOffsets);
 const parsed=parseTSL(new TextDecoder('shift_jis').decode(await writer.finish().arrayBuffer()));
 assert.equal(parsed.frames[0],second.slice(0,-2).replaceAll('\r\n','\n'));
 assert.deepEqual(parsed.mode4Offsets[0],engine.lastOffsets);
 pixels.fill(0);
 assert.equal(engine.convertAccelerated(pixels,width,rows).trim(),'');
 assert.equal(engine.lastPerf.history,false);
 assert.equal(tslName('映像.mp4','shift'),'映像_Mode6.TSL');
});
