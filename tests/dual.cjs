const {browser,host,fs,path}=require('./lib.cjs');
const assert=require('node:assert/strict');
const [product='web',base='',run='proof']=process.argv.slice(2);
const save=(n,b)=>fs.writeFileSync(n,Buffer.from(b.split(',').pop(),'base64'));
(async()=>{
 const cam=product==='camera',b=await browser(product==='windows'),ctx=await b.newContext({viewport:{width:320,height:750},serviceWorkers:'block',acceptDownloads:true});
 const h=base?null:await host('source/'+product+'/dist'),url=base||h.url;
 const p=await ctx.newPage();p.setDefaultTimeout(90000);p.on('pageerror',e=>console.log('UI error',e.message));
 if(cam){
  await p.goto(url);await p.screenshot({path:'source/guide/camera.png',fullPage:true});
  const r=await p.evaluate(async()=>{
   const {snapshot,modes,drawMode,nearestSize}=await import('/shot.js'),{firstFrame}=await import('/still.js'),{pngBlob}=await import('/png.js'),{writePNG}=await import('/files.js'),{SurfacePaintConverter}=await import('/engine/paint-converter.js'),{preparePaint}=await import('/paint-photo.js'),{correctExposure}=await import('/exposure.js');
   const im=new Image();im.src='/fixture/scene.png';await im.decode();
   const check=x=>{if(!x)throw Error('check failed')};
   const dist=Object.fromEntries(modes.map(k=>[k,0]));let calls=0;
   for(let i=0;i<8000;i++)dist[drawMode(modes,word=>{calls++;word[0]=i})]++;
   check(calls===8000&&Object.values(dist).every(n=>n===1000));
   const make=m=>snapshot(im,im.width,im.height,47,true,undefined,m);
   const a=await firstFrame(make('aa5')),b=await firstFrame(make('aa5paint'));
   await firstFrame(make('shift'));const c=await firstFrame(make('aa5paint'));
   check(JSON.stringify(b)===JSON.stringify(c));check(JSON.stringify(a.offsets)===JSON.stringify(b.offsets));
   const s=make('aa5paint');correctExposure(s.image.data,true);
   const {paintLuma}=await preparePaint(s.image,s.columns/2,s.rows,20,true);
   const tone=new SurfacePaintConverter({convertAccelerated:async()=>a.lines.join('\r\n')+'\r\n'},20);
   const filled=await tone.convertAccelerated([],s.columns,s.rows,{paintLuma});
   check(filled===b.lines.join('\r\n')+'\r\n');
   const begin=performance.now(),queue=['aa5paint','legacy','halftone','aa5'].map((m,i)=>pngBlob(make(m)).then(blob=>({blob,ms:performance.now()-begin})));
   const burst=await Promise.all(queue),png=burst[0].blob;
   const folder=await navigator.storage.getDirectory();
   let rejected=false;try{await writePNG({getFileHandle:async()=>{throw new DOMException('denied','NotAllowedError')}},'test.png',png)}catch{rejected=true}
   await writePNG(folder,'test.png',png);await writePNG(folder,'test.png',png);let n=0;
   for await(let name of folder.keys())if(name.startsWith('test'))n++;
   check(rejected&&n===1&&s.size===20&&s.requested===47&&nearestSize('legacy',47)===47);
   return {dist,calls,firstFrameIndependent:true,mode5Oracle:true,burst:burst.map(v=>v.ms),retry:n,requested:47,actual:s.size};
  });
  console.log(r);fs.writeFileSync('qa/camera-check.json',JSON.stringify(r,null,2));
 }else{
  await p.goto(url);await p.click('#tab-converter');
  const sel='#video-style';
  await p.selectOption(sel,'shift');await p.selectOption('#video-mode4-size','80');
  await p.selectOption(sel,'aa5paint');assert.equal(await p.inputValue('#video-mode4-size'),'20');
  await p.selectOption(sel,'shift');assert.equal(await p.inputValue('#video-mode4-size'),'80');
  const opts=await p.locator(sel+' option').allTextContents();assert.equal(opts.length,8);
  const widths=[];
  for(let i=0;i<8;i++){
   await p.selectOption(sel,{index:i});widths.push(await p.evaluate(()=>{
    const s=document.querySelector('#video-style'),c=document.createElement('canvas').getContext('2d');c.font=getComputedStyle(s).font;
    return [s.clientWidth,Math.round(c.measureText(s.selectedOptions[0].text).width),document.body.scrollWidth,document.querySelector('#mode-description').innerText];
   }));
  }
  await p.setInputFiles('#video-file','tests/anime.mp4');await p.selectOption('#video-mode','pc98');await p.selectOption(sel,'aa5paint');
  await p.waitForFunction(()=>!document.querySelector('#convert-tsl').disabled);
  await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:'qa/'+product+'-320.png',fullPage:true});
  await p.setViewportSize({width:product==='windows'?1080:390,height:850});
  await p.screenshot({path:'qa/'+product+'-settings.png',fullPage:true});
  const reports=[];
  for(const [m,id]of [[7,'aa5'],[8,'aa5paint']]){
   await p.selectOption(sel,id);
   await p.check('#video-direct-mp4');const t=Date.now();
   await p.click('#convert-tsl');
   await p.waitForFunction(()=>!document.querySelector('#convert-tsl').disabled,null,{timeout:150000});
   const report=await p.evaluate(async()=>{
    const read=url=>new Promise(async(ok,no)=>{try{const blob=await (await fetch(url)).blob(),r=new FileReader;r.onload=()=>ok(r.result);r.readAsDataURL(blob)}catch(e){no(e)}});
    const a=document.querySelector('#tsl-download'),b=document.querySelector('#direct-mp4-download');
    return {status:document.querySelector('#converter-status').innerText,detail:document.querySelector('#converter-detail').innerText,tsl:a.href?await read(a.href):null,mp4:!b.hidden&&b.href?await read(b.href):null};
   });
   const {tsl,mp4,...summary}=report;console.log(product,m,summary);reports.push({...summary,ms:Date.now()-t,mp4:!!mp4});
   if(tsl)save('qa/'+product+'-ui-'+m+'.TSL',tsl);
   if(mp4)save('qa/'+product+'-ui-'+m+'.mp4',mp4);
   if(!tsl)break;
   if(m===8){
    await p.screenshot({path:'qa/'+product+'-done.png',fullPage:true});
    await p.click('#preview-tsl');
    await p.waitForTimeout(300);await p.screenshot({path:'qa/'+product+'-player.png'});
   }
  }
  fs.writeFileSync('qa/'+product+'-'+run+'.json',JSON.stringify({opts,widths,reports},null,2));
 }
 await b.close();if(h)h.server.close();
})().catch(e=>{console.error(e);process.exit(1)})
