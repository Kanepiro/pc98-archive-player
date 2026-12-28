const {browser,host,fs,path}=require('./lib.cjs');
const [label='final',modes='12345678',kind='web',url='']=process.argv.slice(2);
const file='qa/rep/'+label+'-'+kind+'-full.json';
(async()=>{
 const b=await browser(kind==='windows'),report=[],ids=JSON.parse(fs.readFileSync('source/guide/modes.json'));let failed=false;
 for(const m of modes.split('').map(Number)){
  const h=url?null:await host(label==='base'?(m<7?'base/web':'snap/web'):'source/web/dist');
  const p=await b.newPage({serviceWorkers:'block',viewport:{width:390,height:820}});
  p.setDefaultTimeout(120000);p.on('pageerror',e=>console.log(m,e.message));
  await p.goto(url||h.url);await p.click('#tab-converter');
  await p.evaluate(()=>{
   window.stages=[];const status=document.querySelector('#converter-status'),orig=URL.createObjectURL;
   new MutationObserver(()=>stages.push([performance.now(),status.innerText])).observe(status,{childList:true,subtree:true});
   URL.createObjectURL=function(obj){if(obj instanceof Blob&&!(obj instanceof File))stages.push([performance.now(),obj.type,obj.size]);return orig.call(URL,obj)}
  });
  try{
   const record=await p.evaluate(()=>{window.t0=performance.now();return t0});
   await p.setInputFiles('#video-file','tests/anime.mp4');await p.waitForFunction(()=>!document.querySelector('#convert-tsl').disabled);
   await p.selectOption('#video-mode','pc98');await p.selectOption('#video-style',ids[m-1].id);
   if([4,5,6].includes(m))await p.selectOption('#video-mode4-size',m===4?'30':'20');
   await p.check('#video-direct-mp4');
   const analyze=await p.evaluate(()=>performance.now());
   await p.click('#auto-tune');
   await p.waitForFunction(()=>document.querySelector('#auto-tune').textContent.includes('おまかせ')&&!document.querySelector('#convert-tsl').disabled);
   const tuned=await p.evaluate(()=>[performance.now(),document.querySelector('#auto-tune-status').textContent]);
   await p.click('#convert-tsl');
   await p.waitForFunction(()=>!document.querySelector('#convert-tsl').disabled);
   const last=await p.evaluate(async()=>{
    const a=document.querySelector('#tsl-download'),v=document.querySelector('#direct-mp4-download'),status=document.querySelector('#converter-status').innerText;
    const ready=performance.now();
    let bytes=[],urls=[];
    const storage=await navigator.storage.getDirectory();
    for(const [item,name] of [[a,'full.TSL'],[v,'full.mp4']]){
     if(!item.href||item.hidden)continue;
     const blob=await (await fetch(item.href)).blob();
     const handle=await storage.getFileHandle(name,{create:true});const w=await handle.createWritable();await w.write(blob);await w.close();bytes.push((await handle.getFile()).size);
     const r=new FileReader();urls.push(await new Promise(ok=>{r.onload=()=>ok(r.result);r.readAsDataURL(blob)}));
    }
    const ms=performance.now()-t0;
    return {status,ms,ready:ready-t0,bytes,urls,storage:(await navigator.storage.estimate()).usage,heap:performance.memory?.usedJSHeapSize,stages:stages.map(([t,...d])=>[Math.round(t-t0),...d])}
   });
   const {urls,...result}=last;
   if(urls.length<2)failed=true;
   urls.forEach((s,i)=>fs.writeFileSync('qa/rep/'+label+'-'+kind+'-ui-'+m+(i?'.mp4':'.TSL'),Buffer.from(s.split(',')[1],'base64')));
   report.push({mode:m,selectionMs:analyze-record,tuneMs:tuned[0]-analyze,tuneResult:tuned[1],...result});
   console.log(label,m,Math.round(last.ms),last.bytes,Math.round(tuned[0]-analyze),last.status);
  }catch(e){failed=true;console.log(m,e.message.slice(0,200));report.push({mode:m,error:e.message.slice(0,160)})}
  fs.writeFileSync(file,JSON.stringify(report,null,2));await p.close();h?.server.close();
 }
 await b.close();process.exitCode=failed?1:0;
})().catch(e=>{console.error(e);process.exit(1)})
