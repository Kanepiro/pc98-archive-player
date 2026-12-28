const {browser,host,fs,path}=require('./lib.cjs'),assert=require('node:assert/strict');
(async()=>{
 const b=await browser(),h=await host('source/web/dist'),p=await b.newPage({serviceWorkers:'block'});
 const report={};
 await p.goto(h.url);await p.click('#tab-converter');
 await p.evaluate(()=>document.querySelector('#video-file').replaceWith(document.querySelector('#video-file').cloneNode()));
 await p.setInputFiles('#video-file','tests/anime.mp4');
 for(const conversionMode of ['aa5','aa5paint','shift','paint','quality','legacy','halftone','artisan']){
  const data=await p.evaluate(async conversionMode=>{
   const {convertVideo}=await import('/video-to-tsl.js'),{deleteCheckpoint}=await import('/tsl-checkpoint.js');
   await deleteCheckpoint();
   const input=document.querySelector('#video-file').files[0],c=new AbortController(),issues=[];
   const opts={conversionMode,sourceGrid:true,fps:10,native16:['legacy','quality','halftone'].includes(conversionMode),mode4CellSize:conversionMode==='artisan'?30:['quality','legacy','halftone'].includes(conversionMode)?undefined:20,fit:'contain',onCheckpointIssue:e=>issues.push(e.message)};
   const digest=async o=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await o.blob.arrayBuffer()))).join('.');
   let aborted=false,resume=0,saved=0;
   try{await convertVideo(input,{...opts,signal:c.signal,onProgress:x=>{if(x.saved===16){saved=x.saved;c.abort()}}})}catch(e){if(e.name!=='AbortError')throw e;aborted=true}
   const out=await convertVideo(input,{...opts,onProgress:x=>{if(x.phase==='resumed')resume=x.done}});
   await deleteCheckpoint();const full=await convertVideo(new File([input],"full-"+input.name,{type:input.type}),{...opts,onProgress:v=>{if(v.phase==="resumed")throw Error("fresh reference required")}});await deleteCheckpoint();
   return {saved,resume,aborted,issues,sameOutput:(await digest(full))===(await digest(out)),frames:out.plan.count};
  },conversionMode);
  report[conversionMode]=data;console.log(conversionMode,JSON.stringify(data));fs.writeFileSync('qa/resume.json',JSON.stringify(report,null,2));
 }
 report.faults=await p.evaluate(async()=>{
  const {convertVideo}=await import('/video-to-tsl.js');
  const input=document.querySelector('#video-file').files[0],opts={conversionMode:'aa5paint',sourceGrid:true,mode4CellSize:20,fps:10,fit:'contain'};
  let corrupt='',warning='';
  try{await convertVideo(new File(['broken'],'bad.mp4',{type:'video/mp4'}),opts)}catch(e){corrupt=e.message}
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){throw new DOMException('quota test','QuotaExceededError')};
  try{let r=await convertVideo(new File([input],"disk-"+input.name,{type:input.type}),{...opts,onCheckpointIssue:e=>warning=e.name+' '+e.message});return {corrupt,warning,completed:r.plan.count}}finally{IDBObjectStore.prototype.put=put}
 });
 console.log(report.faults);fs.writeFileSync('qa/resume.json',JSON.stringify(report,null,2));
 await p.close();await b.close();h.server.close();
 assert(report.faults.corrupt&&report.faults.warning);for(const [m,x] of Object.entries(report))if(m!=='faults')assert(x.aborted&&x.resume===16&&x.sameOutput&&!x.issues.length,m)
})().catch(e=>{console.error(e);process.exit(1)})


