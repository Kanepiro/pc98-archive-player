import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname,resolve,sep} from 'node:path';

const {PREVIOUS_DIST,PAINT_CLIP,CHROME_PATH,PAINT_UPDATE_RESULT}=process.env;
let root=resolve(PREVIOUS_DIST);
const types={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.css':'text/css','.html':'text/html','.webmanifest':'application/manifest+json','.otf':'font/otf'};
const server=createServer(async(req,res)=>{
 try{
  const name=new URL(req.url,'http://localhost').pathname;
  const file=resolve(root,'.'+decodeURIComponent(name),name.endsWith('/')?'index.html':'');
  assert.ok(file.startsWith(root+sep));
  const body=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-cache'});res.end(body);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const browser=await chromium.launch({executablePath:CHROME_PATH});
try{
 const context=await browser.newContext(),page=await context.newPage();
 await page.goto('http://127.0.0.1:'+server.address().port+'/mobile/');
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 assert.ok(['0.3.52','0.3.53'].includes(await page.evaluate(()=>window.playerDiagnostics?.version)));
 assert.equal(await page.locator('#advanced-settings').count(),0);
 const oldCaches=await page.evaluate(async()=>{
  const cp=await import('/tsl-checkpoint.js');
  const job={id:'legacy-before-update',signature:'prior-settings',engineVersion:2,identity:'prior-video'};
  await cp.beginCheckpoint(job);await cp.appendCheckpoint(job,0,['ABCD\r\n\f\r\n']);
  const paint={id:'paint-before-update',signature:'paint-settings',engineVersion:55020,identity:'paint-video'};
  await cp.beginCheckpoint(paint);await cp.appendCheckpoint(paint,0,['PAINT\r\n\f\r\n'],{engine:55020});
  return caches.keys();
 });
 root=resolve('dist');await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update();});
 await page.locator('#update').click({timeout:90000});
 await page.waitForFunction(()=>window.playerDiagnostics?.version==='0.3.53'&&document.querySelector('#advanced-settings'));
 await context.setOffline(true);await page.reload();
 await page.click('#tab-converter');await page.selectOption('#video-style','shift');
 await page.selectOption('#video-mode','pc98');await page.selectOption('#video-mode4-size','20');await page.setInputFiles('#video-file',PAINT_CLIP);
 await page.click('#convert-tsl');
 await page.waitForFunction(()=>document.querySelector('#converter-status').textContent==='変換が完了しました',null,{timeout:120000});
 const current=await page.evaluate(async()=>{
  const cp=await import('/tsl-checkpoint.js'),old=await cp.readCheckpoint('prior-settings');
  const paint=await cp.readCheckpoint('paint-settings',true),shift=await cp.readCheckpointSummary();
  return {caches:await caches.keys(),online:navigator.onLine,controller:!!navigator.serviceWorker.controller,
   legacyJob:old.job.id,legacyChunk:await old.chunks[0].blob.text(),paintJob:paint.job.id,
   paintChunk:await paint.chunks[0].blob.text(),paintEngine:paint.qualityState.engine,shiftEngine:shift.engineVersion,done:shift.done};
 });
 assert.equal(current.online,false);assert.ok(current.controller);assert.equal(current.legacyJob,'legacy-before-update');
 assert.equal(current.legacyChunk,'ABCD\r\n\f\r\n');assert.equal(current.shiftEngine,63020);assert.ok(current.done>0);
 assert.equal(current.paintJob,'paint-before-update');assert.equal(current.paintChunk,'PAINT\r\n\f\r\n');assert.equal(current.paintEngine,55020);
 assert.ok(oldCaches.every(k=>!current.caches.includes(k)));
 await writeFile(PAINT_UPDATE_RESULT,JSON.stringify({oldCaches,...current},null,2));
}finally{await browser.close();await new Promise(done=>server.close(done));}
