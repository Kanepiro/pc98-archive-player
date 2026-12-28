import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, extname, resolve, sep} from 'node:path';
import {chromium} from '@playwright/test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

// Run against a built distribution. The home.20 reference uses its portable
// fallbacks when its native services are absent. Both origins only serve files.
const {PAINT_DIST, PAINT_CLIP, PAINT_RESULTS, CHROME_PATH, PAINT_REFERENCE, PAINT_CPU}=process.env;
assert.ok(PAINT_DIST && PAINT_CLIP && PAINT_RESULTS);
const mode=process.env.PARITY_MODE??'paint';
assert.ok(['paint','shift'].includes(mode));
const root=resolve(PAINT_DIST), reference=PAINT_REFERENCE==='1';
const types={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.otf':'font/otf'};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<input type="file">');return;}
  const file=resolve(root,'.'+decodeURIComponent(pathname));
  assert.ok(file.startsWith(root+sep)&&req.method==='GET');
  const bytes=await readFile(file);
  res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:CHROME_PATH,args:PAINT_CPU==='1'?['--disable-gpu','--disable-webgl']:[]});
const results={browser:browser.version(),reference,disableGPU:PAINT_CPU==='1',input:basename(PAINT_CLIP),
 sha256:createHash('sha256').update(await readFile(PAINT_CLIP)).digest('hex'),runs:[]};
await mkdir(PAINT_RESULTS,{recursive:true});
const probeOptions=JSON.parse(process.env.PAINT_OPTIONS??'{}');
const oracle=process.env.PAINT_ORACLE?JSON.parse(await readFile(process.env.PAINT_ORACLE,'utf8')):null;
let sampling=false;
const memory=[];
const cdp=process.env.PAINT_MEMORY?await browser.newBrowserCDPSession():null;
async function measure(){
 if(!cdp||sampling)return;
 sampling=true;
 try{
  const {processInfo}=await cdp.send('SystemInfo.getProcessInfo');
  const ids=processInfo.map(p=>p.id).filter(id=>Number.isInteger(id)&&id>0);
  const command='Get-Process -Id '+ids.join(',')+' -ErrorAction SilentlyContinue | Select-Object Id,WorkingSet64,PrivateMemorySize64 | ConvertTo-Json -Compress';
  const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-Command',command],{windowsHide:true});
  const procs=[].concat(JSON.parse(stdout));
  memory.push({at:Date.now(),processes:procs.length,workingSet:procs.reduce((s,p)=>s+p.WorkingSet64,0),privateBytes:procs.reduce((s,p)=>s+p.PrivateMemorySize64,0)});
  await writeFile(joinOutput('memory.json'),JSON.stringify(memory,null,2));
 }finally{sampling=false;}
}
function joinOutput(file){return resolve(PAINT_RESULTS,file);}
await measure();
let pendingSample=Promise.resolve();
const timer=cdp?setInterval(()=>{
 if(!sampling)pendingSample=measure().catch(e=>console.error(e.message));
},5000):null;
try{
 for(const cell of (process.env.PAINT_CELLS??(mode==='shift'?'20,30,40,60,80,100,120':'20,30,40,60')).split(',').map(Number)){
  const context=await browser.newContext(),page=await context.newPage();
  const requests=[];
  page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:')||r.url().includes('/api/'))requests.push(r.url());});
  await page.goto(origin);await page.setInputFiles('input',PAINT_CLIP);
  const modes=reference?['reference']:process.env.PAINT_LONG||process.env.PAINT_ONCE?['whole']:['whole','interrupt','resume'];
  for(const run of modes){
   const record=await page.evaluate(async({cell,run,long,probeOptions,mode})=>{
    const {convertVideo}=await import('/video-to-tsl.js');
    const source=document.querySelector('input').files[0];
    // A distinct source identity forces the interrupted run to start empty.
    const file=new File([source],(run==='whole'?'continuous-':'')+source.name);
    const controller=new AbortController(),issues=[];
    const backends={};
    let resumed=0,done=0,maxHeap=0,fill=[0,0,0,0],started=performance.now();
    try{
     const result=await convertVideo(file,{conversionMode:mode,mode4CellSize:cell,fit:'cover',
      fps:long?5:10,checkpointAllowed:run!=='reference',...probeOptions,signal:controller.signal,
      onCheckpointIssue:e=>issues.push(e.message),onProgress:p=>{
       if(p.phase==='resumed')resumed=p.done;
       if(p.phase==='converting'){
        backends[p.acceleration]=(backends[p.acceleration]??0)+1;
        done=p.done;maxHeap=Math.max(maxHeap,performance.memory?.usedJSHeapSize??0);
        p.perf?.fillCounts?.forEach((n,i)=>fill[i]+=n);
        if(run==='interrupt'&&p.saved===16)controller.abort();
       }
      }});
     const elapsed=(performance.now()-started)/1000,bytes=await result.blob.arrayBuffer();
     const {parseTSL}=await import('/tsl.js');
     const parsed=parseTSL(new TextDecoder('shift_jis',{fatal:true}).decode(bytes));
     const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
     let media;
     if((run==='whole'||run==='reference')&&!long){
      const {exportTslInWorker}=await import('/tsl-export-controller.js');
      const blob=await exportTslInWorker({kind:'TSL',bytes},{sourceAudioFile:file});
      media=Array.from(new Uint8Array(await blob.arrayBuffer()));
     }
     return {cell,run,hash,bytes:bytes.byteLength,frames:parsed.frames.length,seconds:parsed.duration,width:parsed.shiftWidth,height:parsed.shiftHeight,
      elapsed,backends,fill,resumed,issues,peakMainJSHeapBytes:maxHeap,kernels:result.paintTimings?.kernelMilliseconds,media,
      tsl:media?Array.from(new Uint8Array(bytes)):undefined};
    }catch(error){if(run==='interrupt'&&error.name==='AbortError')return {cell,run,done,issues};throw error;}
   },{cell,run,long:!!process.env.PAINT_LONG,probeOptions,mode});
   if(record.media){await writeFile(resolve(PAINT_RESULTS,mode+'-'+cell+'.mp4'),Buffer.from(record.media));delete record.media;}
   if(record.tsl){await writeFile(resolve(PAINT_RESULTS,mode+'-'+cell+'.TSL'),Buffer.from(record.tsl));delete record.tsl;}
   results.runs.push(record);
   await writeFile(resolve(PAINT_RESULTS,'results.json'),JSON.stringify(results,null,2));
   console.log(cell,run,record.hash??record.done);
   assert.deepEqual(record.issues,[]);
   if(oracle&&record.hash){
    const expected=oracle.runs.find(r=>r.cell===cell&&r.hash);
    assert.ok(expected,'Missing reference for '+cell);
    for(const key of ['hash','bytes','width','height','frames','seconds'])assert.equal(record[key],expected[key],key);
   }
   if(run==='resume'){
    assert.equal(record.resumed,16);
    assert.equal(record.hash,results.runs.find(r=>r.cell===cell&&r.run==='whole').hash);
   }
  }
  if(!reference)assert.deepEqual(requests,[]);
  await pendingSample;
  await context.close();
 }
}finally{clearInterval(timer);await pendingSample;await browser.close();await new Promise(done=>server.close(done));}
