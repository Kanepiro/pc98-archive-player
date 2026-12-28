// Service engine portability check in a V8 context without DOM, not an APK test.
const vm=require('vm'),fs=require('fs'),cp=require('child_process'),zlib=require('zlib'),assert=require('assert');
const folder=process.argv[2]||'tools/apk/assets',label=process.argv[3]||'fast';
const asset=n=>fs.readFileSync(folder+'/'+n);
const buf=v=>v.buffer.slice(v.byteOffset,v.byteOffset+v.byteLength);
const ctx=(m,sw,sh,w,h,ck='')=>{
 const c=Object.assign(globalThis,{glyphs:buf(asset(m===4?'mode4-atlas30.bin':'shift-atlas20.bin')),packed:buf(zlib.gunzipSync(asset('paint-features-20.gz'))),TASL_WASM:buf(asset('aa5.wasm')),rgba:new ArrayBuffer(sw*sh*4)});
 vm.runInThisContext(asset('engine.js').toString().replace('globalThis.performance={now:()=>Date.now()};',''));c.TASL.init(m,w,h,ck);return c;
};
(async()=>{
for(const file of ['anime','live']){
 const dir='results/'+label+'-android-core-'+file;fs.mkdirSync(dir,{recursive:true});
 const [W,H,N]=file==='anime'?[480,300,20]:[320,480,18];
 for(let m=1;m<=8;m++){
  const cell=m===4?30:m>=5?20:24,w=(m>=4?Math.ceil:Math.round)(W/cell)*2,h=(m>=4?Math.ceil:Math.round)(H/cell);
  const sw=w*(m>=4?cell/2:m===3?6:4),sh=h*(m>=4?cell:m===3?6:4);
  const raw=cp.execFileSync('ffmpeg',['-v','error','-i','tests/'+file+'.mp4','-vf',m>=4?'pad='+sw+':'+sh+':(ow-iw)/2:(oh-ih)/2:white':'scale='+sw+':'+sh,'-pix_fmt','rgba','-f','rawvideo','-'],{maxBuffer:50000000});
  const times=[];let states=[],frames=[],positions=[];
  for(let rep=0;rep<2;rep++){
   let t=performance.now(),v=ctx(m,sw,sh,w,h);
   for(let i=0;i<N;i++){
    if(rep===1&&i===16)v=ctx(m,sw,sh,w,h,v.TASL.snapshot());
    new Uint8Array(v.rgba).set(raw.subarray(sw*sh*4*i,sw*sh*4*(i+1)));v.TASL.run();
    while(!v.result&&!v.failure)await new Promise(r=>setImmediate(r));
    if(v.failure)throw Error(v.failure);
    const payload=Buffer.from(v.result,'latin1');
    if(rep)assert(payload.equals(states[i]),m+' at '+i);
    else{
     states.push(payload);const size=(w+2)*h+3;
     frames.push(payload.subarray(0,size));if(m>=4)positions.push('# TASL_MODE4_OFFSETS '+i+' '+payload.subarray(size).toString('base64')+'\r\n');
     if(m===7)fs.writeFileSync(dir+'/input'+i+'.rgba',new Uint8Array(v.rgba));
    }
   }
   times.push(performance.now()-t);
  }
  let ttl=['','Video conversion','Video conversion - Halftone','Video conversion - Quality','Video conversion - AA Artisan','Video conversion - Closed Fill','Video conversion - Level 6 Shift'][Math.min(6,m)];
  let s=['1.08',N,w,h,1,-1,ttl].join('\r\n')+'\r\n'+(m===2?'# TASL_HALFTONE_PROFILE 2001\r\n':'');
  if(m>=4)s+=(m===4?'# TASL_MODE4_CELL30':'# TASL_SHIFT_GRID 2 20 '+W+' '+H)+'\r\n# TASL_MODE4_TIMING 10 '+N/10+'\r\n';
  s+=positions.join('')+'\f\r\n'+frames.map((_,i)=>i+1+' 6\r\n').join('')+'0 0\r\n\f\r\n';
  fs.writeFileSync(dir+'/'+m+'.TSL',Buffer.concat([Buffer.from(s),...frames,Buffer.from([26])]));
  fs.writeFileSync(dir+'/'+m+'.json',JSON.stringify({coreMs:times,resume16:true,frames:N}));
  console.log(file,m,times.map(Math.round));
 }
}
})().catch(e=>{console.error(e);process.exit(1)})
