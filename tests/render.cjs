const {browser,host,fs,path}=require('./lib.cjs'),assert=require('node:assert/strict');
const {execFileSync}=require('child_process');
const target=process.argv[2]||'web',dest='out/検証/比較/'+target;
(async()=>{
 const h=await host('base/web'),b=await browser(),p=await b.newPage({serviceWorkers:'block'});
 await p.goto(h.url);fs.mkdirSync(dest,{recursive:true});
 const log=[];
 for(const clip of ['anime','live'])for(let i=1;i<=8;i++){
  const names=['base','final'].map((label,j)=>{
   const win=target==='windows',android=target==='android';
   const sub=android?['initial','candidate'][j]+'-android-core-'+clip:((!j&&i>6&&win)?'snap':label)+'-'+target+'-'+clip+(win?'-auto':'');
   return 'results/'+sub+'/'+i+'.TSL';
  });
  if(!names.every(n=>fs.existsSync(n))){console.log('absent',names);continue}
  const result=await p.evaluate(async({payload,keep})=>{
   const {parseTSLBytes,drawTSL,tslFrameAt}=await import('/tsl.js'),{ensureTaslFont}=await import('/tasl-font.js');
   const docs=payload.map(data=>parseTSLBytes(Uint8Array.from(atob(data),c=>c.charCodeAt(0))));
   let canvases=[];
   for(const d of docs){
    if(d.shiftProfile)await (await import('/tsl-shift-grid.js')).ensureShiftAtlas(d.mode4CellSize);
    else if(d.halftoneProfile)await (await import('/tsl-halftone-raster.js')).ensureHalftoneAtlas(d.native16);
    else if(d.mode4CellSize)await (await import('/tsl-mode4-small.js')).ensureSmallAtlas(d.mode4CellSize);
    else await ensureTaslFont();
    const c=document.createElement('canvas');drawTSL(c,d,tslFrameAt(d,d.duration));canvases.push(c);
   }
   const [a,b]=docs,[x,y]=canvases;
   if(a.duration!==b.duration||a.frames.length!==b.frames.length||x.width!==y.width||x.height!==y.height)throw Error('mismatch');
   const comp=document.createElement('canvas');comp.width=x.width*2;comp.height=x.height;
   const g=comp.getContext('2d',{willReadFrequently:true}),images=[],delta=[],edges=[[],[]],motion=[[],[]],prev=[];
   for(let k=0;k<a.frames.length;k++){
    for(let q=0;q<2;q++){
     const d=docs[q],n=tslFrameAt(d,(k+.5)/10);
     if(n!==k||Math.abs(d.schedule[k].start-k/10)>1e-6)throw Error('time');
     drawTSL(canvases[q],d,n);g.drawImage(canvases[q],x.width*q,0);
    }
    const pixels=g.getImageData(0,0,comp.width,comp.height).data;
    let diff=0,pix=x.width*x.height;
    for(let q=0;q<2;q++){
     let e=0,m=0;const cur=new Uint8Array(pix);
     for(let r=0;r<x.height;r++)for(let col=0;col<x.width;col++){
      const ix=r*x.width+col,off=(r*comp.width+col+q*x.width)*4+1,c=cur[ix]=pixels[off];
      if(col&&r)e+=Math.abs(c-cur[ix-1])+Math.abs(c-cur[ix-x.width]);
      if(prev[q])m+=Math.abs(c-prev[q][ix]);if(q)diff+=Math.abs(c-pixels[off-x.width*4]);
     }
     edges[q].push(e/pix);if(k)motion[q].push(m/pix);prev[q]=cur;
    }
    delta.push(diff/pix);
    if(keep)images.push(comp.toDataURL().split(',')[1]);
   }
   if(docs.some(d=>tslFrameAt(d,d.duration)!==d.frames.length-1))throw Error('end');
   return {count:a.frames.length,seconds:a.duration,width:x.width,height:x.height,images,delta,edges,motion};
  },{payload:names.map(n=>fs.readFileSync(n).toString('base64')),keep:clip==='anime'});
  const {images,...stats}=result;
  if(images.length){
   const dir='qa/frames/'+target+i;fs.mkdirSync(dir,{recursive:true});
   images.forEach((x,k)=>fs.writeFileSync(dir+'/'+String(k).padStart(2,'0')+'.png',Buffer.from(x,'base64')));
   fs.copyFileSync(dir+'/02.png',dest+'/'+i+'.png');
   execFileSync('ffmpeg',['-loglevel','error','-y','-framerate','10','-i',dir+'/%02d.png','-i','tests/anime.mp4','-map','0:v','-map','1:a','-c:a','copy','-c:v','libx264','-crf','13','-threads','2','-pix_fmt','yuv420p','-movflags','+faststart',dest+'/'+i+'.mp4']);
  }
  console.log(clip,i,stats.count,stats.width,stats.height,Math.max(...stats.delta).toFixed(2));
  log.push({clip,mode:i,...stats});
  fs.writeFileSync('qa/render-'+target+'.json',JSON.stringify(log,null,1));
 }
 await b.close();h.server.close();assert.equal(log.length,16)
})().catch(e=>{console.error(e);process.exit(1)})
