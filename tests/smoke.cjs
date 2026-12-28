const {browser,host,fs,path}=require('./lib.cjs'),assert=require('node:assert/strict');
(async()=>{
 const b=await browser(),report={guide:[],legacy:[],cache:[]};
 const update=()=>fs.writeFileSync('qa/smoke.json',JSON.stringify(report,null,2));
 for(const [product,dir]of [['web','source/web/dist'],['camera','source/camera/dist'],['windows','qa/check/TASL-PC-Boost/app']]){
  const h=await host(dir),p=await b.newPage({viewport:{width:320,height:720},serviceWorkers:'block'});
  for(const width of [320,390,1100]){
   await p.setViewportSize({width,height:720});await p.goto(h.url+'/guide/index.html');
   let r=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,bad:[...document.images].filter(i=>!i.naturalWidth).map(i=>i.src),modes:document.querySelectorAll('.mode img').length,draft:document.body.innerText.includes('原稿'),desc:document.querySelector('.mode:nth-child(3) p')?.innerText,links:[...document.querySelectorAll('a[href^="#"]')].filter(a=>!document.querySelector(a.hash)).length}));
   if(product==='web'&&width===320)await p.screenshot({path:'qa/guide-mobile.png'});
   report.guide.push({product,width,...r});update();assert.equal(r.scroll,width);assert(!r.links&&!r.bad.length&&!r.draft&&r.modes===8);
  }
  if(product!=='camera'){
   await p.goto(h.url);
   for(const file of [...process.argv.slice(2),'base/web/ContinuityTest.MMS','results/final-web-anime/8.TSL']){
    const kind=path.extname(file).slice(1).toUpperCase();await p.setInputFiles('#file',file);
    await p.waitForFunction(([kind,name])=>document.querySelector('#kind').innerText===kind&&document.querySelector('#filename').textContent===name,[kind,path.basename(file)],{timeout:20000});
    if(kind!=='MAG'){
     await p.click('#play');await p.waitForTimeout(450);if(await p.isEnabled('#stop'))await p.click('#stop');
     if(kind==='TSL')await p.evaluate(()=>{const s=document.querySelector('#tsl-seek');s.value=Number(s.max)*.65;s.dispatchEvent(new Event('input'))});
    }
    const r=await p.evaluate(()=>{const c=document.querySelector('#screen');return {screen:[c.width,c.height],bytes:c.toDataURL().length,status:document.querySelector('#status')?.textContent}});
    report.legacy.push({product,kind,...r});update();console.log(product,kind,r.bytes);
   }
  }
  await p.close();h.server.close();
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)})
