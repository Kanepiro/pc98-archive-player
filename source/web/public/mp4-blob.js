import {movie,plan,verify} from './mp4-window.js';

export async function inspect(file,audioID,videoID){
  const ranges=[];
  let position,bytes,boxes=0;
  for(let p=0;p+8<=file.size;){
    const h=new DataView(await file.slice(p,p+16).arrayBuffer());
    const type=h.getUint32(4),n=h.getUint32(0);
    const length=n===1?Number(h.getBigUint64(8)):n||file.size-p;
    if(!p&&![0x66747970,0x6d6f6f76,0x6d646174,0x66726565,0x77696465,0x736b6970].includes(type))return null;
    if(++boxes>20000||length<(n===1?16:8)||p+length>file.size)throw Error('MP4のサイズが不正です。');
    if(type===0x6d6f6f76){
      if(length>67108864||bytes)throw Error('MP4の管理情報が大きすぎるか重複しています。');
      position=p;bytes=await file.slice(p,p+length).arrayBuffer();
    }
    if(type===0x6d646174)ranges.push([p+(n===1?16:8),p+length]);
    if(type===0x6d6f6f66)return null; // fragmented input: use the packet timeline
    p+=length;
  }
  if(!bytes)return null;
  return {...movie(bytes,audioID,videoID),ranges,position};
}
export async function finishMp4(file,input,src,copy,delay,signal){
  const dst=await inspect(file);
  if(!dst)throw Error('MP4を再読込できません。');
  const {parts,b,mdat,target}=plan(dst,src,src.ranges,file.size,copy,delay);
  const p=dst.position,n=dst.b.length;
  // Retire the old index without moving any video samples. Only the AAC
  // chunks, not the source video, enter the new mdat.
  const free=new Uint8Array(n);
  new DataView(free.buffer).setUint32(0,n);free.set([102,114,101,101],4);
  const slices=[file.slice(0,p),free,file.slice(p+n),mdat];
  for(const [start,size] of parts){
    if(signal?.aborted)throw new DOMException('取消','AbortError');
    slices.push(input.slice(start,start+size));
  }
  slices.push(b);
  const out=new Blob(slices,{type:'video/mp4'});
  const check=await inspect(out);
  if(!check||check.position+b.length!==out.size)throw Error('MP4の書き出しが不完全です。');
  verify(check.b,target,copy,delay);
  return out;
}
