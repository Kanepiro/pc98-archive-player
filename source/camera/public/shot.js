import { gridFor } from './mode1.js';
import { fitRect } from './legacy.js';

export const modes = Object.freeze(['legacy','halftone','quality','artisan','paint','shift','aa5','aa5paint']);
const sizes = {aa5:[20],aa5paint:[20],artisan:[30,40,60], paint:[20,30,40,60], shift:[20,30,40,60,80,100,120]};

export function nearestSize(mode, requested) {
  return sizes[mode]?.reduce((best, n) => Math.abs(n-requested)<Math.abs(best-requested) ? n : best) ?? requested;
}
export function drawMode(pool = modes, random = a => crypto.getRandomValues(a)) {
  const limit = 0x100000000 - 0x100000000 % pool.length;
  const word = new Uint32Array(1);
  do { random(word); } while (word[0] >= limit);
  return pool[word[0] % pool.length];
}

export function snapshot(source, pixelWidth, pixelHeight, requested, exposure, ramp, mode = drawMode()) {
  if (!modes.includes(mode)) throw Error('変換器を読み込めません');
  const size = nearestSize(mode, requested);
  const contour = mode === 'artisan' || mode === 'paint' || mode === 'shift' || mode === 'aa5' || mode === 'aa5paint';
  const sample = mode === 'quality' ? 6 : 4;
  const {columns, rows} = contour
    ? {columns:2*Math.ceil(pixelWidth/size), rows:Math.ceil(pixelHeight/size)}
    : gridFor(pixelWidth,pixelHeight,size);
  // Modes 4/5 process the full upright photo. Padding is applied after exposure
  // and the native outline pass. Other modes sample exactly the Player grid.
  const canvas = document.createElement('canvas');
  canvas.width = contour ? pixelWidth : columns*sample;
  canvas.height = contour ? pixelHeight : rows*sample;
  const ctx = canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const rect = contour ? {x:0,y:0,width:pixelWidth,height:pixelHeight} :
    fitRect(pixelWidth,pixelHeight,canvas.width,canvas.height);
  // Opaque new 2D canvas starts black.
  ctx.drawImage(source,rect.x,rect.y,rect.width,rect.height);
  const image = ctx.getImageData(0,0,canvas.width,canvas.height);
  canvas.width = canvas.height = 1;
  return {mode,size,requested,exposure,ramp,pixelWidth,pixelHeight,columns,rows,image};
}
