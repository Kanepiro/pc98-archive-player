import {SHIFT} from './shift-profiles.js';
import {ensureShiftAtlas} from './tsl-shift-grid.js';
import {areaSample,shapeDescriptor} from './tsl-mode4-grid60.js';

function buildSmallAtlas(cell,bytes,packed,profile,palette,allowed){
 const p=profile,atlas=[];
 for(let g=0;g<palette.length;g++){
  if(!allowed.has(palette[g]))continue;
  const [l,t,r,b]=p.bounds[g],offsets=[[0,0]];
  for(let dy=Math.ceil(-t/p.step)*p.step;dy<=cell-b;dy+=p.step)for(let dx=Math.ceil(-l/p.step)*p.step;dx<=cell-r;dx+=p.step)if(dx||dy)offsets.push([dx,dy]);
  for(const [dx,dy] of offsets){
   // Shift the native-resolution mask BEFORE area integration. Fractional
   // descriptor coordinates must not truncate small-size position candidates.
   let features;
   if(packed)features=packed.subarray(atlas.length*1152,(atlas.length+1)*1152);
   else{
    const shifted=new Float32Array(cell*cell);
    for(let y=t;y<b;y++)for(let x=l;x<r;x++)shifted[(y+dy)*cell+x+dx]=bytes[g*cell*cell+y*cell+x]/255;
    features=shapeDescriptor(areaSample(shifted,cell,cell,24),'glyph');
   }
   const ink=[];
   for(let k=0;k<576;k++)if(features[k])ink.push(k);
   atlas.push({char:palette[g],glyph:g,columns:2,dx,dy,features,ink});
  }
 }
 if(new Set(atlas.map(g=>g.char)).size!==allowed.size||atlas.length>8192)throw Error('配置候補が不正です');
 return atlas;
}

export const paintChars=new Set([...SHIFT.chars].filter(c=>c!=='　'));
const chars=[...paintChars],cache=new Map();
export function buildPaintAtlas(cell,masks,packed=null){
 if(![20,30,40,60].includes(cell)||masks.length!==chars.length*cell*cell)throw Error('モード5の字形寸法が不正です');
 return buildSmallAtlas(cell,masks,packed,SHIFT.profiles[cell],chars,paintChars);
}
export function makePaintAtlas(cell){
 if(!cache.has(cell))cache.set(cell,(async()=>{
  const masks=await ensureShiftAtlas(cell);let packed=null;
  try{
   const index=await fetch(new URL('./paint-features.json',import.meta.url)).then(r=>r.json());
   const info=index[cell];
   if(info.mask!==SHIFT.profiles[cell].hash||!Number.isInteger(info.count)||info.count<39||info.count>8192)throw Error('特徴量の版が不正です');
   const response=await fetch(new URL('./paint-features-'+cell+'.gz',import.meta.url));
   if(!response.ok)throw Error('特徴量がありません');
   const bytes=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
   if(info.sha256!==hash||bytes.byteLength!==info.count*1152*4)throw Error('特徴量が一致しません');
   packed=new Float32Array(bytes);
  }catch{/* Source-only builds derive the identical descriptors from the verified masks. */}
  return buildPaintAtlas(cell,masks,packed);
 })().catch(err=>{cache.delete(cell);throw err;}));
 return cache.get(cell);
}

