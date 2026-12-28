/* Integer WebGL2 translation of src/outline/edge.h. Each pass addresses the
   original NV12 grid; read back four luma samples per pixel for WebCodecs. */
export const outlineSettings=Object.freeze({detail:100,width:1,strength:100,light:true});
const vertex=`#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;
const header=`#version 300 es
precision highp int;
precision highp float;
precision highp usampler2D;
uniform usampler2D A,B,L,D,E;
uniform ivec4 settings;
uniform ivec2 limits;
out uvec4 dst;
ivec4 pixel(usampler2D t,ivec2 p){return ivec4(texelFetch(t,clamp(p,ivec2(0),textureSize(t,0)-1),0));}
int val(usampler2D t,ivec2 p){return pixel(t,p).r;}
`;
const spatialShader=`
ivec2 filtered(usampler2D t,ivec2 p,ivec2 step){
 ivec2 v=pixel(t,p).rg, a=pixel(t,p-step).rg,b=pixel(t,p+step).rg;
 ivec2 c=pixel(t,p-4*step).rg,d=pixel(t,p+4*step).rg;
 ivec2 wa=2*clamp(settings.x-abs(a-v),0,16),wb=2*clamp(settings.x-abs(b-v),0,16);
 ivec2 wc=clamp(settings.x-abs(c-v),0,16),wd=clamp(settings.x-abs(d-v),0,16);
 ivec2 weights=24+wa+wb+wc+wd;
 return (24*v+wa*a+wb*b+wc*c+wd*d+weights/2)/weights;
}`;
const pass={
 horizontal:`dst=uvec4(uvec2(filtered(A,p,ivec2(1,0))),0u,0u);`,
 motion:`ivec2 total=ivec2(0), size=textureSize(A,0);
 int count=0;
 for(int j=0;j<4;j++)for(int i=0;i<4;i++){
  ivec2 q=p*4+ivec2(i,j);if(any(greaterThanEqual(q,size)))continue;
  ivec2 v=pixel(A,q).rg,dp=abs(v-pixel(B,q).rg),dn=abs(v-pixel(L,q).rg);
  total+=ivec2(dp.x,dn.x);if(settings.y==2)total+=ivec2(dp.y,dn.y);count+=settings.y;
 }
 dst=uvec4(uvec2(clamp(20-total/count,0,12)*settings.zw),0u,0u);`,
 denoised:`uvec4 packedResult=uvec4(0);int lanes=4/settings.y;
 for(int i=0;i<lanes;i++){
  ivec2 q=ivec2(p.x*lanes+i,p.y);ivec2 clean=filtered(A,q,ivec2(0,1));
  ivec2 mot=pixel(E,q/4).rg,v=pixel(B,q).rg,a=pixel(L,q).rg,b=pixel(D,q).rg;
  ivec2 wa=min(ivec2(mot.x),max(ivec2(0),18-abs(v-a)));
  ivec2 wb=min(ivec2(mot.y),max(ivec2(0),18-abs(v-b))),weight=24+wa+wb;
  ivec2 result=(24*clean+wa*a+wb*b+weight/2)/weight;
  packedResult[i*settings.y]=uint(result.x);
  if(settings.y==2)packedResult[i*2+1]=uint(result.y);
 }dst=packedResult;`,
 correct:`int y=val(A,p),r=clamp(textureSize(A,0).x/160,2,16);
 int nearY=(val(A,p+ivec2(1,0))+val(A,p-ivec2(1,0))+val(A,p+ivec2(0,1))+val(A,p-ivec2(0,1))+2)/4;
 int surround=(val(A,p+ivec2(r,0))+val(A,p-ivec2(r,0))+val(A,p+ivec2(0,r))+val(A,p-ivec2(0,r))+2)/4;
 int fine=nearY-y,coarse=y-surround,textureWeight=clamp(18-abs(fine),0,18)*clamp(22-abs(coarse),0,22);
 ivec4 uv=pixel(B,p/2);int hue=(uv.g-uv.r)*settings.z/256;
 int l=val(L,ivec2(y,0))+clamp(coarse,-24,24)*settings.x/128+fine*settings.y*textureWeight/(128*18*22)+hue;
 dst=uvec4(uint(clamp(l,limits.x,limits.y)),0u,0u,0u);`,
 sample:`ivec2 q=p*2;int y=(val(A,q)+val(A,q+ivec2(1,0))+val(A,q+ivec2(0,1))+val(A,q+1)+2)/4;
 dst=uvec4(uint(y),pixel(B,p).rg,0u);`,
 blur:`ivec4 sum=ivec4(0);for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++)sum+=pixel(A,p+ivec2(i,j))*(i==0?2:1)*(j==0?2:1);
 dst=uvec4((sum+8)/16);`,
 gradient:`ivec4 g=abs(pixel(A,p-ivec2(1,0))-pixel(A,p+ivec2(1,0)))+abs(pixel(A,p-ivec2(0,1))-pixel(A,p+ivec2(0,1)));
 int c=max(g.g,g.b),score=max(g.r,c*2)+min(g.r,c)/2;
 int detail=settings.w;
 int threshold=12+(100-detail)*23/100;
 dst=uvec4(uint(clamp((score-threshold)*12,0,255)),0u,0u,0u);`,
 support:`int sum=0;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++)sum+=int(val(A,p+ivec2(i,j))>28);
 dst=uvec4(uint(val(A,p)*clamp(sum-1,0,4)/4),0u,0u,0u);`,
 grow:`ivec2 step=ivec2(1-settings.w,settings.w);int best=val(A,p);
 const int radius=${outlineSettings.width}/2;
 for(int i=1;i<=radius;i++)best=max(best,max(val(A,p-step*i),val(A,p+step*i))*(radius+1-i)/(radius+1));
 dst=uvec4(uint(best),0u,0u,0u);`,
 paint:`uvec4 result=uvec4(0);for(int i=0;i<4;i++){
  ivec2 q=ivec2(4*p.x+i,p.y),m=q/2,f=q&1;
  int mask=(val(B,m)*(2-f.x)*(2-f.y)+val(B,m+ivec2(1,0))*f.x*(2-f.y)+val(B,m+ivec2(0,1))*(2-f.x)*f.y+val(B,m+1)*f.x*f.y+2)/4;
  int c=val(A,q),contrast=max(max(abs(c-val(A,q+ivec2(2,0))),abs(c-val(A,q-ivec2(2,0)))),
                              max(abs(c-val(A,q+ivec2(0,2))),abs(c-val(A,q-ivec2(0,2)))));
  int gain=clamp(100-2*max(0,contrast-10),0,100);
  mask=(mask*gain+50)/100;
  result[i]=uint((c*(255-mask)+limits.y*mask+127)/255);
 }dst=result;`};
export class OutlineGpu{
 static create(){
  const gl=new OffscreenCanvas(1,1).getContext('webgl2',{alpha:false,antialias:false,failIfMajorPerformanceCaveat:true});
  if(!gl)return null;
  const ext=gl.getExtension('WEBGL_debug_renderer_info');
  const name=ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):'WebGL2';
  if(/swiftshader|llvmpipe|software|basic render/i.test(name))return null;
  return new OutlineGpu(gl,name);
 }
 constructor(gl,name){
  this.gl=gl;this.name=name;this.programs={};this.textures=[];
  const compile=(type,src)=>{
   const shader=gl.createShader(type);gl.shaderSource(shader,src);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
   return shader;
  };
  const v=compile(gl.VERTEX_SHADER,vertex);
  for(const [key,body] of Object.entries(pass)){
   const f=compile(gl.FRAGMENT_SHADER,header+spatialShader+'void main(){ivec2 p=ivec2(gl_FragCoord.xy);'+body+'}');
   const prog=gl.createProgram();gl.attachShader(prog,v);gl.attachShader(prog,f);gl.linkProgram(prog);
   if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
   gl.deleteShader(f);gl.useProgram(prog);
   for(const [i,s] of ['A','B','L','D','E'].entries())gl.uniform1i(gl.getUniformLocation(prog,s),i);
   this.programs[key]={prog,settings:gl.getUniformLocation(prog,'settings'),limits:gl.getUniformLocation(prog,'limits')};
  }
  gl.deleteShader(v);this.fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,this.fb);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);gl.pixelStorei(gl.PACK_ALIGNMENT,1);
 }
 size(w,h){
  if(this.w===w&&this.h===h)return;
  const gl=this.gl;for(const t of this.textures)gl.deleteTexture(t.id);this.textures=[];
  this.w=w;this.h=h;
  const texture=(w,h,format)=>{
   const id=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,id);gl.texStorage2D(gl.TEXTURE_2D,1,format,w,h);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
   const tex={id,w,h};this.textures.push(tex);return tex;
  };
  const mw=Math.ceil(w/2),mh=Math.ceil(h/2);
  const plane=(pw,ph,channels)=>{
   const format=channels===1?gl.R8UI:gl.RG8UI, packedWidth=Math.ceil(pw*channels/4);
   return {pw,ph,channels,input:[0,1,2].map(()=>texture(pw,ph,format)),smooth:texture(pw,ph,format),
    motion:texture(Math.ceil(pw/4),Math.ceil(ph/4),gl.RG8UI),packed:texture(packedWidth,ph,gl.RGBA8UI),
    padding:pw*channels%4?new Uint8Array(packedWidth*4*ph):null};
  };
  this.planes=[plane(w,h,1),plane(mw,mh,2)];
  this.y=texture(w,h,gl.R8UI);this.uv=texture(mw,mh,gl.RG8UI);this.corrected=texture(w,h,gl.R8UI);
  this.lut=texture(256,1,gl.R8UI);this.a=texture(mw,mh,gl.RGBA8UI);this.b=texture(mw,mh,gl.RGBA8UI);
  this.out=texture(Math.ceil(w/4),h,gl.RGBA8UI);this.padded=new Uint8Array(this.out.w*4*h);
 }
 denoise(w,h,current,before,after,y,uv){
  this.size(w,h);const gl=this.gl;
  for(const plane of this.planes){
   const {channels,pw,ph,input,smooth,motion,packed,padding}=plane;
   const offset=channels===1?0:w*h,size=pw*ph*channels;
   const format=channels===1?gl.RED_INTEGER:gl.RG_INTEGER;
   for(const [i,frame] of [current,before,after].entries()){
    if(frame)this.upload(input[i],frame.subarray(offset,offset+size),format);
   }
   const a=before?input[1]:input[0],b=after?input[2]:input[0];
   const settings=[channels===1?34:40,channels,Number(!!before),Number(!!after)];
   this.run('horizontal',smooth,input[0],null,settings,0,0);
   this.run('motion',motion,input[0],a,settings,0,0,b);
   this.run('denoised',packed,smooth,input[0],settings,0,0,a,b,motion);
   const output=channels===1?y:uv;
   gl.readPixels(0,0,packed.w,ph,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,padding||output);
   if(padding)for(let j=0;j<ph;j++)output.set(padding.subarray(j*packed.w*4,j*packed.w*4+pw*channels),j*pw*channels);
  }
  if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('GPU時空間処理に失敗しました');
 }
 load(w,h,y,uv){
  this.size(w,h);this.upload(this.y,y,this.gl.RED_INTEGER);this.upload(this.uv,uv,this.gl.RG_INTEGER);
 }
 upload(t,data,format){
  const gl=this.gl;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,t.id);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,t.w,t.h,format,gl.UNSIGNED_BYTE,data);
 }
 run(stage,target,a,b,settings,lower,upper,c=this.lut,d=null,e=null){
  const gl=this.gl,{prog,settings:loc,limits}=this.programs[stage];gl.useProgram(prog);
  gl.uniform4iv(loc,settings);gl.uniform2i(limits,lower,upper);
  for(const [i,t] of [a,b,c,d,e].entries()){gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t?.id??null);}
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target.id,0);
  gl.viewport(0,0,target.w,target.h);gl.drawArrays(gl.TRIANGLES,0,3);
 }
 apply(profile,lut,lower,upper,bytes,detail=outlineSettings.detail){
  const gl=this.gl,settings=[profile.local,profile.smooth,profile.chroma,0];let y=this.y;
  const start=performance.now();
  if(profile.name!=='無補正'){
   this.upload(this.lut,lut,gl.RED_INTEGER);
   this.run('correct',this.corrected,y,this.uv,settings,lower,upper);y=this.corrected;
  }
  const edgeStart=performance.now();
  this.run('sample',this.a,y,this.uv,settings,lower,upper);
  this.run('blur',this.b,this.a,null,settings,lower,upper);
  this.run('gradient',this.a,this.b,null,[0,0,0,detail],lower,upper);
  this.run('support',this.b,this.a,null,settings,lower,upper);
  // Width 1 has a zero growth radius. Both passes would only copy the mask.
  if(outlineSettings.width>=2){
   this.run('grow',this.a,this.b,null,settings,lower,upper);settings[3]=1;
   this.run('grow',this.b,this.a,null,settings,lower,upper);
  }
  this.run('paint',this.out,y,this.b,settings,lower,upper);
  const tight=this.w%4===0,result=tight?bytes:this.padded;
  gl.readPixels(0,0,this.out.w,this.h,gl.RGBA_INTEGER,gl.UNSIGNED_BYTE,result);
  if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('GPU輪郭処理を完了できません');
  if(!tight){const pitch=this.out.w*4;for(let i=0;i<this.h;i++)bytes.set(result.subarray(i*pitch,i*pitch+this.w),i*this.w);}
  return {correction:edgeStart-start,outline:performance.now()-edgeStart};
 }
}

