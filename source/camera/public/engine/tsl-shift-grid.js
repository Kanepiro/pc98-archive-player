import {SHIFT} from './shift-profiles.js';
import {decodeOffsets} from './mode4-position60.js';

export const shiftSizes = Object.freeze(Object.keys(SHIFT.profiles).map(Number));
export const shiftIds = new Map([...SHIFT.chars].map((c,i)=>[c,i]));
const atlases = new Map();
export function shiftGrid(w,h,cell) {
 if(!shiftSizes.includes(cell)||![w,h].every(n=>Number.isInteger(n)&&n>0)||w*h>3840*2160)
  throw Error('モード6の描画寸法が不正です');
 const columns=Math.ceil(w/cell),height=Math.ceil(h/cell);
 return {shiftProfile:true,shiftWidth:w,shiftHeight:h,width:columns*2,columns,height,
  mode4CellSize:cell,native16:false,mode4Cell60:false,sourceWidth:w,sourceHeight:h,pixelWidth:columns*cell,pixelHeight:height*cell};
}
export function parseShiftHeader(header) {
 const tags=header.split('\n').filter(t=>t.startsWith('# TASL_SHIFT_GRID'));
 if(!tags.length)return {};
 const m=/^# TASL_SHIFT_GRID 2 (\d+) (\d+) (\d+)$/.exec(tags[0]);
 if(tags.length!==1||!m||/^# (?:TASL_MODE4_CELL|PC98_FONT_|TASL_HALFTONE_PROFILE)/m.test(header))throw Error('モード6の描画指定が不正です');
 return shiftGrid(Number(m[2]),Number(m[3]),Number(m[1]));
}
export function validateShiftFrame(lines,width,height) {
 if(lines.length!==height||lines.some(row=>row.length*2!==width||[...row].some(c=>!shiftIds.has(c))))throw Error('モード6の画面または文字が不正です');
}
export function validateShiftOffsets(lines,width,height,bytes,cell) {
 const p=SHIFT.profiles[cell];
 if(!p||!(bytes instanceof Uint8Array)||bytes.length!==width*height)throw Error('モード6の位置データが不正です');
 for(let y=0;y<height;y++)for(let x=0;x<width/2;x++){
  const i=y*width+x*2,dx=bytes[i]-60,dy=bytes[i+1]-60,box=p.bounds[shiftIds.get(lines[y][x])];
  if(Math.abs(dx)>60||Math.abs(dy)>60||dx%p.step||dy%p.step||
    (box?box[0]+dx<0||box[2]+dx>cell||box[1]+dy<0||box[3]+dy>cell:dx||dy))throw Error('モード6の文字位置が範囲外です');
 }
 return bytes;
}
export function parseShiftPositions(header,frames,width,height,cell,onPosition) {
 const tags=header.split('\n').filter(t=>t.startsWith('# TASL_MODE4_OFFSETS'));
 if(!tags.length)return null;
 if(tags.length!==frames.length)throw Error('文字位置の画面数が不正です');
 const positions=new Array(frames.length);
 let done=0;
 for(const tag of tags){
  const m=/^# TASL_MODE4_OFFSETS (\d+) ([A-Za-z0-9+/=]+)$/.exec(tag);
  if(!m||Number(m[1])>=frames.length||positions[Number(m[1])])throw Error('文字位置の画面番号が不正です');
  const i=Number(m[1]);positions[i]=validateShiftOffsets(frames[i].split('\n'),width,height,decodeOffsets(m[2],width*height),cell);
  onPosition?.(++done);
 }
 return positions;
}
export async function ensureShiftAtlas(cell) {
 if(!shiftSizes.includes(cell))throw Error('未対応のモード6文字サイズ');
 if(!atlases.has(cell)){
  const entry={tints:new Map()};atlases.set(cell,entry);
  entry.ready=(async()=>{
   const reply=await fetch(new URL('./shift-atlas'+cell+'.bin',import.meta.url));
   if(!reply.ok)throw Error('モード6字形の読み込みに失敗しました');
   const masks=new Uint8Array(await reply.arrayBuffer());
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',masks)),v=>v.toString(16).padStart(2,'0')).join('');
   if(hash!==SHIFT.profiles[cell].hash||masks.length!==39*cell*cell)throw Error('モード6字形が一致しません');
   entry.masks=masks;return masks;
  })().catch(e=>{atlases.delete(cell);throw e;});
 }
 return atlases.get(cell).ready;
}
// Read the matching atlas sample when a cropped viewport corner crosses ink.
export function shiftPixelCoverage(data,index,x,y) {
 const cell=data.mode4CellSize,cols=data.width/2;
 const gx=x+Math.floor((cols*cell-data.shiftWidth)/2),gy=y+Math.floor((data.height*cell-data.shiftHeight)/2);
 const col=Math.floor(gx/cell),row=Math.floor(gy/cell),id=shiftIds.get(data.frames[index].split('\n')[row][col]);
 if(id===39)return 0;
 const pos=data.mode4Offsets?.[index],at=2*(row*cols+col);
 const sx=gx%cell-(pos?pos[at]-60:0),sy=gy%cell-(pos?pos[at+1]-60:0);
 if(sx<0||sy<0||sx>=cell||sy>=cell)return 0;
 return atlases.get(cell).masks[(id*cell+sy)*cell+sx]/255;
}
export function drawShiftGrid(canvas,data,index,{foreground,background}) {
 const cell=data.mode4CellSize,entry=atlases.get(cell);
 if(!entry?.masks)throw Error('モード6字形が未読込です');
 if(!entry.tints.has(foreground)){
  const sheet=typeof OffscreenCanvas==='function'?new OffscreenCanvas(cell*8,cell*5):document.createElement('canvas');
  sheet.width=cell*8;sheet.height=cell*5;
  const ctx=sheet.getContext('2d'),im=ctx.createImageData(sheet.width,sheet.height);
  for(let g=0;g<39;g++)for(let y=0;y<cell;y++)for(let x=0;x<cell;x++)
   im.data[4*((Math.floor(g/8)*cell+y)*sheet.width+(g%8)*cell+x)+3]=entry.masks[(g*cell+y)*cell+x];
  ctx.putImageData(im,0,0);ctx.globalCompositeOperation='source-in';ctx.fillStyle=foreground;ctx.fillRect(0,0,sheet.width,sheet.height);
  if(entry.tints.size>=4)entry.tints.delete(entry.tints.keys().next().value);
  entry.tints.set(foreground,sheet);
 }
 const w=data.shiftWidth,h=data.shiftHeight,cols=data.width/2;
 if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
 const ctx=canvas.getContext('2d');ctx.fillStyle=background;ctx.fillRect(0,0,w,h);
 const ox=Math.floor((cols*cell-w)/2),oy=Math.floor((data.height*cell-h)/2);
 const rows=data.frames[index].split('\n'),positions=data.mode4Offsets?.[index],sheet=entry.tints.get(foreground);
 for(let y=0;y<data.height;y++)for(let x=0;x<cols;x++){
  const id=shiftIds.get(rows[y][x]);if(id===39)continue;
  const i=(y*cols+x)*2,dx=positions?positions[i]-60:0,dy=positions?positions[i+1]-60:0;
  ctx.drawImage(sheet,(id%8)*cell,Math.floor(id/8)*cell,cell,cell,x*cell+dx-ox,y*cell+dy-oy,cell,cell);
 }
}

