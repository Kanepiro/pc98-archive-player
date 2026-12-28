import fs from 'node:fs';
import {ShiftConverter} from '../public/shift-converter.js';
import {DOT_FILL} from '../public/paint-dot-fill.js';
for(const size of [20,30,40,60,80,100,120]){
 const atlas=fs.readFileSync('public/shift-atlas'+size+'.bin');
 const brushes=new ShiftConverter(atlas,size).library.all;
 const data=Buffer.alloc(376*brushes.length);
 for(const [i,g] of brushes.entries()){
  const offset=i*376;
  for(const [k,v] of [...(g.axis??[0,0]),g.norm??0,g.complexity??0].entries())data.writeDoubleLE(v,offset+8*k);
  for(const [k,v] of [...(g.mask??new Float32Array(64)),...(g.small??new Float32Array(16))].entries())data.writeFloatLE(v,offset+32+4*k);
  g.side.forEach((v,k)=>data.writeInt32LE(v,offset+352+4*k));
  const direction='─－￣＿ー'.includes(g.char)?1:'│｜'.includes(g.char)?2:0;
  data.writeInt32LE(direction+(g.dx||g.dy?4:0),offset+368);
  data.writeInt32LE(g.dx||g.dy?0:Math.max(0,DOT_FILL.indexOf(g.char)),offset+372);
 }
 fs.writeFileSync('scripts/windows/shift-kernels/brush-'+size+'.bin',data);
}

