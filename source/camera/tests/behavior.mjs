import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {setImmediate as tick} from 'node:timers/promises';
import {modes,drawMode,nearestSize} from '../public/shot.js';
import {distribution,correctExposure,cameraMeter} from '../public/exposure.js';
const totals=Object.fromEntries(modes.map(m=>[m,0]));
assert.equal(modes.length,8);
for(let i=0;i<120000;i++)totals[drawMode()]++;
const chiSquare=Object.values(totals).reduce((a,n)=>a+(n-15000)**2/15000,0);
assert.ok(chiSquare<40,'unexpectedly nonuniform draw');
let words=[4294967295,4294967292,5];assert.equal(drawMode(modes,a=>{a[0]=words.shift();}),'aa5paint');assert.equal(words.length,2);
assert.equal(drawMode(modes,a=>{a[0]=0;}),drawMode(modes,a=>{a[0]=0;}));
for(const m of modes){
 const legal={aa5:[20],aa5paint:[20],artisan:[30,40,60],paint:[20,30,40,60],shift:[20,30,40,60,80,100,120]}[m];
 for(let px=16;px<=256;px++)
   assert.equal(nearestSize(m,px),legal?[...legal].sort((a,b)=>Math.abs(px-a)-Math.abs(px-b)||a-b)[0]:px);
}
const ramp=Uint8ClampedArray.from({length:256*4},(_,i)=>i%4===3?255:i>>2);
correctExposure(ramp);for(let i=4;i<ramp.length;i+=4)assert.ok(ramp[i]>=ramp[i-4]);
const constant=n=>Uint8ClampedArray.from({length:96*72*4},(_,i)=>i%4===3?255:n);
const original={setTimeout,clearTimeout,document:globalThis.document};
const callbacks=new Map(),ev=[],modesApplied=[];let tag=0,level=255;
globalThis.document={createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data:constant(level)})})})};
globalThis.setTimeout=f=>{callbacks.set(++tag,f);return tag;};
globalThis.clearTimeout=id=>callbacks.delete(id);
const range={min:-2,max:2,step:.1};
const track={
 getCapabilities:()=>({exposureMode:['continuous','manual'],exposureCompensation:range}),
 getSettings:()=>({exposureMode:'manual',exposureCompensation:0}),
 async applyConstraints({advanced:[value]}){
   if(value.exposureMode)modesApplied.push(value.exposureMode);
   if(value.exposureCompensation!==undefined)ev.push(+value.exposureCompensation.toFixed(3));
 }
};
async function advance(n){for(let i=0;i<n;i++){for(const [id,fn] of [...callbacks]){callbacks.delete(id);fn();}await tick();}}
try{
 const meter=cameraMeter({readyState:2},track);meter.set(true);await tick();
 level=255;await advance(8);assert.ok(ev.at(-1)<=-.8);
 const bright=ev.at(-1),boundary=ev.length;
 level=0;await advance(10);assert.ok(ev.at(-1)>=.6);
 assert.ok(Math.abs(ev[boundary]-bright)<.8); // hysteresis on a sudden lighting change
 meter.set(false);await tick();assert.equal(ev.at(-1),0);assert.deepEqual(modesApplied,['continuous','manual']);
 await advance(2);assert.equal(callbacks.size,0);meter.stop();
 const unsupported=cameraMeter({readyState:2},{});unsupported.set(true);await tick();assert.equal(callbacks.size,0);unsupported.stop();
 let attempts=0;
 const rejected=cameraMeter({readyState:2},{...track,applyConstraints:async()=>{attempts++;throw Error('Unsupported constraint');}});
 rejected.set(true);await tick();await advance(4);assert.ok(attempts>0);assert.equal(callbacks.size,0);rejected.stop();
 const replacement=cameraMeter({readyState:2},track);replacement.set(true);await tick();await advance(1);replacement.stop();assert.equal(callbacks.size,0);
}finally{globalThis.setTimeout=original.setTimeout;globalThis.clearTimeout=original.clearTimeout;delete globalThis.document;}
const results={draws:120000,counts:totals,chiSquare,df:7,maxAcceptedWord:4294967295,sizesPerMode:241,simulatedEVReadings:ev,exposureModes:modesApplied};
await mkdir(new URL('../reports/',import.meta.url),{recursive:true});
await writeFile(new URL('../reports/behavior.json',import.meta.url),JSON.stringify(results,null,2));
console.log(JSON.stringify(results));console.log('PASS equal selection, independent repeats, full unsigned range, size ties, monotone tone curve, simulated bright/dark transitions, reset, rejection and camera replacement.');
