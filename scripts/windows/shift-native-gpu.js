// Host kernels consume the original 8x8 luminance samples and checkpoint history.
export class SurfaceGPU{
 constructor(){this.unavailable=new Map();}
 async match(gray,cols,rows,cell,options,previous,scene,outline){
  const n=cols*rows,paint=outline!==undefined,prior=previous?.cols===cols&&previous.rows===rows&&(scene===undefined||scene===previous.scene);
  const data=new Uint8Array(280+86*n);
  new Uint32Array(data.buffer,0,6).set([cols,rows,cell,Number(paint),Number(!!prior),1]);
  const {contrast=1,brightness=0,gamma=1}=options;
  for(let i=0;i<256;i++)data[24+i]=Math.round(255*Math.pow(Math.min(1,Math.max(0,((i-127.5)*contrast+127.5+brightness*2.55)/255)),gamma));
  data.set(gray,280);
  let at=280+64*n;
  if(outline===null)data.fill(1,at,at+n);
  else if(paint)for(let i=0;i<n;i++)data[at+i]=Number(outline[i]==='　');
  at+=n;
  if(prior){data.set(previous.fillLevels,at);data.set(previous.signatures,at+n);
   if(previous.ids){const dest=new DataView(data.buffer);for(let i=0;i<n;i++)dest.setUint32(at+17*n+4*i,previous.ids[i],true);}}
  for(const backend of ['cuda','opencl']){
   if(this.unavailable.has(backend))continue;
   try{
    const res=await fetch('/api/shift/match/'+backend,{method:'POST',body:data});
    if(!res.ok)throw Error((await res.json()).error||res.statusText);
    const bytes=new Uint8Array(await res.arrayBuffer());
    if(bytes.length!==8+(paint?17:21)*n)throw Error('GPU結果の長さが不正です');
    const view=new DataView(bytes.buffer),ids=paint?undefined:new Uint16Array(n);
    if(ids)for(let i=0;i<n;i++)ids[i]=view.getUint32(8+17*n+4*i,true);
    return {backend,history:!!view.getUint32(4,true),ids,signatures:bytes.slice(8,8+16*n),fillLevels:bytes.slice(8+16*n,8+17*n)};
   }catch(e){this.unavailable.set(backend,String(e.message));}
  }
  throw Error([...this.unavailable].map(([name,reason])=>name+' '+reason).join(' / '));
 }
}
