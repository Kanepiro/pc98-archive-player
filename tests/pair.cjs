const {browser,host,fs,path}=require('./lib.cjs');
const [task='snap',kind='web',file='anime',range='12345678',trials='2',url='',gpu='']=process.argv.slice(2);
const cam=kind==='camera';let folder;
const list=JSON.parse(fs.readFileSync('source/guide/modes.json'));
const save=(name,data)=>fs.writeFileSync(folder+'/'+name,Buffer.from(data.split(',').pop(),'base64'));
(async()=>{
const b=await browser(gpu==='auto'),ctx=await b.newContext({serviceWorkers:'block',viewport:{width:320,height:780}});
let failures=0;
for(let m of [...range].map(Number))for(let label of m%2?['before','after']:['after','before']){
 folder='results/'+(label==='before'?'ref':'rc')+'-'+kind+'-'+file;
 fs.mkdirSync(folder,{recursive:true});
 let version=['base','before'].includes(label)?m>6?'snap':'base':label;
 let dir=version==='base'?cam?'base/cam':'base/web':version==='snap'?'snap/'+kind:'source/'+kind+'/dist';
 const h=url?null:await host(dir);const p=await ctx.newPage();
 if(gpu==='cpu')await p.route('**/api/shift/match/**',r=>r.abort());if(gpu==='cpu')await p.route('**/health/**',r=>r.fulfill({json:{}}));p.on('pageerror',e=>console.log('PAGE',e.message.slice(0,200)));
 try{
  await p.goto(url||h.url,{waitUntil:'domcontentloaded'});
  if(!cam)await p.waitForFunction(()=>document.getElementById('video-style')?.onchange!=null,null,{timeout:6000});
  const mp4=path.resolve('tests/'+file+'.mp4');
  if(!cam)await p.evaluate(()=>document.querySelector('#video-file').replaceWith(document.querySelector('#video-file').cloneNode()));if(!cam)await p.setInputFiles('input[type=file][accept*="mp4"]',mp4,{timeout:5000});
  const test=await p.evaluate(async({cam,m,mode,trials,file,version,kind})=>{
   const bloburl=b=>new Promise(ok=>{const r=new FileReader;r.onload=()=>ok(r.result);r.readAsDataURL(b)});
   const clocks=[],checks=[];
   let out,img,meta,prev,extra;
   if(cam){
    const [{snapshot},{pngBlob},{calibrate,loadFont},{firstFrame}]=await Promise.all(['shot','png','mode1','still'].map(n=>import('/'+n+'.js')));
    const src=new Image;src.src='/fixture/'+file+'.png';await src.decode();await loadFont();const ramp=calibrate();
    const make=()=>snapshot(src,src.width,src.height,24,true,ramp,mode); if(version==='after'){(await import('/png.js')).warmPng?.();await new Promise(r=>setTimeout(r,300));}
    for(let i=0;i<trials;i++){
     const t=performance.now(),shot=make(),stamps={};
     const png=await pngBlob(shot,s=>stamps[s]=performance.now()-t);
     const ready=performance.now()-t;
     const folder=await navigator.storage.getDirectory(),handle=await folder.getFileHandle('m'+m+'.png',{create:true}),w=await handle.createWritable();await w.write(png);await w.close();
     clocks.push({ready,ms:performance.now()-t,...stamps});if(i===0)img=await bloburl(png);
     meta={size:shot.size,w:src.width,h:src.height,mode};
    }
    if(m>=7){const {lines,offsets}=await firstFrame(make());extra={lines,offsets:Array.from(offsets)};}
   }else{
    const native=kind==='windows',entry=native?new URL(document.querySelector('script[src*="app.js"]').src).pathname.replace(/\/app.js.*/,'/'):'/';
    const {convertVideo}=await import(entry+'video-to-tsl.js'),{parseTSLBytes,drawTSL}=await import(entry+'tsl.js');
    const video=document.querySelector('input[type=file][accept*="mp4"]').files[0];
    for(let i=0;i<trials;i++){
     const start=performance.now();let last;const audit=[];let sums={};
     const options={conversionMode:mode,sourceGrid:true,fps:10,native16:m<4,mode4CellSize:m===4?30:m>4?20:undefined,fit:'contain',onCheckpointIssue:e=>{throw e},onProgress:p=>{
      if(p.phase==='resumed')throw Error('checkpoint not isolated');
      if(p.phase!=='converting')return;last=p;for(let [k,v]of Object.entries(p.perf||{}))if(typeof v==='number'&&k.endsWith('Ms'))sums[k]=(sums[k]||0)+v;
      audit.push([p.done,p.seconds,p.saved]);
     }};
     const id=new File([video],'clip-'+i+'-'+m+'.mp4',{type:video.type});
     const frames=[];
     if(version==='oracle'&&m===8){
      const post=Worker.prototype.postMessage;
      Worker.prototype.postMessage=function(d,...a){if(d.options?.conversionMode==='aa5paint' && d.pixels)frames.push(new Blob([d.pixels]));return post.call(this,d,...a)};
     }
     const res=await convertVideo(id,options);if(frames.length)extra=await Promise.all(frames.map(bloburl));
     const ready=performance.now()-start,root=await navigator.storage.getDirectory(),handle=await root.getFileHandle('m'+m+'.TSL',{create:true}),w=await handle.createWritable();await w.write(res.blob);await w.close();
     const ms=performance.now()-start;
     const bytes=new Uint8Array(await res.blob.arrayBuffer()),d=parseTSLBytes(bytes);
     if(d.frames.length!==res.plan.count||audit.length!==d.frames.length||bytes.at(-1)!==26)throw Error('frame check failed');
     clocks.push({ms,ready,sums,backend:last.acceleration,paint:res.paintTimings,frames:d.frames.length});
     if(!i){
      const c=document.createElement('canvas');if(d.halftoneProfile)await (await import(entry+'tsl-halftone-raster.js')).ensureHalftoneAtlas(d.native16);
      drawTSL(c,d,0);img=c.toDataURL();
      out=await bloburl(res.blob);meta={frameCount:d.frames.length,duration:d.duration,width:d.width,height:d.height,audit,backend:last.acceleration};
     }
    }
   }
   return {clocks,meta,img,out,extra};
  },{cam,m,mode:list[m-1].id,file,trials:+trials,version,kind});
  const {img,out,extra,...rest}=test;
  if(img)save(m+'.png',img);if(out)save(m+'.TSL',out);if(Array.isArray(extra))extra.forEach((v,i)=>save("input"+i+".rgba",v));else if(extra)fs.writeFileSync(folder+'/'+m+'.state',JSON.stringify(extra));
  fs.writeFileSync(folder+'/'+m+'.json',JSON.stringify(rest,null,2));console.log(folder,m,test.clocks.map(c=>Math.round(c.ms)),test.meta.backend||'');
 }catch(e){failures++;console.log(m,e.stack.slice(0,700));}
 await p.close();if(h)h.server.close();
}
await b.close();process.exitCode=failures?1:0;
})().catch(e=>{console.error(e);process.exit(1)})



