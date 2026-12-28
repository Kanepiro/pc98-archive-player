import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makePlan,optionsFor,pc98GridFromPixels} from '../source/web/public/tsl-converter-core.js';
const cases={};
function check(label,fn,values,ok=[true,true,false]){
 cases[label]=values.map((n,i)=>{
  let error;try{fn(n)}catch(e){error=e.message}
  assert.equal(!error,ok[i],label+' '+n+' '+error);return [n,error??'OK'];
 });
}
check('frames',n=>makePlan(n/10,{width:4,height:4,fps:10}),[9999,10000,10001]);
check('seconds',n=>makePlan(n,{width:4,height:4,fps:1}),[7199.999,7200,7200.001]);
check('pixels',n=>pc98GridFromPixels(n,2160),[3839,3840,3841]);
check('PC-98 columns',n=>pc98GridFromPixels(n,64),[3824,3840,3856]);
check('PC-98 rows',n=>pc98GridFromPixels(64,n),[3824,3840,3856]);
check('width',n=>optionsFor({width:n}),[159,160,161]);
check('height',n=>optionsFor({height:n}),[99,100,101]);
for(const m of ['aa5','aa5paint']){
 const opts={conversionMode:m,width:20,height:12,mode4CellSize:20};
 check(m+' cell',n=>optionsFor({...opts,mode4CellSize:n}),[19,20,21],[false,true,false]);
 check(m+' columns',n=>optionsFor({...opts,width:n}),[510,512,514]);
 check(m+' rows',n=>optionsFor({...opts,height:n}),[255,256,257]);
}
fs.writeFileSync('qa/bounds.json',JSON.stringify(cases,null,2));console.log('OK',Object.keys(cases).length*3);

