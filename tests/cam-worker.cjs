const {browser,host,fs}=require('./lib.cjs');
(async()=>{
 const b=await browser(),h=await host('source/camera/dist'),p=await b.newPage({serviceWorkers:'block'});
 const failures=[];
 p.on('response',r=>{if(r.status()>=400)failures.push(new URL(r.url()).pathname)});
 await p.goto(h.url);
 const r=await p.evaluate(async()=>{
  const {snapshot,modes}=await import('/shot.js'),{pngBlob,warmPng}=await import('/png.js'),{calibrate,loadFont}=await import('/mode1.js');
  const im=new Image;im.src='/fixture/scene.png';await im.decode();await loadFont();const ramp=calibrate();
  const messages=[];const before=Worker.prototype.postMessage;
  const seen=new Set();
  Worker.prototype.postMessage=function(d,...a){
   if(!seen.has(this)){seen.add(this);this.addEventListener('message',e=>{if(e.data.error||e.data.blob)messages.push(e.data.error||'PNG')})}
   return before.call(this,d,...a);
  }
  warmPng();
  const times=[];
  for(const mode of modes){
   let t=performance.now();const blob=await pngBlob(snapshot(im,im.width,im.height,24,true,ramp,mode));
   times.push([mode,Math.round(performance.now()-t),blob.size]);
  }
  await new Promise(r=>setTimeout(r,100));return {messages,times,workers:seen.size};
 });
 console.log(JSON.stringify({r,failures}));
 fs.writeFileSync('qa/'+(process.argv[2]||'camera-worker')+'.json',JSON.stringify({r,failures},null,2));
 await b.close();h.server.close();
 if(r.messages.filter(v=>v==='PNG').length!==8)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)})

