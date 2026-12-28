// Assemble the untouched public worker's one-frame input/denoise/render routines
// for an RGBA still. Substitute just the demuxed sample and draw/close wrapper.
export function paintOracle(upstream){
  const imports=upstream.slice(0,upstream.indexOf('async function scan()'))
    .replace(/^import .* from 'mediabunny';\s*$/m,'');
  const code=upstream.slice(upstream.indexOf('function layout('),upstream.indexOf('async function handle('));
  return imports+code+`
class VideoSample{
 constructor(frame){this.frame=frame;}
 draw(ctx,...rect){ctx.drawImage(this.frame,...rect);}
 close(){}
}
export async function referencePaint(image,cols,rows,cell){
 const w=image.width,h=image.height;
 kernel=(await WebAssembly.instantiate(await (await fetch('/ref/paint-outline.wasm')).arrayBuffer())).instance.exports;
 outlineDetail=100;lastCenter=-1;gpu=null;cache=new Map();
 const s={visibleRect:{width:w,height:h},squarePixelWidth:w,squarePixelHeight:h,displayWidth:w,displayHeight:h,
  timestamp:0,duration:1,microsecondTimestamp:0,rotation:0,flip:false,close(){},
  toVideoFrame:()=>({format:'RGBA',copyTo:dest=>dest.set(image.data),close(){}})};
 cuts=[{first:0,last:0,start:0,end:1}];stamps=[0];inside=[0];requests=[0];index=0;needed=[0][Symbol.iterator]();
 iterator=[s][Symbol.iterator]();
 await readWindow();
 const pw=cols*cell,ph=rows*cell,rect={x:Math.floor((pw-w)/2),y:Math.floor((ph-h)/2),width:w,height:h};
 const {image:bitmap}=await render(neutral,true);
 const surface=new OffscreenCanvas(pw,ph),ctx=surface.getContext('2d',{willReadFrequently:true,alpha:false});
 ctx.fillStyle='white';ctx.fillRect(0,0,pw,ph);ctx.drawImage(bitmap,rect.x,rect.y,w,h);bitmap.close();
 return {pixels:ctx.getImageData(0,0,pw,ph).data,paintLuma:await sourceSurface({pw,ph,rect,cell,smoothing:'low'})};
}`;
}
