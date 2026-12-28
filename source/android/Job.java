package jp.tasl.converter.rc;
import android.content.*;
import android.database.Cursor;
import android.graphics.*;
import android.media.*;
import android.net.Uri;
import android.os.*;
import android.provider.DocumentsContract;
import android.util.AtomicFile;
import android.util.Base64;
import android.system.*;
import java.io.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.CRC32;
import org.json.*;
import static jp.tasl.converter.rc.Util.*;
import static android.provider.DocumentsContract.*;

class Job{
 final Context c;final Convert s;final SharedPreferences p;final ContentResolver resolver;
 int mode,fps,w,h,cols,rows,sw,sh,cell,count,record,pos,body,ticks;
 long duration;
 boolean mp4;
 Uri input,tree,folder;
 File dir,data;
 String id,stem;
 AtomicFile ck;
 final CRC32 crc=new CRC32();
 Job(Context context){
  c=context;s=c instanceof Convert?(Convert)c:null;p=prefs(c);resolver=c.getContentResolver();
  id=p.getString("id","");mode=p.getInt("mode",1);fps=p.getInt("fps",10);mp4=p.getBoolean("mp4",false);
  stem="TASL_"+id+"_Mode"+mode;
  input=Uri.parse(p.getString("input",""));tree=Uri.parse(p.getString("dest",""));
  dir=new File(c.getFilesDir(),"job-"+id);data=new File(dir,"frames");ck=new AtomicFile(new File(dir,"progress"));
 }
 void geometry(int width,int height,long ms)throws Exception{
  w=width;h=height;duration=ms;
  if(duration<1||duration>7200000||w<1||h<1||(long)w*h>8294400)throw new IOException("7,200秒・約830万画素以内の動画を選んでください。");
  count=(int)Math.ceil(ms/1000.0*fps);
  if(count>10000)throw new IOException("10,000画面を超えます。短くするか、取消後にfpsを下げてください。");
  ticks=(int)Math.max(1,Math.round(ms*.06));
  cell=mode==4?30:mode>=5?20:24;
  if(mode>=4){
   cols=2*((w+cell-1)/cell);rows=(h+cell-1)/cell;sw=cols/2*cell;sh=rows*cell;
  }else{
   double scale=Math.min(1,Math.min(1920./w,2400./h));
   cols=2*Math.max(2,(int)Math.round(w*scale/24));rows=Math.max(4,(int)Math.round(h*scale/24));
   sw=cols*(mode==3?6:4);sh=rows*(mode==3?6:4);
  }
  if(cols>512||rows>256)throw new IOException("文字格子が512列・256行を超えます。");
  body=(cols+2)*rows+3;pos=mode>=4?cols*rows:0;record=body+pos;
  if(estimate()>268435456L)throw new IOException("位置情報を含めるとTSLの上限256 MiBを超えます。");
 }
 long estimate(){
  long n=header().length()+12L+count*(long)body;
  for(int i=0;i<count;i++)n+=schedule(i).length()+(pos==0?0:marker(i).length()+4*((pos+2)/3)+2);
  return n;
 }
 String header(){
  String[] titles={"","Video conversion","Video conversion - Halftone","Video conversion - Quality","Video conversion - AA Artisan","Video conversion - Closed Fill","Video conversion - Level 6 Shift"};
  String a="1.08\r\n"+count+"\r\n"+cols+"\r\n"+rows+"\r\n1\r\n-1\r\n"+titles[Math.min(mode,6)]+"\r\n";
  if(mode==2)a+="# TASL_HALFTONE_PROFILE 2001\r\n";
  if(mode>=4)a+=(mode==4?"# TASL_MODE4_CELL30":"# TASL_SHIFT_GRID 2 20 "+w+" "+h)+"\r\n# TASL_MODE4_TIMING "+fps+" "+(duration%1000==0?Long.toString(duration/1000):Double.toString(duration/1000.))+"\r\n";
  return a;
 }
 String marker(int i){return "# TASL_MODE4_OFFSETS "+i+" ";}
 long tick(int i){return Math.round(i*(double)ticks/count);}
 long time(int i){return mode>=4?Math.round(i*1e6/fps):Math.round(tick(i)*1e6/60);}
 String schedule(int i){return (i+1)+" "+(tick(i+1)-tick(i))+"\r\n";}
 void save(int done,String state,String fingerprint)throws Exception{
  JSONObject a=new JSONObject().put("next",done).put("state",state).put("identity",fingerprint).put("crc",crc.getValue());
  byte[] bytes=a.toString().getBytes("UTF-8");
  FileOutputStream f=ck.startWrite();try{f.write(bytes);ck.finishWrite(f);}catch(Exception e){ck.failWrite(f);throw e;}
  p.edit().putInt("confirmed",done).apply();
 }
 String hash(InputStream source)throws Exception{
  MessageDigest m=MessageDigest.getInstance("SHA-256");
  try(InputStream f=source){byte[] b=new byte[262144];int n;while((n=f.read(b))>0){s.check();m.update(b,0,n);}}
  return Base64.encodeToString(m.digest(),2);
 }
 Uri find(String file)throws Exception{
  Uri list=buildChildDocumentsUriUsingTree(tree,getTreeDocumentId(tree));
  try(Cursor q=resolver.query(list,new String[]{Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME},null,null,null)){
   if(q==null)throw new IOException("保存場所を開けません。");
   while(q.moveToNext())if(file.equals(q.getString(1)))return buildDocumentUriUsingTree(tree,q.getString(0));
  }
  return null;
 }
 void storage()throws Exception{
  folder=buildDocumentUriUsingTree(tree,getTreeDocumentId(tree));
  long need=estimate()+(mp4?duration*1100:0)+16L*1024*1024;
  if(dir.getUsableSpace()<need+record*(long)count)throw new IOException("本体の空き容量が足りません。");
  Uri test=createDocument(resolver,folder,"application/octet-stream",UUID.randomUUID().toString()+".part");
  if(test==null)throw new IOException("端末内の書き込み可能なフォルダーを選択してください。");
  try(ParcelFileDescriptor fd=resolver.openFileDescriptor(test,"rw")){
   StructStatVfs st=Os.fstatvfs(fd.getFileDescriptor());
   if(st.f_bavail*st.f_frsize<need+(Os.stat(dir.getAbsolutePath()).st_dev==Os.fstat(fd.getFileDescriptor()).st_dev?need+record*(long)count:0L))throw new IOException("保存先の空き容量が足りません。");
   Os.write(fd.getFileDescriptor(),new byte[]{42},0,1);
  }finally{deleteDocument(resolver,test);}
 }
 Uri publish(File file,String extension)throws Exception{
  s.check();String name=stem+extension;Uri out=find(name);
  String digest=hash(new FileInputStream(file));
  if(out!=null){
   if(digest.equals(hash(resolver.openInputStream(out))))return out;
   throw new IOException("同名の別ファイルがあります。別のフォルダーを選んでください。");
  }
  Uri part=find(name+".part");
  if(part==null)part=createDocument(resolver,folder,"application/octet-stream",name+".part");
  if(part==null||!name(c,part).equals(name+".part"))throw new IOException("保存先が一時ファイルに対応しません。");
  boolean committed=false;
  try{
  try(InputStream f=new FileInputStream(file);OutputStream to=resolver.openOutputStream(part,"wt")){
   byte[] buf=new byte[131072];int n;
   while((n=f.read(buf))>0){s.check();to.write(buf,0,n);}
  }
  if(!digest.equals(hash(resolver.openInputStream(part))))throw new IOException("保存先を検証できません。");
  s.check();out=renameDocument(resolver,part,name);
  if(out==null||!name.equals(name(c,out)))throw new IOException("端末本体の別のフォルダーを選んでください。");
  committed=true;return out;
  }finally{
   if(!committed&&s.cancel)try{deleteDocument(resolver,part);}catch(Exception ignored){}
  }
 }
 void writeTSL(File file)throws Exception{
  try(RandomAccessFile frames=new RandomAccessFile(data,"r");DataOutputStream out=new DataOutputStream(new BufferedOutputStream(new FileOutputStream(file)))){
   out.writeBytes(header());byte[] offset=new byte[pos],row=new byte[body];
   if(pos>0)for(int i=0;i<count;i++){
    s.check();frames.seek((long)i*record+body);frames.readFully(offset);
    out.writeBytes(marker(i));out.write(Base64.encode(offset,Base64.NO_WRAP));out.writeBytes("\r\n");
   }
   out.writeBytes("\f\r\n");for(int i=0;i<count;i++)out.writeBytes(schedule(i));
   out.writeBytes("0 0\r\n\f\r\n");
   for(int i=0;i<count;i++){s.check();frames.seek((long)i*record);frames.readFully(row);out.write(row);}
   out.writeByte(26);
  }
  if(file.length()>268435456L)throw new IOException("TSLの容量制限を超えました。");
 }
 String work()throws Exception{
  File[] items=c.getFilesDir().listFiles();
  if(items!=null)for(File old:items)if(old.isDirectory()&&!old.equals(dir)&&old.getName().matches("job-[0-9a-f]{8}-[0-9a-f]{3}")){
   for(String n:new String[]{"frames","animation.TSL","progress","progress.bak","progress.new","video.mp4"})new File(old,n).delete();
   old.delete();
  }
  dir.mkdirs();s.report("動画と保存先を確認中",0);
  try(ParcelFileDescriptor handle=resolver.openFileDescriptor(input,"r")){
   long size=handle.getStatSize();if(size<=0||size>2147483648L)throw new IOException("2 GiB以内の端末内の動画を選んでください。");
  }
  MediaMetadataRetriever r=new MediaMetadataRetriever();
  try{
   r.setDataSource(c,input);int x=Integer.parseInt(r.extractMetadata(18)),y=Integer.parseInt(r.extractMetadata(19));
   String rot=r.extractMetadata(24);boolean turn="90".equals(rot)||"270".equals(rot);
   geometry(turn?y:x,turn?x:y,Long.parseLong(r.extractMetadata(9)));
   storage();
   if(mp4)Movie.checkAudio(this);
   String fp=hash(resolver.openInputStream(input))+":"+mode+":"+fps+":"+mp4+":"+w+":"+h+":"+duration+":54";
   int done=0;String saved="";
   try(RandomAccessFile f=new RandomAccessFile(data,"rw")){
    if(ck.getBaseFile().exists()||new File(dir,"progress.bak").exists()){
     JSONObject a=new JSONObject(new String(ck.readFully(),"UTF-8"));
     if(!fp.equals(a.getString("identity")))throw new IOException("元と同じ動画を選択してください。");
     done=a.getInt("next");saved=a.getString("state");
     if(done<0||done>count||f.length()<(long)done*record)throw new IOException("途中保存が不完全です。");
     byte[] check=new byte[record];for(int i=0;i<done;i++){s.check();f.readFully(check);crc.update(check);}
     if(a.getLong("crc")!=crc.getValue())throw new IOException("途中保存が破損しています。");
    }else save(0,"",fp);
    f.setLength((long)done*record);f.seek(f.length());
    if(done<count)try(Engine e=new Engine(this,saved)){
     for(int i=done;i<count;i++){
      s.check();
      Bitmap frame=r.getScaledFrameAtTime(time(i),MediaMetadataRetriever.OPTION_CLOSEST,sw,sh);
      if(frame==null)throw new IOException("動画を復号できません。H.264 MP4をご利用ください。");
      byte[] buf;try{buf=e.frame(frame);}finally{frame.recycle();}
      if(s.cancel||s.timeout)s.check();
      f.write(buf);crc.update(buf);
      if((i+1)%16==0||i+1==count||s.pause){
       f.getFD().sync();save(i+1,e.state(),fp);done=i+1;
      }
      s.report("モード"+mode+"　"+(i+1)+" / "+count+"画面　確定 "+done,(i+1)*(mp4?700:950)/count);
     }
    }
   }
  }finally{r.release();}
  s.check();File tsl=new File(dir,"animation.TSL");writeTSL(tsl);
  Uri out=publish(tsl,".TSL");p.edit().putString("tsluri",out.toString()).putString("msg","TSL保存済み。MP4を準備中").commit();
  if(mp4){
   File movie=new File(dir,"video.mp4");Movie.write(this,movie);
   Uri dst=publish(movie,".mp4");p.edit().putString("mp4uri",dst.toString()).commit();movie.delete();
  }
  p.edit().putInt("w",w).putInt("h",h).putLong("duration",duration).putString("last",id).commit();
  tsl.delete();
  return "完了　"+stem+".TSL"+(mp4?" と MP4":"");
 }
}
