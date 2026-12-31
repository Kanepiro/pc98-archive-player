package jp.tasl.converter.rc;

import java.io.*;
import java.util.*;
import java.nio.*;
import java.nio.channels.FileChannel;

/** Inspect the closed staging file before Job.publish can expose it.
 * The input and the AVC samples in the staging file are read-only. */
final class AudioIndex {
 interface Cancel { void check() throws Exception; }
 private static final class Index {
  long position;
  byte[] moov;
  final List<long[]> ranges=new ArrayList<>();
 }
 private static void read(FileChannel f, ByteBuffer b,long p)throws IOException {
  b.clear();
  while(b.hasRemaining()){
   int n=f.read(b,p);
   if(n<=0)throw new EOFException("MP4のデータが不足しています。");
   p+=n;
  }
  b.flip();
 }
 private static Index scan(FileChannel f,long base,long size)throws IOException {
  Index index=new Index();

  int boxes=0;
  for(long p=0;p+8<=size;){
   ByteBuffer h=ByteBuffer.allocate((int)Math.min(16,size-p));
   read(f,h,base+p);
   long n=h.getInt()&0xffffffffL;
   int type=h.getInt(),header=8;
   if(n==1){n=h.getLong();header=16;}
   else if(n==0)n=size-p;
   if(p==0&&type!=0x66747970&&type!=0x6d6f6f76&&type!=0x66726565&&type!=0x77696465&&type!=0x6d646174)return null;
   if(++boxes>20000||n<header||n>size-p)throw new IOException("MP4のサイズが不正です。");
   if(type==0x6d6f6f66)return null;
   if(type==0x6d6f6f76){
    if(n>67108864||index.moov!=null)throw new IOException("MP4の管理情報を読み取れません。");
    index.position=p;index.moov=new byte[(int)n];
    read(f,ByteBuffer.wrap(index.moov),base+p);
   }
   if(type==0x6d646174){
    index.ranges.add(new long[]{p+header,p+n});
   }
   p+=n;
  }

  return index.moov==null?null:index;
 }

