import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildPaintAtlas,paintChars} from '../public/paint-atlas.js';
import {SHIFT} from '../public/shift-profiles.js';
import {createMode4Converter} from '../public/tsl-mode4.js';
import {TSLWriter,makePlan} from '../public/tsl-converter-core.js';
import {parseTSL} from '../public/tsl.js';
import {validateShiftOffsets} from '../public/tsl-shift-grid.js';

for(const [cell,count] of [[20,654],[30,651],[40,637],[60,928]])test('Mode 5 fixed materials and placements '+cell,async()=>{
 const masks=readFileSync(new URL('../public/shift-atlas'+cell+'.bin',import.meta.url));
 const atlas=buildPaintAtlas(cell,masks);
 assert.equal(atlas.length,count);
 assert.deepEqual(new Set(atlas.map(g=>g.char)),paintChars);
 for(const g of atlas){
  assert.equal(g.char,SHIFT.chars[g.glyph]);
  validateShiftOffsets([g.char],2,1,Uint8Array.of(g.dx+60,g.dy+60),cell);
 }
 assert.throws(()=>createMode4Converter([{char:'目'}],cell,'paint'));
 const paint=createMode4Converter(atlas,cell,'paint');assert.throws(()=>paint.restore({engine:52000+cell}));
 const plan=makePlan(.1,{conversionMode:'paint',mode4CellSize:cell,width:80,height:1,fps:10});
 const writer=new TSLWriter(plan);assert.throws(()=>writer.append('目'.repeat(40)+'\r\n'));
 writer.append(SHIFT.chars+'\r\n',new Uint8Array(80).fill(60));
 const file=parseTSL(new TextDecoder('shift_jis',{fatal:true}).decode(await writer.finish().arrayBuffer()));
 assert(file.shiftProfile);assert.equal(file.frames[0],SHIFT.chars);
});

