import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parseTSL,tslFrameAt} from '../public/tsl.js';
import {SHIFT} from '../public/shift-profiles.js';
import {smallProfile} from '../public/tsl-mode4-small.js';

const raw = async file => readFile(new URL(file,import.meta.url));
const scene = (v,script,rows) => [v,'2','4','4','1','-1','\f',script,'\f',rows,'\f',' B','\f','\x1a'].join('\n');
for(const cell of [20,30,40,60,80,100,120]){
 test('SHIFT_GRID 2, all 40 CP932 characters and positions at '+cell+' px',async()=>{
  const text=new TextDecoder('shift_jis',{fatal:true}).decode(await raw('./fixtures/shift40-'+cell+'.tsl'));
  const data=parseTSL(text),bytes=await raw('../public/shift-atlas'+cell+'.bin');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),SHIFT.profiles[cell].hash);
  assert.equal(bytes.length,39*cell*cell);
  assert.equal(data.frames.join('').replaceAll('\n',''),SHIFT.chars);
  assert.equal(data.shiftWidth,5*cell-4);assert.equal(data.shiftHeight,4*cell-2);
  assert.ok(data.mode4Offsets.every(frame=>frame.length===40&&frame.some(v=>v!==60)));
  assert.equal(data.duration,.15);assert.deepEqual(data.waits,[]);
  assert.equal(tslFrameAt(data,.099999),0);assert.equal(tslFrameAt(data,.1),1);
  assert.throws(()=>parseTSL(text.replace('SHIFT_GRID 2','SHIFT_GRID 3')));
  assert.throws(()=>parseTSL(text.replace('OFFSETS 1','OFFSETS 0')));
  assert.throws(()=>parseTSL(text.replace('─','A')));
 });
}
test('20px read support preserves the public converter choices',()=>{
 assert.throws(()=>smallProfile(20));assert.ok(smallProfile(30));assert.ok(smallProfile(40));
});
test('1997 input wait, ordering, loop and literal lines by data version',()=>{
 const text=scene('1.04','2 3\n0 0\n1 6\n0 1\n2 600','#tag\n\nA');
 const d=parseTSL(text);
 assert.deepEqual(d.waits,[{time:.05,frame:1}]);assert.equal(d.scriptLoop,true);
 assert.equal(d.schedule.length,2);assert.equal(tslFrameAt(d,.05),0);
 assert.equal(d.frames[0],'#tag\n\nA');assert.equal(parseTSL(text.replace('1.04','1.00')).frames[0],'A');
});
test('reserved headers fail visibly and scene text stays literal',()=>{
 const text=scene('1.08','1 6\n2 6','# TASL_FUTURE 4');
 for(const header of ['# TASL_FUTURE 4','# PC98_TEST','# TASL_MODE4_CELL80','# TASL_SHIFT_GRID 1 20 20 20','# TASL_MODE4_TIMING 10 0.2']){
  assert.throws(()=>parseTSL(text.replace('-1\n','-1\n'+header+'\n')));
 }
 assert.equal(parseTSL(text).frames[0],'# TASL_FUTURE 4');
});
