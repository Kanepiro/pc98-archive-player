import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from '@playwright/test';

// Inputs are local. Each entry in TSL_FILE_MAP maps a corpus ID to a TSL file.
const {PLAYER_URL,CHROME_PATH,TSL_FILE_MAP,TSL_EVIDENCE,TSL_CDP,TSL_CASE,TSL_RESULTS}=process.env;
if(!PLAYER_URL||!TSL_FILE_MAP||!TSL_EVIDENCE)throw Error('Set PLAYER_URL, TSL_FILE_MAP, and TSL_EVIDENCE. See TSL-COMPATIBILITY.md.');
const readJson=async p=>JSON.parse(await readFile(p,'utf8'));
const [cases,files,gold]=await Promise.all([readJson(join(TSL_EVIDENCE,'cases.json')),readJson(TSL_FILE_MAP),readJson(join(TSL_EVIDENCE,'controlled-Web.json'))]);
const selected=cases.filter(item=>!TSL_CASE||item.id===TSL_CASE);
assert.ok(selected.length,'Unknown corpus ID');
const flags=['--disable-accelerated-2d-canvas','--disable-lcd-text','--font-render-hinting=none','--force-color-profile=srgb'];
const browser=TSL_CDP?await chromium.connectOverCDP(TSL_CDP,{isLocal:true}):await chromium.launch({executablePath:CHROME_PATH,args:flags});
let context;
const results={};
try{
 context=TSL_CDP?browser.contexts()[0]:await browser.newContext();
 context.setDefaultTimeout(180000);
 let page;
 if(TSL_CDP){
  for(const candidate of context.pages()){
   if(candidate.url().startsWith(PLAYER_URL)&&await candidate.evaluate(()=>matchMedia('(display-mode: standalone)').matches)){page=candidate;break;}
  }
  assert.ok(page,'Installed PWA window required in the dedicated QA profile');
  await context.setOffline(true);
  await page.reload();
  assert.ok(await page.evaluate(()=>navigator.serviceWorker.controller&&matchMedia('(display-mode: standalone)').matches));
 }else{
  page=await context.newPage();await page.goto(PLAYER_URL);
  if(process.env.TSL_OFFLINE==='1'){
   await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
   await context.setOffline(true);await page.reload();
   assert.ok(await page.evaluate(()=>!navigator.onLine&&!!navigator.serviceWorker.controller));
  }
 }
 await page.bringToFront();await page.waitForFunction(()=>!!window.playerDiagnostics);
 await page.clock.install({time:new Date('2031-01-01T00:00:00Z')});await page.clock.pauseAt(new Date('2031-01-01T00:01:00Z'));
 for(const item of selected){
  try{
   const path=files[item.id];assert.ok(path,'Missing local file mapping');
   const hash=createHash('sha256');for await(const block of createReadStream(path))hash.update(block);
   assert.equal(hash.digest('hex'),item.sha256,'TSL differs from the verified corpus');
   const cdp=await context.newCDPSession(page);
   try{
    const {root}=await cdp.send('DOM.getDocument');
    const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#file'});
    await cdp.send('DOM.setFileInputFiles',{nodeId,files:[path]});
   }finally{await cdp.detach();}
   const until=Date.now()+180000;let ready=false;
   while(Date.now()<until){
    const status=await page.locator('#status').textContent();
    if(status.includes('再生できません'))throw Error(status);
    if(status.includes('再生でき')&&!await page.locator('#play').isDisabled()){ready=true;break;}
    await new Promise(resolve=>setTimeout(resolve,50));
   }
   assert.ok(ready,'File open timed out');
   await page.evaluate(()=>document.querySelector('#play').click());
   const sample=()=>page.evaluate(async()=>{
    const c=document.querySelector('#screen'),im=c.getContext('2d').getImageData(0,0,c.width,c.height);
    const hash=await crypto.subtle.digest('SHA-256',im.data);
    return {seconds:window.playerDiagnostics.seconds,w:c.width,h:c.height,rgba:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')};
   });
   const target=gold[item.id];let previous=0;
   for(const point of target.points){
    if(point.ms>previous)await page.clock.fastForward(point.ms-previous);
    previous=point.ms;
    const actual=await sample();
    assert.equal(actual.rgba,point.rgba,'Pixels at '+point.ms+' ms');
    assert.deepEqual([actual.w,actual.h],[point.w,point.h]);assert.ok(Math.abs(actual.seconds-point.seconds)<1e-6);
   }
   assert.equal(await page.locator('#status').textContent(),target.end);
   if(item.loop)await page.evaluate(()=>document.querySelector('#stop').click());
   const middle=target.points[Math.floor(target.points.length/2)];
   await page.evaluate(t=>{const s=document.querySelector('#tsl-seek');s.value=t;s.dispatchEvent(new Event('input'));},middle.ms/1000);
   assert.equal((await sample()).rgba,middle.rgba,'Backward seek');
   results[item.id]={pass:true};
  }catch(e){results[item.id]={pass:false,error:e.message};}
  console.log(item.id,results[item.id].pass?'PASS':results[item.id].error);
 }
 if(TSL_RESULTS)await writeFile(TSL_RESULTS,JSON.stringify(results,null,2));
 assert.ok(Object.values(results).every(r=>r.pass),'Compatibility checks failed');
}finally{if(TSL_CDP&&context)await context.setOffline(false);await browser.close();}
