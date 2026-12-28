import test from 'node:test';
import assert from 'node:assert/strict';
import {SurfacePaintConverter} from '../public/paint-converter.js';
import {paintEngine} from '../public/paint-format.js';
import {analyzeSurface,surfaceTone} from '../public/paint-surface.js';
import {sampleLuma} from '../public/paint-luma.js';
import {selectMode4Glyphs} from '../public/tsl-mode4-grid60.js';

const cols=8,rows=8,center=3*cols+3;
function image(cell,shade,background=255){
 const w=cols*cell,rgba=new Uint8ClampedArray(w*w*4).fill(255);
 for(let y=0;y<w;y++)for(let x=0;x<w;x++){
  // Open at the left with no closed contour supplied to the converter.
  const v=x<6*cell&&y>=2*cell&&y<6*cell?Math.abs(background-shade):background,i=4*(y*w+x);
  rgba[i]=rgba[i+1]=rgba[i+2]=v;
 }
 return rgba;
}
function outlineFrame(cell){
 const marks=Array.from({length:rows},()=>Array(cols).fill('　'));
 marks[3][4]='目';marks[4][3]='：';
 const text=marks.map(row=>row.join('')).join('\r\n')+'\r\n';
 const lastOffsets=new Uint8Array(cols*rows*2).fill(60);lastOffsets[2*(3*cols+4)]=61;
 return {lastOffsets,lastPerf:{totalMs:1},async convertAccelerated(_,w,h,o){
  assert.equal(w,cols*2);assert.equal(h,rows);assert(o.mode5ScoreOrder);assert(!o.mode5Edges);return text;
 }};
}
for(const cell of [20,30,40,60])test('Mode 5 open shade and immutable contour at '+cell+' px',async()=>{
 const outline=outlineFrame(cell),paint=new SurfacePaintConverter(outline,cell);
 for(const [i,shade] of [0,68,100,138,190].entries()){
  const pixels=image(cell,shade),gray=sampleLuma(pixels,cols,rows,cell);
  const ref=analyzeSurface(gray,cols,rows,{},null,i);
  const result=await paint.convertAccelerated(pixels,cols*2,rows,{paintScene:i});
  const chars=result.replaceAll('\r\n','');
  assert.equal(chars[center],'　・：‥…'[i]);assert.equal(chars[3*cols+4],'目');assert.equal(chars[4*cols+3],'：');
  assert.equal(chars[cols-1],'　');assert.equal(paint.lastOffsets,outline.lastOffsets);
  for(let c=0;c<chars.length;c++){
   if(c===3*cols+4||c===4*cols+3)continue;
   assert.equal(chars[c],'　・：‥…'[surfaceTone(ref.tiles[c],ref.shades[c],null)]);
  }
 }
});
test('Mode 5 samples unfiltered luminance, holds tone on resume, resets on cuts and handles dark backgrounds',async()=>{
 const cell=20,paint=new SurfacePaintConverter(outlineFrame(cell),cell);
 const processed=image(cell,0);
 async function tone(shade,scene,bg=255){
  const gray=sampleLuma(image(cell,shade,bg),cols,rows,cell);
  const text=await paint.convertAccelerated(processed,cols*2,rows,{paintLuma:gray,paintScene:scene});
  return text.replaceAll('\r\n','')[center];
 }
 assert.equal(await tone(118,1),'：');const p=structuredClone(paint.snapshot());paint.restore(p);
 assert.equal(await tone(122,1),'：');assert(paint.lastPerf.history);
 assert.equal(await tone(122,2),'‥');assert(!paint.lastPerf.history);
 assert.equal(await tone(180,3,0),'…');
 assert.throws(()=>paint.restore({...p,engine:51020}));
 assert.throws(()=>paint.restore({engine:paintEngine(cell),previous:{...p.previous,signatures:null}}));
});
test('small-cell CPU fallback uses the same near-tie score order as the old Mode 5',()=>{
 const target=new Float32Array(1152);target[0]=1;
 const atlas=[.080839,.08083869].map(v=>{const features=new Float32Array(1152);features[576]=v;return {features,ink:[]};});
 assert.deepEqual(selectMode4Glyphs([target],atlas,true).indices,[0]);
 assert.deepEqual(selectMode4Glyphs([target],atlas,false,true).indices,[1]);
});

