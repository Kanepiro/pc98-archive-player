const {fs,browser,host}=require('./lib.cjs');
(async()=>{
 const b=await browser();
 for(const kind of ['windows','web','camera']){
 const h=await host('source/'+kind+'/dist');
 const cam=kind==='camera',wide=kind==='windows';
 const p=await b.newPage({...(cam?{isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 15; Pixel) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'}:{}),viewport:{width:wide?1110:390,height:wide?830:840},serviceWorkers:'block'});
 p.on('pageerror',e=>console.log(e.message));
 if(cam)await p.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
   const c=document.createElement('canvas');c.width=720;c.height=1140;
   const im=new Image();im.src='/fixture/scene.png';await im.decode();
   const ctx=c.getContext('2d');function draw(){ctx.fillStyle='#fffaef';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(im,-500,60,1720,1090)}draw();setInterval(draw,200);
   return c.captureStream(10);
  }});
 });
 await p.goto(h.url);
 if(!cam){
  await p.click('#tab-converter');await p.setInputFiles('#video-file','tests/anime.mp4');await p.selectOption('#video-mode','landscape');await p.selectOption('#video-style','aa5paint');
  await p.waitForFunction(()=>!document.querySelector('#convert-tsl').disabled);
  await p.evaluate(()=>scrollTo(0,0));
 }else{await p.waitForSelector('#shutter');await p.waitForTimeout(1800);}
 await p.screenshot({path:'source/guide/'+(cam?'shutter':kind)+'.png',fullPage:!cam});console.log(kind,await p.title());
 await p.close();h.server.close();
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)})