 private static void require(boolean ok)throws IOException{
  if(!ok)throw new IOException("MP4の再生区間またはサンプル表を確認できません。TSLは保存済みです。");
 }
 private static long u(byte[] b,int p){return ByteBuffer.wrap(b).getInt(p)&0xffffffffL;}
 private static long value(byte[] b,int p,int w){return w==8?ByteBuffer.wrap(b).getLong(p):u(b,p);}
 private static void put(byte[] b,int p,long n)throws IOException{
  require(n>=0&&n<=0xffffffffL);ByteBuffer.wrap(b).putInt(p,(int)n);
 }
 private static void setDuration(byte[] b,int p,long d)throws IOException{
  if(b[8]==1)ByteBuffer.wrap(b).putLong(p==28?36:32,d);else put(b,p,d);
 }
 private static String name(byte[] b){return new String(b,4,4,java.nio.charset.StandardCharsets.US_ASCII);}
 private static byte[] box(String type,byte[]... parts)throws IOException{
  int size=8;
  for(byte[] p:parts)size=Math.addExact(size,p.length);
  ByteBuffer b=ByteBuffer.allocate(size);b.putInt(size).put(type.getBytes("US-ASCII"));
  for(byte[] p:parts)b.put(p);
  return b.array();
 }
 private static List<byte[]> children(byte[] b)throws IOException{
  List<byte[]> list=new ArrayList<>();
  for(int p=8;p<b.length;){
   int n=(int)u(b,p);require(n>=8&&n<=b.length-p&&list.size()<50000);
   list.add(Arrays.copyOfRange(b,p,p+n));p+=n;
  }
  return list;
 }
 private static byte[] find(byte[] b,String key)throws IOException{
  if(b!=null)for(byte[] x:children(b))if(name(x).equals(key))return x;
  return null;
 }
 private static byte[] get(byte[] b,String key)throws IOException{
  byte[] x=find(b,key);require(x!=null);return x;
 }
 private static long rate(byte[] b){return u(b,b[8]==1?28:20);}
 private static final class Track {
  final byte[] t,tk,md,st,ts,sz;
  final long id,hz;
  long ticks,media,count;
  double start,end;
  Track(byte[] track,byte[] mdia,long scale)throws IOException{
   t=track;tk=get(t,"tkhd");md=get(mdia,"mdhd");id=u(tk,tk[8]==1?28:20);
   hz=rate(md);require(hz>0&&scale>0);
   st=get(get(mdia,"minf"),"stbl");ts=get(st,"stts");sz=find(st,"stsz");
   long runs=u(ts,12);require(runs>0&&runs<=(ts.length-16)/8);
   for(int i=0;i<runs;i++){
    long n=u(ts,16+8*i);count+=n;
    ticks=Math.addExact(ticks,Math.multiplyExact(n,u(ts,20+8*i)));
   }
   double length=(md[8]==1?value(md,32,8):u(md,24))/(double)hz;
   byte[] e=find(find(t,"edts"),"elst");
   if(e!=null){
    int w=e[8]==1?8:4;boolean active=false;
    for(int i=0;i<u(e,12);i++){
     int p=16+i*(2*w+4);require(!active&&u(e,p+2*w)==65536);
     double span=value(e,p,w)/(double)scale;
     long at=w==8?value(e,p+w,w):ByteBuffer.wrap(e).getInt(p+w);
     if(at==-1)start+=span;
     else{require(at>=0);media=at;length=span>0?span:(ticks-media)/(double)hz;active=true;}
    }
   }
   require(length>0);end=start+length;
  }
  boolean matches(Track target){
   return Math.abs(start-target.start)<=.002&&Math.abs(end-target.end)<=.002;
  }
 }
 private static final class MovieIndex {
  final byte[] mv;
  Track a,v;
  MovieIndex(Index file,int audioID)throws IOException{
   require(file!=null);mv=get(file.moov,"mvhd");
   for(byte[] t:children(file.moov))if(name(t).equals("trak")){
    byte[] m=get(t,"mdia");long type=u(get(m,"hdlr"),16);
    if(type==0x76696465&&v==null)v=new Track(t,m,rate(mv));
    if(type==0x736f756e){
     Track candidate=new Track(t,m,rate(mv));
     if(a==null||candidate.id==audioID)a=candidate;
    }
   }
  }
  boolean matches(MovieIndex ref){
   return a!=null&&v!=null&&a.matches(ref.a)&&v.matches(ref.v)
    &&Math.abs((a.start-v.start)-(ref.a.start-ref.v.start))<=.002
    &&Math.abs((a.end-v.end)-(ref.a.end-ref.v.end))<=.002
    &&a.hz==ref.a.hz&&a.media==ref.a.media&&a.count==ref.a.count
    &&a.media+Math.round((a.end-a.start)*a.hz)<=a.ticks+1
    &&Arrays.equals(a.ts,ref.a.ts)&&Arrays.equals(a.sz,ref.a.sz);
  }
 }
 // The new movie timescale is independent of the track timescales.
 private static byte[] timed(Track t,Track window,long scale,long id,byte[] mdia)throws IOException{
  long start=Math.round(window.start*scale),end=Math.round(window.end*scale);
  byte[] tk=t.tk.clone();put(tk,tk[8]==1?28:20,id);setDuration(tk,28,end);
  Arrays.fill(tk,12,tk[8]==1?28:20,(byte)0);
  ByteBuffer e=ByteBuffer.allocate(start==0?20:32);
  e.putInt(0).putInt(start==0?1:2);
  if(start>0)e.putInt((int)start).putInt(-1).putInt(65536);
  require(end>start&&end<=0xffffffffL&&t.media<=Integer.MAX_VALUE);
  e.putInt((int)(end-start)).putInt((int)t.media).putInt(65536);
  return box("trak",tk,box("edts",box("elst",e.array())),mdia);
 }
 private static byte[] sound(Track a,byte[] offsets)throws IOException{
  byte[] sd=get(a.st,"stsd");require(u(sd,12)==1&&u(sd,20)==0x6d703461);
  byte[] h=new byte[25];put(h,8,0x736f756e);
  byte[] refs=new byte[8];put(refs,4,1);
  byte[] dinf=box("dinf",box("dref",refs,box("url ",new byte[]{0,0,0,1})));
  ByteArrayOutputStream table=new ByteArrayOutputStream();
  for(byte[] x:children(a.st)){
   if(Arrays.asList("stsd","stts","stsc","stsz","sgpd","sbgp","sdtp","stss").contains(name(x)))table.write(x);
  }
  byte[] minf=box("minf",box("smhd",new byte[8]),dinf,box("stbl",table.toByteArray(),box("co64",offsets)));
  byte[] md=a.md.clone();Arrays.fill(md,12,md[8]==1?28:20,(byte)0);
  return box("mdia",md,box("hdlr",h),minf);
 }

