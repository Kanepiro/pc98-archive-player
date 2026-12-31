package jp.tasl.converter.rc;
import android.media.*;
import android.graphics.Bitmap;
import android.os.SystemClock;
import java.io.*;
import java.nio.*;
class Movie{
 static int audio(MediaExtractor ex)throws IOException{
  for(int i=0;i<ex.getTrackCount();i++){
   String mime=ex.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
   if(mime!=null&&mime.startsWith("audio/")){
    if(!mime.equals("audio/mp4a-latm"))throw new IOException("音声付きMP4はAAC音声の素材に対応します。取消後、TSLのみで変換できます。");
    return i;
   }
  }
  return -1;
 }
 static void checkAudio(Job j)throws Exception{
  MediaExtractor ex=new MediaExtractor();try{ex.setDataSource(j.c,j.input,null);audio(ex);}finally{ex.release();}
 }
 static void fill(Image frame,Bitmap b,int[] pixels){
  int w=b.getWidth(),h=b.getHeight();b.getPixels(pixels,0,w,0,0,w,h);
  for(int k=0;k<3;k++){
   Image.Plane plane=frame.getPlanes()[k];ByteBuffer buf=plane.getBuffer();
   int col=plane.getPixelStride(),row=plane.getRowStride(),d=k==0?1:2;
   for(int y=0;y<h;y+=d)for(int x=0;x<w;x+=d){
    int v=pixels[y*w+x],r=(v>>16)&255,g=(v>>8)&255,bl=v&255;
    int u=k==0?16+((66*r+129*g+25*bl+128)>>8):k==1?128+((-38*r-74*g+112*bl+128)>>8):128+((112*r-94*g-18*bl+128)>>8);
    buf.put(y/d*row+x/d*col,(byte)u);
   }
  }
 }
 static void write(Job j,File dest)throws Exception{
  MediaExtractor ex=new MediaExtractor();MediaCodec codec=null;MediaMuxer mux=null;
  int sourceId=-1;boolean withAudio=false,written=false;
  try(Render r=new Render(j)){
   ex.setDataSource(j.c,j.input,null);int track=audio(ex);
   int w=r.canvasBitmap.getWidth(),h=r.canvasBitmap.getHeight();int[] px=new int[w*h];
   codec=MediaCodec.createEncoderByType("video/avc");
   MediaFormat fmt=MediaFormat.createVideoFormat("video/avc",w,h);
   fmt.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
   fmt.setInteger(MediaFormat.KEY_BIT_RATE,6500000);fmt.setInteger(MediaFormat.KEY_FRAME_RATE,j.fps);
   fmt.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
   codec.configure(fmt,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);codec.start();
   mux=new MediaMuxer(dest.getPath(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
   int audio=-1,video=-1;
   if(track>=0){
    withAudio=true;
    ex.selectTrack(track);
    MediaFormat sound=ex.getTrackFormat(track);
    if(sound.containsKey(MediaFormat.KEY_TRACK_ID))sourceId=sound.getInteger(MediaFormat.KEY_TRACK_ID);
    // MediaMuxer cannot accept negative presentation times. If the first
    // packet is pre-roll, build the AAC track from the source table below.
    if(ex.getSampleTime()>=0)audio=mux.addTrack(sound);
   }
   MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();int sent=0,received=0;
   long last=SystemClock.elapsedRealtime();
   while(true){
    j.s.check();
    if(SystemClock.elapsedRealtime()-last>30000)throw new IOException("MP4作成がタイムアウトしました。TSLは保存済みです。");
    int i=sent<=j.count?codec.dequeueInputBuffer(10000):-1;
    if(i>=0){
     if(sent==j.count)codec.queueInputBuffer(i,0,0,j.duration*1000,MediaCodec.BUFFER_FLAG_END_OF_STREAM);
     else{
      Image im=codec.getInputImage(i);if(im==null)throw new IOException("端末のH.264エンコーダーは非対応です。");
      fill(im,r.frame(sent),px);
      codec.queueInputBuffer(i,0,w*h*3/2,j.time(sent),0);
      j.s.report("MP4を作成　"+(sent+1)+" / "+j.count,700+sent*260/j.count);
     }
     sent++;last=SystemClock.elapsedRealtime();
    }
    int index=codec.dequeueOutputBuffer(info,sent>j.count?10000:0);
    if(index==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){video=mux.addTrack(codec.getOutputFormat());mux.start();}
    if(index>=0){
     if(info.size>0&&(info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){mux.writeSampleData(video,codec.getOutputBuffer(index),info);received++;}
     codec.releaseOutputBuffer(index,false);last=SystemClock.elapsedRealtime();
     if((info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0)break;
    }
   }
   if(received!=j.count)throw new IOException("MP4の画面数を確認できません。");
   info.set(0,0,j.duration*1000,MediaCodec.BUFFER_FLAG_END_OF_STREAM);mux.writeSampleData(video,ByteBuffer.allocateDirect(1),info);
   if(audio>=0){
    ByteBuffer b=ByteBuffer.allocateDirect(1024*1024);
    while(ex.getSampleTime()>=0){
     j.s.check();b.clear();int size=ex.readSampleData(b,0);if(size<0)break;
     info.set(0,size,ex.getSampleTime(),ex.getSampleFlags()&1);mux.writeSampleData(audio,b,info);written=true;ex.advance();
    }
   }
   mux.stop();
  }finally{ex.release();if(codec!=null)codec.release();if(mux!=null)mux.release();}
  if(withAudio){
   j.s.check();
   try(android.content.res.AssetFileDescriptor fd=j.resolver.openAssetFileDescriptor(j.input,"r")){
    if(fd==null)throw new IOException("元音声を再読込できません。TSLは保存済みです。");
    try(FileInputStream in=fd.createInputStream()){
     AudioIndex.check(in.getChannel(),fd.getStartOffset(),fd.getLength(),dest,
       sourceId,written,()->j.s.check());
    }
   }
  }
 }
}
