// Integer box averages. GPU and CPU use the same source rectangles and rounding.
export function sampleLuma(rgba, cols, rows, cell) {
 const w=cols*8, h=rows*8, stride=cols*cell, result=new Uint8Array(w*h);
 for(let y=0;y<h;y++){
  const top=Math.floor(y*cell/8), bottom=Math.floor((y+1)*cell/8);
  for(let x=0;x<w;x++){
   const left=Math.floor(x*cell/8), right=Math.floor((x+1)*cell/8);
   let sum=0;
   for(let sy=top;sy<bottom;sy++)for(let i=(sy*stride+left)*4,end=i+4*(right-left);i<end;i+=4)
    sum+=54*rgba[i]+183*rgba[i+1]+19*rgba[i+2];
   const divisor=(bottom-top)*(right-left)*256;
   result[y*w+x]=Math.floor((sum+divisor/2)/divisor);
  }
 }
 return result;
}

export function createGpuSampler(){
 const gl=new OffscreenCanvas(1,1).getContext('webgl2',{antialias:false,depth:false,stencil:false,failIfMajorPerformanceCaveat:true});
 if(!gl)return null;
 const info=gl.getExtension('WEBGL_debug_renderer_info');
 const name=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
 if(/swiftshader|llvmpipe|software|basic render/i.test(name))return null;
 const program=gl.createProgram();
 function attach(type,source){
  const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
  gl.attachShader(program,s);gl.deleteShader(s);
 }
 attach(gl.VERTEX_SHADER,`#version 300 es
 void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`);
 attach(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp int;
 uniform highp usampler2D source;uniform int cell;out highp uvec4 value;
 void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),lo=p*cell/8,hi=(p+1)*cell/8;
  uint sum=0u;
  for(int y=lo.y;y<hi.y;y++)for(int x=lo.x;x<hi.x;x++){
   uvec3 rgb=texelFetch(source,ivec2(x,y),0).rgb;
   sum+=54u*rgb.r+183u*rgb.g+19u*rgb.b;
  }
  uint d=uint((hi.x-lo.x)*(hi.y-lo.y)*256);value=uvec4((sum+d/2u)/d,0u,0u,255u);
 }`);
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);
 const color=gl.createTexture(),input=gl.createTexture(),framebuffer=gl.createFramebuffer();
 const cellUniform=gl.getUniformLocation(program,'cell');
 let lastW=0,lastH=0,lastCell=0,packed;
 function bind(t){gl.bindTexture(gl.TEXTURE_2D,t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);}
 return {name,sample(rgba,cols,rows,cell){
  if(gl.isContextLost())throw Error('WebGL コンテキスト消失');
  const w=cols*8,h=rows*8;
  if(w!==lastW||h!==lastH||cell!==lastCell){
   bind(color);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8UI,w,h,0,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,null);
   gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,color,0);
   if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('整数フレームバッファを利用できません');
   bind(input);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8UI,cols*cell,rows*cell,0,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,null);
   gl.viewport(0,0,w,h);gl.uniform1i(cellUniform,cell);packed=new Uint8Array(w*h*4);
   lastW=w;lastH=h;lastCell=cell;
  }
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,cols*cell,rows*cell,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,new Uint8Array(rgba.buffer,rgba.byteOffset,rgba.byteLength));
  gl.drawArrays(gl.TRIANGLES,0,3);gl.readPixels(0,0,w,h,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,packed);
  if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('GPU 輝度取得失敗');
  const result=new Uint8Array(w*h);for(let i=0;i<result.length;i++)result[i]=packed[i*4];return result;
 }};
}

// Keep each worker's texture allocation and unavailable-device reasons local.
export class LumaSampler{
 async sample(rgba,cols,rows,cell){
  if(this.gl===undefined)try{this.gl=createGpuSampler();if(!this.gl)this.glReason='ハードウェアWebGL2を取得できません';}
   catch(e){this.gl=null;this.glReason=e.message;}
  if(this.gl)try{const result=this.gl.sample(rgba,cols,rows,cell);this.backend='WebGL2';return result;}
   catch(e){this.gl=null;this.glReason=e.message;}
  this.backend='CPU';return sampleLuma(rgba,cols,rows,cell);
 }
 get reason(){return this.glReason;}
}
