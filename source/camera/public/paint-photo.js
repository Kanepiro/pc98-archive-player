import { sampleLuma } from './engine/paint-luma.js';

let wasm;
async function kernel() {
  wasm ??= fetch(new URL('./engine/paint-outline.wasm',import.meta.url))
    .then(async r => {
      if (!r.ok) throw Error('輪郭の準備ができません');
      return (await WebAssembly.instantiate(await r.arrayBuffer())).instance.exports;
    }).catch(e => { wasm = undefined; throw e; });
  return wasm;
}

export function padded(image, width, height) {
  if(image.width===width&&image.height===height)return image.data;
  const result = new Uint8ClampedArray(4*width*height).fill(255);
  const left = Math.floor((width-image.width)/2), top = Math.floor((height-image.height)/2);
  for (let y=0; y<image.height; y++) {
    const from=4*y*image.width;
    result.set(image.data.subarray(from,from+4*image.width),4*((top+y)*width+left));
  }
  return result;
}

// The public converter's RGBA input path uses full-range BT.709 NV12.
// In a one-frame scene both temporal neighbours are absent and the default
// scene profile is neutral. Surface tones come from BEFORE denoise/outline.
export async function preparePaint(image,columns,rows,cell,referenceOnly=false) {
  const {width:w,height:h,data} = image;
  const k=await kernel(), n=w*h, mw=Math.ceil(w/2), mh=Math.ceil(h/2), c=mw*mh;
  const rgb=k.__heap_base.value, source=rgb+4*n, uv=source+n;
  const output=uv+2*c, outUV=output+n, scratch=outUV+2*c;
  const needed=scratch+Math.max(n,10*c);
  if (k.memory.buffer.byteLength<needed) k.memory.grow(Math.ceil((needed-k.memory.buffer.byteLength)/65536));
  const bytes=new Uint8Array(k.memory.buffer);
  bytes.set(data,rgb); k.rgb420(w,h,rgb,source,uv);
  if(!referenceOnly){k.denoise(w,h,1,source,0,0,scratch,output);
  k.denoise(mw,mh,2,uv,0,0,scratch,outUV);}
  async function rgba(start) {
    if (typeof VideoFrame==='function') {
      // Use the same Canvas colour management as the Player's decodedView.
      let frame;
      try {
        frame=new VideoFrame(bytes.subarray(start,start+n+2*c),{format:'NV12',codedWidth:w,codedHeight:h,timestamp:0,
          layout:[{offset:0,stride:w},{offset:n,stride:2*mw}],
          colorSpace:{matrix:'bt709',primaries:'bt709',transfer:'iec61966-2-1',fullRange:true}});
        const canvas=globalThis.OffscreenCanvas ? new OffscreenCanvas(w,h) : document.createElement('canvas');
        canvas.width=w; canvas.height=h;
        const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
        ctx.drawImage(frame,0,0); const pixels=ctx.getImageData(0,0,w,h); canvas.width=canvas.height=1;
        return pixels;
      } catch { /* NV12 construction is optional on WebKit. */ }
      finally { frame?.close(); }
    }
    const result=new Uint8ClampedArray(4*n);
    for (let y=0;y<h;y++) for(let x=0;x<w;x++){
      const at=y*w+x, chroma=start+n+2*(Math.floor(y/2)*mw+Math.floor(x/2));
      const l=bytes[start+at], u=bytes[chroma]-128, v=bytes[chroma+1]-128;
      result[4*at]=l+1.5748*v; result[4*at+1]=l-.187324*u-.468124*v;
      result[4*at+2]=l+1.8556*u; result[4*at+3]=255;
    }
    return new ImageData(result,w,h);
  }
  const width=columns*cell, height=rows*cell;
  const paintLuma=sampleLuma(padded(await rgba(source),width,height),columns,rows,cell);
  if(referenceOnly)return {paintLuma};
  k.outline(w,h,output,outUV,scratch,255,100);
  return {pixels:padded(await rgba(output),width,height),paintLuma};
}