 // Copy the original access units, including pre-roll. The old index is
 // retired, so only one audio track is exposed and AVC offsets stay valid.
 private static byte[] append(FileChannel input,long base,Index source,Track a,
                              RandomAccessFile out,Cancel cancel)throws Exception{
  byte[] sc=get(a.st,"stsc"),sz=a.sz,oc=find(a.st,"stco");
  int width=4;if(oc==null){oc=get(a.st,"co64");width=8;}
  require(sz!=null&&find(a.st,"ctts")==null&&find(a.st,"senc")==null);
  long chunks=u(oc,12),rules=u(sc,12),fixed=u(sz,12);
  require(chunks<=2000000&&chunks<=a.count&&rules>0&&rules<=chunks&&u(sc,16)==1);
  require(a.count==u(sz,16)&&a.count<=10000000&&(fixed!=0||a.count*4<=sz.length-20));
  ByteBuffer offsets=ByteBuffer.allocate(8+(int)chunks*8);offsets.putInt(0).putInt((int)chunks);
  long mdat=out.length();out.seek(mdat);out.writeInt(1);out.writeInt(0x6d646174);out.writeLong(0);
  int sample=0,rule=0,area=0;long previous=0;
  byte[] buffer=new byte[131072];
  for(int i=0;i<chunks;i++){
   cancel.check();
   if(rule+1<rules&&u(sc,28+rule*12)==i+1L)rule++;
   long count=u(sc,20+rule*12),pos=value(oc,16+width*i,width);
   require(count>0&&sample+count<=a.count&&u(sc,24+rule*12)==1);
   long size=count*fixed;
   if(fixed==0)for(int k=0;k<count;k++)size+=u(sz,20+4*(sample+k));
   sample+=count;
   while(area<source.ranges.size()&&pos>=source.ranges.get(area)[1])area++;
   require(size>0&&pos>=previous&&area<source.ranges.size()&&pos>=source.ranges.get(area)[0]
       &&size<=source.ranges.get(area)[1]-pos);
   offsets.putLong(out.getFilePointer());
   while(size>0){
    int take=(int)Math.min(size,buffer.length);
    read(input,ByteBuffer.wrap(buffer,0,take).slice(),base+pos);
    out.write(buffer,0,take);pos+=take;size-=take;
    if(size>0)cancel.check();
   }
   previous=pos;
  }
  require(sample==a.count);
  long end=out.getFilePointer();out.seek(mdat+8);out.writeLong(end-mdat);out.seek(end);
  return offsets.array();
 }
 static String check(FileChannel input,long base,long size,File file,int trackId,
                     boolean audioWritten,Cancel cancel)throws Exception{
  if(size<0)size=input.size()-base;
  Index original=scan(input,base,size);
  if(original==null){
   if(!audioWritten)throw new IOException("音声の開始時刻を確認できません。TSLは保存済みです。");
   return "packet";
  }
  try(RandomAccessFile out=new RandomAccessFile(file,"rw")){
   Index dst=scan(out.getChannel(),0,out.length());
   MovieIndex src=new MovieIndex(original,trackId),mux=new MovieIndex(dst,-1);
   require(src.a!=null&&src.v!=null&&mux.v!=null);
   if(mux.matches(src))return "unchanged";
   cancel.check();
   byte[] offsets=append(input,base,original,src.a,out,cancel);
   double end=Math.max(src.a.end,src.v.end);long scale=end>4200?100000:1000000;
   byte[] mv=mux.mv;put(mv,mv[8]==1?28:20,scale);setDuration(mv,24,Math.round(end*scale));
   put(mv,mv.length-4,mux.v.id+2);
   byte[] video=timed(mux.v,src.v,scale,mux.v.id,get(mux.v.t,"mdia"));
   byte[] audio=timed(src.a,src.a,scale,mux.v.id+1,sound(src.a,offsets));
   byte[] moov=box("moov",mv,video,audio);
   out.write(moov);
   out.seek(dst.position+4);out.writeInt(0x66726565);out.getFD().sync();
   Index written=scan(out.getChannel(),0,out.length());
   require(written!=null&&written.position+written.moov.length==out.length()
      &&new MovieIndex(written,-1).matches(src));
   return "repaired";
  }
 }
}

