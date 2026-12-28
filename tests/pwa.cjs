const {browser,host,fs,path}=require('./lib.cjs');
const assert=require('node:assert/strict');
(async()=>{
 const b=await browser(),r=[];
 for(const kind of ['web','camera']){
  const web=kind==='web',urlpath=web?'/mobile/':'/';
  const h=await host(web?'base/web':'base/cam');
  const ctx=await b.newContext({viewport:{width:320,height:740}}),p=await ctx.newPage();
  const failed=[];p.on('response',s=>{if(s.status()>=400)failed.push(new URL(s.url()).pathname)});
  await p.goto(h.url+urlpath);
  await p.evaluate(async()=>{
   await navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'});await navigator.serviceWorker.ready;
   localStorage.setItem('tasl_qa','remember');
   const req=indexedDB.open('tasl_qa',1);req.onupgradeneeded=()=>req.result.createObjectStore('proof');
   await new Promise(ok=>req.onsuccess=()=>{const t=req.result.transaction('proof','readwrite');t.objectStore('proof').put('chapter','confirmed');t.oncomplete=ok});
  });
  await p.reload();
  const old=await p.evaluate(()=>caches.keys());h.change('source/'+kind+'/dist');
  await p.evaluate(async()=>{const r=await navigator.serviceWorker.ready;await r.update()});
  await p.waitForFunction(async()=>!!(await navigator.serviceWorker.ready).waiting,null,{timeout:100000});
  const both=await p.evaluate(()=>caches.keys());
  if(web)await p.evaluate(async()=>{(await navigator.serviceWorker.ready).waiting.postMessage({type:'activate'})});
  const q=await ctx.newPage();await p.close();await q.waitForTimeout(1800);
  let item;
  for(let i=0;i<15;i++){
   await q.goto(h.url+urlpath);await q.waitForTimeout(200);
   item=await q.evaluate(async()=>[await caches.keys(),navigator.serviceWorker.controller?.state]);if(item[0].length===1&&!old.includes(item[0][0]))break;
  }
  console.log('before offline',kind,item,await q.evaluate(async()=>[location.pathname,navigator.serviceWorker.controller?.scriptURL,!!await caches.match('/guide/index.html',{ignoreSearch:true}),!!await caches.match('/engine/aa5.wasm',{ignoreSearch:true})]));
  await ctx.setOffline(true);await q.reload({waitUntil:'domcontentloaded'});
  const result=await q.evaluate(async()=>{
   const guide=await fetch('/guide/index.html').catch(()=>new Response('missing')),wasm=await fetch(document.querySelector('#video-style')?'/aa5.wasm':'/engine/aa5.wasm').catch(()=>new Response('missing'));
   const db=indexedDB.open('tasl_qa');const marker=await new Promise(ok=>db.onsuccess=()=>{const g=db.result.transaction('proof').objectStore('proof').get('confirmed');g.onsuccess=()=>ok(g.result)});
   return {title:document.title,guide:(await guide.text()).includes('8つのモード'),wasm:await WebAssembly.validate(await wasm.arrayBuffer()),marker,setting:localStorage.getItem('tasl_qa'),scroll:document.documentElement.scrollWidth};
  });
  console.log(kind,old,both,item,result,failed.slice(0,5));
  r.push({kind,old,both,item,result,failed});fs.writeFileSync('qa/cache.json',JSON.stringify(r,null,2));
  await ctx.close();h.server.close();
  assert(result.marker==='chapter'&&result.setting==='remember'&&result.guide&&result.wasm&&item[0].length===1);
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)})
