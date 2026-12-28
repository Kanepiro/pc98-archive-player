import fs from 'node:fs';
import assert from 'node:assert/strict';
import {parseTSLBytes,tslFrameAt} from '../base/web/tsl.js';
const r=[];
for(const source of ['web','windows','base-web','final-web','base-windows','snap-windows','final-windows']){
 const docs=[],items=[];
 for(let i=1;i<=8;i++){
  const file='qa/'+source+'-ui-'+i+'.TSL';if(!fs.existsSync(file))continue;
  const bytes=new Uint8Array(fs.readFileSync(file)),d=parseTSLBytes(bytes);docs[i]=d;
  const end=tslFrameAt(d,d.duration);
  assert.equal(bytes.at(-1),26);assert.equal(d.version,'1.08');
  assert.equal(d.frames.length,20);assert.equal(end,19);
  for(let k=0;k<20;k++){assert.equal(tslFrameAt(d,k/10+.05),k);assert(Math.abs(d.schedule[k].start-k/10)<1e-6)}
  items.push([i,d.frames.length,d.duration,d.width,d.height,bytes.length])
 }
 if(!items.length)continue;
 let aa=false;
 if(docs[7]&&docs[8]){
  const a=docs[7],b=docs[8];assert.equal(a.mode4CellSize,20);assert.equal(b.mode4CellSize,20);
  assert.deepEqual(a.mode4Offsets,b.mode4Offsets);assert.deepEqual(a.schedule,b.schedule);
  for(let i=0;i<20;i++)assert(a.frames[i]===b.frames[i].replace(/[・：‥…]/g,'　'),source+' '+i);
  aa=true;
 }
 r.push({source,items,aa});console.log(source,items.length,aa);
}
fs.writeFileSync('qa/ui-clock.json',JSON.stringify(r,null,2))
