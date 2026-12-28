import assert from 'node:assert/strict';
import {serve} from './server.mjs';
import {standaloneAndroid} from './install.mjs';
const {chromium,devices}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const local=await serve(),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
try{
 const context=await browser.newContext({...devices['Pixel 7'],serviceWorkers:'block'});
 await context.addInitScript(standaloneAndroid);
 await context.addInitScript(()=>{
  localStorage.setItem('tasl-camera.exposure','off');
  const random=crypto.getRandomValues.bind(crypto);window.draws=0;
  crypto.getRandomValues=a=>{if(a instanceof Uint32Array && a.length===1){a[0]=window.draws++;return a;}return random(a);};
  let source;
  window.pattern=n=>{
   const c=source.getContext('2d');c.fillStyle='white';c.fillRect(0,0,source.width,source.height);
   c.fillStyle='#244';c.fillRect(n*19,20+n*3,60,171);c.strokeStyle='black';c.lineWidth=8;c.beginPath();c.moveTo(0,n*31);c.lineTo(313,220-n*7);c.stroke();
  };
  MediaDevices.prototype.getUserMedia=async()=>{
   source=document.createElement('canvas');source.width=321;source.height=243;window.pattern(0);
   const stream=source.captureStream(25);window.sourceTrack=stream.getVideoTracks()[0];return stream;
  };
  window.showDirectoryPicker=async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('Pictures',{create:true});
  let release;const gate=new Promise(r=>release=r);
  window.release=release;
  const write=FileSystemFileHandle.prototype.createWritable;
  let fail=true;
  FileSystemFileHandle.prototype.createWritable=async function(...args){await gate;if(fail){fail=false;throw new DOMException('test','QuotaExceededError');}return write.apply(this,args);};
 });
 const page=await context.newPage();await page.goto(local.url);
 await page.waitForFunction(()=>document.querySelector('#shutter')&&!document.querySelector('#shutter').hasAttribute('data-capture-unavailable')&&document.querySelector('video').videoWidth>0);
 const t=Date.now();
 const sizes=[17,51,256,35,50,90,47,133];
 for(let i=0;i<8;i++){
   await page.evaluate(i=>{window.pattern(i);sourceTrack.requestFrame?.();},i);
   await page.waitForTimeout(65);
   await page.locator('#size').fill(String(sizes[i]));
   assert.equal(await page.locator('#auto-exposure').count(),0);
   await page.tap('#shutter');
 }
 await page.waitForFunction(()=>document.querySelector('#progress-label').textContent==='保存中　残り8枚');
 assert.ok(await page.locator('#photo-progress').isVisible());
 assert.equal(await page.locator('#photo-progress progress').getAttribute('value'),'3');
 assert.equal(await page.locator('#shutter').getAttribute('data-capture-unavailable'),null);
 await page.evaluate(()=>window.release());
 await page.waitForFunction(()=>document.querySelector('#save-message').textContent.includes('未保存'));
 assert.ok(await page.locator('#photo-progress').isHidden());
 const before=await page.evaluate(async()=>{
   const {record}=await import('/files.js'),{pngBlob}=await import('/png.js');
   const jobs=await record('shots','readonly',s=>s.getAll());
   const list=[];
   async function digest(blob){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).join('.');}
   window.digest=digest;
   for(const j of jobs)list.push([j.filename,await digest(j.blob||await pngBlob(j))]);
   return list;
 });
 assert.equal(before.length,8);const retryStart=Date.now();
 await page.locator('#size').fill('19');
 await page.tap('#shutter'); // retry only
 const deadline=Date.now()+30000;
 while(await page.evaluate(async()=>(await import('/files.js')).record('shots','readonly',s=>s.count()))){
   if(Date.now()>deadline)throw Error('journal was not drained');await page.waitForTimeout(80);
 }
 const stored=await page.evaluate(async()=>{
  const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('Pictures'),list=[];
  for await (const [name,handle] of dir.entries()){
    const file=await handle.getFile(),data=new Uint8Array(await file.arrayBuffer());
    const message=new TextDecoder().decode(data.subarray(41,41+new DataView(data.buffer).getUint32(33)));
    list.push({name,hash:await digest(file),...JSON.parse(message.slice(5))});
  }
  return list.sort((a,b)=>a.name.localeCompare(b.name));
 });
 assert.deepEqual(stored.map(s=>[s.name,s.hash]),before);
 assert.deepEqual(stored.map(s=>s.mode),['legacy','halftone','quality','artisan','paint','shift','aa5','aa5paint']);
 assert.deepEqual(stored.map(s=>s.size),[17,51,256,30,40,80,20,20]);
 assert.deepEqual(stored.map(s=>s.requested),sizes);
 assert.deepEqual(stored.map(s=>s.exposure),Array(8).fill(true));
 assert.equal(await page.evaluate(()=>window.draws),8);
 await page.locator('#photo-progress').waitFor({state:'hidden'});
 console.log(JSON.stringify({totalMs:Date.now()-t,retryMs:Date.now()-retryStart,photos:stored.length,draws:await page.evaluate(()=>window.draws)}));
 console.log('PASS always-on exposure despite old OFF preference; progress for 8 queued photos, live shutter, failure and retry.');
 console.log('PASS eight queued shots, odd-dimension source, separate settings and PNG metadata, complete byte-for-byte replay after forced disk failure, order, no redraw of random mode, no duplicate save.');
}finally{await browser.close();local.close();}
