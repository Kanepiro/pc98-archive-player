import {AAConverter,isAA} from './engine/aa5.js';
import { loadFont,drawPhoto } from './mode1.js';
import { rgbaToASCII } from './legacy.js';
import { correctExposure } from './exposure.js';
import { rgbaToHalftone } from './engine/tsl-halftone.js';
import { ensureHalftoneAtlas,drawHalftone } from './engine/tsl-halftone-raster.js';
import { ensureTaslFont,taslCanvasFont } from './engine/tasl-font.js';
import { QualityConverter,makeGlyphAtlas,QUALITY_GLYPHS } from './engine/tsl-quality.js';
import { createMode4Converter,makeMode4Atlas } from './engine/tsl-mode4.js';
import { drawSmallGrid } from './engine/tsl-mode4-small.js';
import { drawMode4Grid } from './engine/tsl-mode4-grid60.js';
import { ensureShiftAtlas,drawShiftGrid } from './engine/tsl-shift-grid.js';
import { ShiftConverter } from './engine/shift.js';
import { padded,preparePaint } from './paint-photo.js';

const colors={foreground:'#e3f4e8',background:'#080d12'};
let qualityAtlas, qualityFallback;
// Retain one size of the immutable shift brush table. Each shot still
// gets its own frame state, IDs, offsets, signatures and tone history.
let shiftTemplate;
function photoShift(masks,size){
 if(!shiftTemplate||shiftTemplate.cell!==size)shiftTemplate=new ShiftConverter(masks,size);
 const fresh=Object.create(ShiftConverter.prototype);
 fresh.cell=size;fresh.library=shiftTemplate.library;fresh.previous=null;
 return fresh;
}
async function prepareQuality() {
  if (qualityAtlas) return;
  try {
    await ensureTaslFont();
    qualityAtlas = makeGlyphAtlas(6);
  } catch {
    const response = await fetch(new URL('./engine/quality-reference.json',import.meta.url));
    if (!response.ok) throw Error('文字の準備ができません');
    const records = await response.json();
    qualityFallback = new Map();
    qualityAtlas = records.map(({char,columns,mask,rgba}) => {
      const raw = Uint8ClampedArray.from(atob(rgba),c=>c.charCodeAt(0));
      qualityFallback.set(char,new ImageData(raw,12*columns,24));
      return {char,columns,mask:Float32Array.from(mask,n=>n/255)};
    });
  }
}
function canvasOf(w,h) {
  const c=globalThis.OffscreenCanvas ? new OffscreenCanvas(w,h) : document.createElement('canvas');
  c.width=w; c.height=h; return c;
}
export async function firstFrame(shot) {
  const {mode,columns,rows,size,image} = shot;
  const contour=mode==='artisan'||mode==='paint'||mode==='shift'||isAA(mode);
  if (shot.exposure) correctExposure(image.data,contour);
  let frame,offsets;
  if (mode==='legacy') frame=rgbaToASCII(image.data,columns,rows,{sample:4,edge:.6,ramp:shot.ramp});
  else if (mode==='halftone') {
    frame=rgbaToHalftone(image.data,columns,rows,{sample:4});
    await ensureHalftoneAtlas();
  } else if (mode==='quality') {
    await prepareQuality();
    frame=new QualityConverter(qualityAtlas,6).convert(image.data,columns,rows);
  } else if(isAA(mode)){
    const converter=new AAConverter(await ensureShiftAtlas(20),mode);
    const options=mode==='aa5paint'?{paintLuma:(await preparePaint(image,columns/2,rows,20,true)).paintLuma}:{};
    frame=await converter.convertAccelerated(padded(image,columns/2*20,rows*20),columns,rows,options);
    offsets=converter.lastOffsets;
  } else if (mode==='shift') {
    const converter=photoShift(await ensureShiftAtlas(size),size);
    frame=converter.convertAccelerated(padded(image,columns/2*size,rows*size),columns,rows);
    offsets=converter.lastOffsets;
  } else if (contour) {
    const atlas=await makeMode4Atlas(size,mode);
    const converter=createMode4Converter(atlas,size,mode);
    converter.restore(null);
    const {pixels,paintLuma}=mode==='paint' ? await preparePaint(image,columns/2,rows,size)
      : {pixels:padded(image,columns/2*size,rows*size)};
    frame=await converter.convertAccelerated(pixels,columns,rows,
      {mode4CellSize:size,conversionMode:mode,mode4Opaque:true,paintLuma});
    offsets=converter.lastOffsets;
  } else throw Error('変換器を読み込めません');
  return {lines:frame.slice(0,-2).split('\r\n'),offsets};
}
export async function renderShot(shot) {
  const {pixelWidth:w,pixelHeight:h,mode,size,columns,rows}=shot;
  const output=canvasOf(w,h);
  if (!shot.image || mode==='legacy') {
    await loadFont();
    drawPhoto(output,shot.image ? {...shot,...await firstFrame(shot)} : shot);
    return output;
  }
  const {lines,offsets}=await firstFrame(shot);
  const frame={width:columns,height:rows,mode4CellSize:size,mode4Offsets:[offsets],frames:[lines.join('\n')]};
  const grid=canvasOf(1,1);
  if (mode==='halftone') drawHalftone(grid,frame,0,colors);
  else if (mode==='quality') {
    grid.width=12*columns;grid.height=24*rows;
    const ctx=grid.getContext('2d');
    ctx.fillStyle=colors.background;ctx.fillRect(0,0,grid.width,grid.height);
    ctx.fillStyle=colors.foreground;if(!qualityFallback)ctx.font=taslCanvasFont(20);ctx.textBaseline='top';
    lines.forEach((line,y)=>{
      let x=0;
      for (const ch of line) {const width=12*QUALITY_GLYPHS[ch].length;if(qualityFallback)ctx.putImageData(qualityFallback.get(ch),x,24*y);else ctx.fillText(ch,x,24*y,width);x+=width;}
    });
  } else if (mode==='paint'||mode==='shift'||isAA(mode)) {
    drawShiftGrid(grid,{...frame,shiftWidth:columns/2*size,shiftHeight:rows*size},0,colors);
  } else if (size===60) drawMode4Grid(grid,frame,0,colors);
  else drawSmallGrid(grid,frame,0,colors);
  const contour=mode==='artisan'||mode==='paint'||mode==='shift'||isAA(mode);
  if(grid.width===w&&grid.height===h)return grid;
  const scale=contour ? 1 : Math.max(w/grid.width,h/grid.height);
  const ctx=output.getContext('2d');
  ctx.drawImage(grid,contour?-Math.floor((grid.width-w)/2):(w-grid.width*scale)/2,
    contour?-Math.floor((grid.height-h)/2):(h-grid.height*scale)/2,grid.width*scale,grid.height*scale);
  grid.width=grid.height=1;
  return output;
}
