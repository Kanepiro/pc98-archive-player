package jp.tasl.converter.rc;
import android.content.Context;
import android.graphics.*;
import java.io.*;
import java.nio.*;
import java.util.zip.GZIPInputStream;
import com.caoccao.javet.interop.*;
import com.caoccao.javet.values.reference.V8ValueArrayBuffer;
import static jp.tasl.converter.rc.Util.*;

class Engine implements AutoCloseable{
 V8Runtime vm;
 V8ValueArrayBuffer buffer;
 Bitmap plane;
 Canvas canvas;
 Paint paint=new Paint(Paint.FILTER_BITMAP_FLAG);
 Job j;
 Engine(Job job,String saved)throws Exception{
  j=job;
  vm=V8Host.getV8Instance().createV8Runtime();
  try{
   vm.getExecutor(text(j.c,"engine.js")).executeVoid();
   if(j.mode>=4)asset("glyphs",all(j.c.getAssets().open(j.mode==4?"mode4-atlas30.bin":"shift-atlas20.bin")));
   if(j.mode==5)asset("packed",all(new GZIPInputStream(j.c.getAssets().open("paint-features-20.gz"))));
   if(j.mode>=7)asset("TASL_WASM",all(j.c.getAssets().open("aa5.wasm")));
   vm.getGlobalObject().set("saved",saved);
   vm.getExecutor("TASL.init("+j.mode+","+j.cols+","+j.rows+",saved);saved=null").executeVoid();
   plane=Bitmap.createBitmap(j.sw,j.sh,Bitmap.Config.ARGB_8888);canvas=new Canvas(plane);
   buffer=vm.createV8ValueArrayBuffer(j.sw*j.sh*4);vm.getGlobalObject().set("rgba",buffer);
  }catch(Throwable e){close();throw e;}
 }
 void asset(String key,byte[] bytes)throws Exception{
  try(V8ValueArrayBuffer a=vm.createV8ValueArrayBuffer(bytes.length)){a.getByteBuffer().put(bytes);vm.getGlobalObject().set(key,a);}
 }
 byte[] frame(Bitmap source)throws Exception{
  if(j.mode>=4){
   canvas.drawColor(Color.WHITE);int l=(j.sw-j.w)/2,t=(j.sh-j.h)/2;
   canvas.drawBitmap(source,null,new Rect(l,t,l+j.w,t+j.h),paint);
  }else canvas.drawBitmap(source,null,new Rect(0,0,j.sw,j.sh),paint);
  ByteBuffer b=buffer.getByteBuffer();b.clear();plane.copyPixelsToBuffer(b);
  vm.getExecutor("TASL.run()").executeVoid();
  String r=null;
  for(int i=0;i<2500&&r==null;i++){
   vm.await();
   r=vm.getExecutor("if(failure)throw Error(failure);result").executeString();
   if(r==null)Thread.sleep(4);
  }
  if(r==null||r.length()!=j.record)throw new IOException("文字変換に失敗しました。");
  return r.getBytes("ISO-8859-1");
 }
 String state()throws Exception{return vm.getExecutor("TASL.snapshot()").executeString();}
 public void close()throws Exception{
  if(plane!=null)plane.recycle();if(buffer!=null)buffer.close();if(vm!=null)vm.close();
 }
}
