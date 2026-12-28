// Headless V8 inside the foreground service. Only application assets and local buffers.
import {rgbaToASCII} from '../camera/public/legacy.js';
import {rgbaToHalftone,encodeHalftoneFrame} from '../camera/public/engine/tsl-halftone.js';
import {QualityConverter,encodeQualityFrame} from '../camera/public/engine/tsl-quality.js';
import {encodeGridFrame,shapeDescriptor,areaSample} from '../camera/public/engine/tsl-mode4-grid60.js';
import {smallProfile,SmallGridConverter} from '../camera/public/engine/tsl-mode4-small.js';
import {MODE4_CHARS} from '../camera/public/engine/mode4-palette60.js';
import {buildPaintAtlas} from '../camera/public/engine/paint-atlas.js';
import {SurfacePaintConverter} from '../camera/public/engine/paint-converter.js';
import {encodeShiftFrame} from '../camera/public/engine/paint-format.js';
import {ShiftConverter} from '../camera/public/engine/shift.js';
import {AAConverter} from '../camera/public/engine/aa5.js';
import {SHIFT} from '../camera/public/engine/shift-profiles.js';
import {validateShiftOffsets} from '../camera/public/engine/tsl-shift-grid.js';
import reference from '../camera/public/engine/quality-reference.json';
import modes from '../guide/modes.json';
export const palettes=[MODE4_CHARS,SHIFT.chars];
function artisan(bytes){
 const cell=30,p=smallProfile(cell),atlas=[];
 for(const [g,char] of [...MODE4_CHARS].entries()){
  const [l,t,r,b]=p.bounds[g],offsets=[[0,0]];
  for(let y=Math.ceil(-t/p.step)*p.step;y<=cell-b;y+=p.step)
   for(let x=Math.ceil(-l/p.step)*p.step;x<=cell-r;x+=p.step)if(x||y)offsets.push([x,y]);
  for(const [dx,dy]of offsets){
   const shifted=new Float32Array(cell*cell);
   for(let y=t;y<b;y++)for(let x=l;x<r;x++)shifted[(y+dy)*cell+x+dx]=bytes[g*cell*cell+y*cell+x]/255;
   const features=shapeDescriptor(areaSample(shifted,cell,cell,24),'glyph'),ink=[];
   for(let k=0;k<576;k++)if(features[k])ink.push(k);
   atlas.push({char,glyph:g,columns:2,dx,dy,features,ink});
  }
 }
 return new SmallGridConverter(atlas,cell,'artisan');
}
let mode,cols,rows,engine,options;
export function init(m,w,h,checkpoint){
 mode=m;cols=w;rows=h;
 const atlas=new Uint8Array(globalThis.glyphs);
 options={conversionMode:modes[m-1].id,mode4Opaque:true,sample:m===3?6:4,edge:.6,mode4CellSize:m===4?30:20};
 if(m===3)engine=new QualityConverter(reference.map(({char,columns,mask})=>({char,columns,mask:Float32Array.from(mask,n=>n/255)})),6);
 if(m===4)engine=artisan(atlas);
 if(m===5){
  const lines=new SmallGridConverter(buildPaintAtlas(20,atlas,new Float32Array(globalThis.packed)),20,'paint');
  lines.paintPalette=true;engine=new SurfacePaintConverter(lines,20);
 }
 if(m===6)engine=new ShiftConverter(atlas,20);
 if(m>=7)engine=new AAConverter(atlas,options.conversionMode);
 if(checkpoint&&engine)engine.restore(JSON.parse(checkpoint,(_,v)=>v?.typed?new ({Uint8Array,Uint16Array,Float32Array}[v.typed])(v.values):v));
 return true;
}
export function snapshot(){return JSON.stringify(engine?.snapshot()??null,(_,v)=>ArrayBuffer.isView(v)?{typed:v.constructor.name,values:Array.from(v)}:v)}
function binary(a){
 let r='';for(let i=0;i<a.length;i+=8000)r+=String.fromCharCode(...a.subarray(i,i+8000));return r;
}
async function frame(){
 const pixels=new Uint8ClampedArray(globalThis.rgba);
 const text=mode===1?rgbaToASCII(pixels,cols,rows,options):mode===2?rgbaToHalftone(pixels,cols,rows,options):await engine.convertAccelerated(pixels,cols,rows,options);
 const lines=text.slice(0,-2).split('\r\n');
 const pos=engine?.lastOffsets??new Uint8Array();
 if(mode>=5)validateShiftOffsets(lines,cols,rows,pos,20);
 const bytes=mode===1?text+'\f\r\n':binary((mode===2?encodeHalftoneFrame:mode===3?encodeQualityFrame:mode===4?encodeGridFrame:encodeShiftFrame)(lines));
 if(bytes.length!==(cols+2)*rows+3||mode>=4&&pos.length!==cols*rows)throw Error('TSLの寸法が一致しません');
 return bytes+binary(pos);
}
export function run(){
 globalThis.result=null;globalThis.failure=null;
 frame().then(v=>globalThis.result=v,e=>globalThis.failure=String(e.stack||e));
}
