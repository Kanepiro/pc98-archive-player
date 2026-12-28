import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

async function outlineHash(wasm,detail){
 const {instance}=await WebAssembly.instantiate(wasm);
 const {memory,__heap_base,outline}=instance.exports,w=64,h=32;
 const y=Number(__heap_base.value),uv=y+w*h,scratch=uv+w*h/2;
 memory.grow(1);
 const pixels=new Uint8Array(memory.buffer,y,w*h);
 for(let j=0;j<h;j++)for(let i=0;i<w;i++)pixels[j*w+i]=80+Math.floor(i/5)%2*19+Math.floor(j/9)%2*5;
 new Uint8Array(memory.buffer,uv,w*h/2).fill(128);
 outline(w,h,y,uv,scratch,235,...(detail===undefined?[]:[detail]));
 return createHash('sha256').update(pixels).digest('hex');
}
import test from 'node:test';
import assert from 'node:assert/strict';
import {outlineSettings} from '../public/paint-outline-gpu.js';
import {PaintSource} from '../public/paint-source.js';
import {paintEngine,paintGrid,validatePaintState} from '../public/paint-format.js';
import {optionsFor} from '../public/tsl-converter-core.js';

test('Mode 5 uses the detailed outline in ordinary conversion',async()=>{
 assert.deepEqual(outlineSettings,{detail:100,width:1,strength:100,light:true});
 const source=Object.create(PaintSource.prototype),file=new Blob(['clip']);
 source.call=async msg=>{assert.deepEqual(msg,{type:'init',file,allowWebm:true,detail:100});return {cuts:[],width:352,height:208,first:0,duration:.1};};
 await source.preparePaintSource(file);
 assert.equal(source.videoEnd,.1);
});
test('integer WASM keeps legacy pixels and paints lower-contrast details at 100',async()=>{
 const wasm=await readFile(new URL('../public/paint-outline.wasm',import.meta.url));
 const oldHash='42a183804255fd64d2948bfcb57c16bbd49cd2b640914876bef11b3c7e2890c4';
 assert.equal(await outlineHash(wasm),oldHash);
 assert.equal(await outlineHash(wasm,80),oldHash);
 assert.equal(await outlineHash(wasm,100),'6764d66ec79d4771e7f6d6b589b91449c6bb3f88f751a0b6b06c75eb7fe67a5e');
});

test('paint size and checkpoint identities remain isolated',()=>{
 for(const cell of [20,30,40,60]){
  for(const [width,height] of [[352,208],[1080,1440],[1440,1080]]){
   const g=paintGrid(width,height,cell);
   assert.deepEqual([g.shiftWidth,g.shiftHeight],[Math.ceil(width/cell)*cell,Math.ceil(height/cell)*cell]);
  }
  assert.notEqual(paintEngine(cell),53000+cell);assert.notEqual(paintEngine(cell),54000+cell);
 }
 for(const mode of ['legacy','quality','halftone','artisan'])assert.throws(()=>optionsFor({conversionMode:mode,mode4CellSize:20}));
 for(const cell of [80,100,120])assert.throws(()=>optionsFor({conversionMode:'paint',mode4CellSize:cell}));
 assert.throws(()=>optionsFor({conversionMode:'shift'}));
});

test('rejects mismatched frame histories before resuming saved text',()=>{
 const state={engine:paintEngine(20),previous:{cols:2,rows:1,fillLevels:Uint8Array.of(3,0),signatures:new Uint8Array(32)}};
 assert.doesNotThrow(()=>validatePaintState(state,20,2,1));
 assert.throws(()=>validatePaintState(state,30,2,1));
 assert.throws(()=>validatePaintState(state,20,1,2));
 assert.throws(()=>validatePaintState({...state,previous:null},20,2,1));
});
