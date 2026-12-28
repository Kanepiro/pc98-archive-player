import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseTSLBytes,tslFrameAt} from '../base/web/tsl.js';
import {TSLWriter,makePlan} from '../base/web/tsl-converter-core.js';
import {SurfacePaintConverter} from '../base/web/paint-converter.js';
const read=p=>fs.readFileSync(p);
const report=[];
for(const stage of fs.readdirSync('results')){
 const dir='results/'+stage;
 if(!fs.existsSync(dir+'/7.TSL')||!fs.existsSync(dir+'/8.TSL'))continue;
 const docs=[];
 for(let i=1;i<=8;i++){
  if(!fs.existsSync(dir+'/'+i+'.TSL'))continue;
  const raw=read(dir+'/'+i+'.TSL'),data=parseTSLBytes(new Uint8Array(raw));docs[i]=data;
  const {width,height,frames,schedule,duration,mode4CellSize,native16,shiftWidth,shiftHeight}=data;
  assert.equal(raw.at(-1),26);assert.equal(data.version,'1.08');assert.equal(frames.length,schedule.length);
  const expected=stage.includes('live')?18:20;assert.equal(frames.length,expected);
  for(let j=0;j<frames.length;j++){assert.equal(schedule[j].frame,j);assert(Math.abs(schedule[j].start-j/10)<1e-7);assert.equal(tslFrameAt(data,j/10+.05),j);}
  assert(Math.abs(duration-expected/10)<.00001);assert.equal(tslFrameAt(data,duration),expected-1);
  const plan=makePlan(expected/10,{width,height,fps:10,native16,conversionMode:['','legacy','halftone','quality','artisan','paint','shift','shift','shift'][i],...(i>=4?{mode4CellSize}:{}),...(i>=5?{shiftWidth,shiftHeight}:{})});
  const wr=new TSLWriter(plan);
  for(let j=0;j<frames.length;j++)wr.append(frames[j].replace(/\n/g,'\r\n')+'\r\n',data.mode4Offsets?.[j]);
  const round=Buffer.from(await wr.finish().arrayBuffer());
  assert(round.equals(raw),stage+' roundtrip '+i);
 }
 const a=docs[7],b=docs[8],counts=[0,0,0,0,0];let ink=0;
 assert.deepEqual(a.schedule,b.schedule);assert.deepEqual(a.mode4Offsets,b.mode4Offsets);
 assert.equal(a.mode4CellSize,20);assert.equal(b.mode4CellSize,20);
 for(let f=0;f<a.frames.length;f++){
  assert.equal(b.frames[f].replace(/[・：‥…]/g,'　'),a.frames[f]);
  for(const c of b.frames[f])if(c!=='\n'){const l='　・：‥…'.indexOf(c);if(l<0)ink++;else counts[l]++;}
 }
 const ref=new SurfacePaintConverter({convertAccelerated:async()=>frame},20);
 let frame;let oracle=0;
 for(let f=0;f<a.frames.length;f++){
  let file=dir+'/input'+f+'.rgba';if(!fs.existsSync(file))break;
  frame=a.frames[f].replaceAll('\n','\r\n')+'\r\n';
  const out=await ref.convertAccelerated(new Uint8ClampedArray(read(file)),a.width,a.height,{});
  assert.equal(out.replaceAll('\r\n','\n').slice(0,-1),b.frames[f]);oracle++;
 }
 const row={stage,originalReader:'v0.3.53',frames:a.frames.length,modesRoundTrip:docs.filter(Boolean).length,clock:true,shiftEqual:true,ink,counts,mode5Oracle:oracle};
 report.push(row);console.log(JSON.stringify(row));
}
for(const stage of fs.readdirSync('results').filter(n=>n.includes('camera'))){
 const dir='results/'+stage;
 if(!fs.existsSync(dir+'/8.state'))continue;
 let [a,b]=[7,8].map(i=>JSON.parse(read(dir+'/'+i+'.state')));
 assert.deepEqual(a.offsets,b.offsets);assert.deepEqual(a.lines,b.lines.map(l=>l.replace(/[・：‥…]/g,'　')));
 report.push({stage,shiftEqual:true,positions:a.offsets.length/2});
}
fs.writeFileSync('qa/roundtrip.json',JSON.stringify(report,null,2));
