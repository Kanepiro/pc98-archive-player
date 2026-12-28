import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {shiftGrid,shiftSizes,validateShiftOffsets,validateShiftFrame} from '../public/tsl-shift-grid.js';
import {SHIFT} from '../public/shift-profiles.js';
import {TSLWriter,makePlan,optionsFor} from '../public/tsl-converter-core.js';
import {parseTSL} from '../public/tsl.js';

const chars='─－￣＿ー二│｜ｉｌ／＼ノヽ人八（）⌒しつく┌┐└┘∧∨○∪∩｀´～・：‥…；　';
const sjis=new TextDecoder('shift_jis',{fatal:true});
for(const cell of shiftSizes)test('Mode 6 glyphs and viewports at '+cell+'px',async()=>{
 assert.equal(SHIFT.chars,chars);
 const mask=readFileSync(new URL('../public/shift-atlas'+cell+'.bin',import.meta.url));
 assert.equal(mask.length,39*cell*cell);
 assert.equal(createHash('sha256').update(mask).digest('hex'),SHIFT.profiles[cell].hash);
 for(const [w,h] of [[1080,1920],[1440,1080]]){
  const grid=shiftGrid(w,h,cell);
  assert.equal(grid.width,2*Math.ceil(w/cell));assert.equal(grid.height,Math.ceil(h/cell));
  const plan=makePlan(.1,{...grid,...(w===1440?{outputWidth:w,outputHeight:h}:{}),conversionMode:'shift',fps:10});
  const writer=new TSLWriter(plan);
  const lines=Array.from({length:grid.height},(_,y)=>Array.from({length:grid.columns},(_,x)=>chars[(y*grid.columns+x)%40]).join(''));
  const positions=new Uint8Array(grid.width*grid.height).fill(60);
  writer.append(lines.join('\r\n')+'\r\n',positions);
  const raw=sjis.decode(await writer.finish().arrayBuffer()),p=parseTSL(raw);
  assert.equal(p.frames[0],lines.join('\n'));assert.deepEqual([p.shiftWidth,p.shiftHeight,p.mode4CellSize],[w,h,cell]);assert.deepEqual(p.mode4Offsets[0],positions);
  assert.throws(()=>parseTSL(raw.replace('# TASL_SHIFT_GRID','# TASL_MODE4_CELL120\r\n# TASL_SHIFT_GRID')));
  assert.throws(()=>parseTSL(raw.replace('GRID 2','GRID 3')));
  assert.throws(()=>validateShiftFrame(['日'],2,1));
  assert.throws(()=>validateShiftOffsets(['・'],2,1,Uint8Array.of(241,60),cell));
 }
 if(cell>60)for(const mode of ['artisan','paint','legacy','quality','halftone'])assert.throws(()=>optionsFor({conversionMode:mode,mode4CellSize:cell}));
});

