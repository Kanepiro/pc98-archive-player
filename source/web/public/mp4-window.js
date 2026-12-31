// Non-fragmented ISO BMFF. All times in edit lists are movie ticks except
// media_time, which stays in track ticks (including AAC/AVC decoder delay).
// Pure Uint8Array code is also used by Android's local V8 runtime.
const fail=message=>{throw Error('MP4の再生区間を確認できません。'+message)};
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
function read(b,p,w=4,signed=false) {
  const d=view(b);
  if(w===4)return signed?d.getInt32(p):d.getUint32(p);
  const v=Number(signed?d.getBigInt64(p):d.getBigUint64(p));
  if(!Number.isSafeInteger(v))fail('時刻の桁数が大きすぎます。');
  return v;
}
function put(b,p,n,w=4) {
  if(!Number.isSafeInteger(n)||n<0||(w===4&&n>0xffffffff))fail('時刻または位置が不正です。');
  if(w===4)view(b).setUint32(p,n);else view(b).setBigUint64(p,BigInt(n));
}
const kind=b=>String.fromCharCode(...b.subarray(4,8));
function box(tag,...parts) {
  const b=new Uint8Array(8+parts.reduce((n,x)=>n+x.length,0));
  put(b,0,b.length);
  for(let i=0;i<4;i++)b[4+i]=tag.charCodeAt(i);
  let p=8;for(const x of parts){b.set(x,p);p+=x.length}
  return b;
}
function children(b,from=8){
  let boxes=[];
  for(let p=from;p<b.length;){
    const n=read(b,p);
    if(n<8||n>b.length-p||boxes.length>100000)fail('ボックスが壊れています。');
    boxes.push(b.subarray(p,p+n));p+=n;
  }
  return boxes;
}
const get=(b,name)=>b&&children(b).find(x=>kind(x)===name);
const hz=b=>read(b,b[8]?28:20);
const dur=b=>read(b,b[8]?32:24,b[8]?8:4);
function parseTrack(t,scale) {
  const tk=get(t,'tkhd'),m=get(t,'mdia'),h=get(m,'mdhd');
  const type=kind(get(m,'hdlr').subarray(12)),id=read(tk,tk[8]?28:20);
  if(!['soun','vide'].includes(type))return null;
  const rate=hz(h),table=get(get(m,'minf'),'stbl'),stts=get(table,'stts');
  if(!rate||!scale||!stts||!read(stts,12))return null;
  let start=0,media=0,length=dur(h)/rate,total=0,count=0;
  for(let i=0;i<read(stts,12);i++){
    const n=read(stts,16+i*8);
    count+=n;total+=n*read(stts,20+i*8);
  }
  const e=get(get(t,'edts'),'elst');
  if(e){
    const w=e[8]?8:4;
    let found=false;
    for(let i=0;i<read(e,12);i++){
      const p=16+i*(2*w+4),span=read(e,p,w)/scale,at=read(e,p+w,w,true);
      if(found||read(e,p+2*w)!==65536)fail('複数区間・変速編集には対応していません。');
      if(at===-1)start+=span;
      else {media=at;length=span||(total-media)/rate;found=true}
    }
  }
  if(media<0||length<=0||!Number.isSafeInteger(total))fail('有効な区間がありません。');
  return {t,tk,m,h,id,type,rate,media,start,end:start+length,total,count,table};
}
export function movie(bytes,audioID,videoID){
  const b=new Uint8Array(bytes),mv=get(b,'mvhd'),scale=hz(mv);
  const all=children(b).filter(x=>kind(x)==='trak').map(t=>parseTrack(t,scale)).filter(Boolean);
  function first(name,id){return all.find(x=>x.type===name&&x.id===id)||all.find(x=>x.type===name)}
  return {b,mv,scale,a:first('soun',audioID),v:first('vide',videoID)};
}
function timed(track,window,scale,media,id) {
  const h=track.tk.slice(),start=Math.round(window.start*scale),end=Math.round(window.end*scale);
  put(h,h[8]?28:20,id);put(h,h[8]?36:28,end,h[8]?8:4);
  const data=new Uint8Array(start?32:20);
  put(data,4,start?2:1);
  if(start){put(data,8,start);put(data,12,0xffffffff);put(data,16,65536)}
  const p=start?20:8;
  put(data,p,end-start);put(data,p+4,media);put(data,p+8,65536);
  return [h,box('edts',box('elst',data))];
}
function chunks(track,ranges,offset) {
  const t=track.table,sz=get(t,'stsz'),sc=get(t,'stsc'),oc=get(t,'stco')||get(t,'co64');
  if(!sz||!sc||!oc||get(t,'ctts')||get(t,'senc'))fail('この音声サンプル表には対応していません。');
  const w=kind(oc)==='stco'?4:8,n=read(oc,12),fixed=read(sz,12),count=read(sz,16);
  if(n>2000000||count!==track.count||n>count||read(sc,16)!==1||read(sc,12)>n||
     count>10000000||!fixed&&count*4>sz.length-20)fail('音声チャンクの数が不正です。');
  const dst=new Uint8Array(8+n*8),parts=[];
  let index=0,rule=0,area=0;
  put(dst,4,n);
  for(let i=0;i<n;i++){
    if(rule+1<read(sc,12)&&read(sc,28+12*rule)===i+1)rule++;
    const start=read(oc,16+i*w,w),samples=read(sc,20+12*rule);
    if(samples<1||index+samples>count||read(sc,24+12*rule)!==1)fail('音声サンプルが不正です。');
    let size=fixed*samples;
    if(!fixed)for(let k=0;k<samples;k++)size+=read(sz,20+4*(index+k));
    index+=samples;
    while(area<ranges.length&&start>=ranges[area][1])area++;
    if(!size||area>=ranges.length||start<ranges[area][0]||start+size>ranges[area][1])fail('音声データが不足しています。');
    put(dst,8+8*i,offset,8);offset+=size;
    const prev=parts[parts.length-1];
    if(prev&&start<prev[0]+prev[1])fail('音声チャンクが重複しています。');
    if(prev&&start===prev[0]+prev[1])prev[1]+=size;
    else parts.push([start,size]);
  }
  if(index!==count)fail('音声が途切れています。');
  return {parts,offset,co:box('co64',dst)};
}
function audioTrack(src,id,scale,co){
  const a=src.a,[tk,ed]=timed(a,a,scale,a.media,id);
  const md=a.h.slice(),stsd=get(a.table,'stsd');
  if(read(stsd,12)!==1||kind(stsd.subarray(16))!=='mp4a')fail('AAC音声を確認できません。');
  // Do not transfer file tags, source dates, URL references or track names.
  tk.fill(0,12,tk[8]?28:20);md.fill(0,12,md[8]?28:20);
  const handler=new Uint8Array(25);handler.set([115,111,117,110],8);
  const refs=new Uint8Array(8);put(refs,4,1);
  const dinf=box('dinf',box('dref',refs,box('url ',new Uint8Array([0,0,0,1]))));
  const tables=children(a.table).filter(x=>['stsd','stts','stsc','stsz','sgpd','sbgp','sdtp','stss'].includes(kind(x)));
  const minf=box('minf',box('smhd',new Uint8Array(8)),dinf,box('stbl',...tables,co));
  return box('trak',tk,ed,box('mdia',md,box('hdlr',handler),minf));
}
function retime(t,w,scale,media){
  return box('trak',...timed(t,w,scale,media,t.id),...children(t.t).filter(x=>!['tkhd','edts'].includes(kind(x))));
}
function same(x,y){return x&&y&&x.length===y.length&&x.every((v,i)=>v===y[i])}
export function verify(b,expected,copy,delay){
  const out=movie(b);
  for(const k of ['a','v']){
    const x=out[k],y=expected[k];
    if(!x&&!y)continue;
    if(!x||!y||Math.abs(x.start-y.start)>.002||Math.abs(x.end-y.end)>.002)
      fail('元動画と開始・終了が一致しません。TSLは保存できます。');
    if(k==='a'){
      if(x.media+Math.round((x.end-x.start)*x.rate)>x.total+1)fail('音声末尾が不足しています。');
      if(copy&&(x.rate!==y.rate||x.media!==y.media||!['stts','stsz','stsc'].every(t=>same(get(x.table,t),get(y.table,t)))))
        fail('音声の位置・長さが変化しました。');
      if(!copy&&delay!=null&&Math.abs(x.media/x.rate-delay)>.002)fail('エンコーダーの開始位置が一致しません。');
    }
  }
  if(out.a&&['start','end'].some(p=>Math.abs((out.a[p]-out.v[p])-(expected.a[p]-expected.v[p]))>.002))
    fail('映像との位置が一致しません。');
}
export function plan(dst,src,ranges,fileLength,copy,delay){
  const scale=Math.max(src.a?.end||0,src.v?.end||0)>4200?100000:1000000,mv=dst.mv.slice(),v=dst.v;
  if(!v||copy&&(!src.a||dst.a))fail('トラックが一致しません。');
  const target={v:src.v||v,a:src.a};
  let parts=[],size=0,added=null;
  if(copy){
    const c=chunks(src.a,ranges,fileLength+16);
    parts=c.parts;size=c.offset-fileLength;
    const id=v.id+1;put(mv,mv.length-4,id+1);
    added=audioTrack(src,id,scale,c.co);
  }
  put(mv,mv[8]?28:20,scale);
  put(mv,mv[8]?32:24,Math.round(scale*Math.max(target.a?.end||0,target.v.end)),mv[8]?8:4);
  const boxes=[mv,retime(v,target.v,scale,v.media)];
  if(added)boxes.push(added);
  else if(dst.a&&target.a){
    const lead=delay==null?dst.a.media:Math.round(delay*dst.a.rate);
    boxes.push(retime(dst.a,target.a,scale,lead));
  }
  const b=box('moov',...boxes);
  verify(b,target,copy,delay);
  const mdat=new Uint8Array(copy?16:0);
  if(copy){put(mdat,0,1);put(mdat,4,0x6d646174);put(mdat,8,size,8)}
  return {parts,b,mdat,target};
}

