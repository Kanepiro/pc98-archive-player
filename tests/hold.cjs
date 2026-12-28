const {browser}=require('./lib.cjs');
(async()=>{
 const b=await browser(),p=await b.newPage({serviceWorkers:'block'});await p.goto(process.argv[2]);await p.waitForFunction(()=>document.querySelector('#video-style')?.onchange!=null);console.log('ready');
 process.stdin.resume();await new Promise(ok=>process.stdin.on('end',ok));await b.close();
})().catch(e=>{console.error(e);process.exit(1)})
