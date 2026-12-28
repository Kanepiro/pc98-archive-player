"""Exercise the actual Android Java writer on records from the V8 service engine."""
import subprocess,base64,json,re,hashlib
from pathlib import Path as P
job=P('source/android/Job.java').read_text()
src="""import java.io.*;
class Base64 {
 static int NO_WRAP=2;
 static byte[] encode(byte[] b,int f){return java.util.Base64.getEncoder().encode(b);}
}
class WriterTest {
 File data; WriterTest s=this;void check(){}
"""+job[job.index(' int mode,fps'):job.index(' boolean mp4;')]+job[job.index(' void geometry'):job.index(' void save(')]+job[job.index(' void writeTSL'):job.index(' String work()')]+"""
 public static void main(String[] args)throws Exception{
  for(String clip:new String[]{"anime","live"})for(int m=1;m<=8;m++){
   boolean a=clip.equals("anime");
   WriterTest t=new WriterTest();t.mode=m;t.fps=10;t.geometry(a?480:320,a?300:480,a?2000:1800);
   t.data=new File(clip+m+".bin");File out=new File(clip+m+".TSL");
   t.writeTSL(out);if(t.estimate()!=out.length())throw new IOException("estimate");
  }
  for(int m=1;m<=8;m++){
   WriterTest t=new WriterTest();t.mode=m;t.fps=10;
   t.geometry(320,240,999900);t.geometry(320,240,1000000);
   try{t.geometry(320,240,1000100);throw new AssertionError();}catch(IOException expected){}
   t.fps=1;t.geometry(320,240,7199999);t.geometry(320,240,7200000);
   try{t.geometry(320,240,7200001);throw new AssertionError();}catch(IOException expected){}
   t.geometry(3840,2160,1000);try{t.geometry(3841,2160,1000);throw new AssertionError();}catch(IOException expected){}
  }
 }
}
"""
d=P('qa/java-host');d.mkdir(exist_ok=True)
(d/'WriterTest.java').write_text(src)
rows=[]
for clip in ['anime','live']:
 for mode in range(1,9):
  name=clip+str(mode)
  ref=P('results','candidate-android-core-'+clip,str(mode)+'.TSL').read_bytes()
  head,clock,payload=ref.split(b'\x0c\r\n',2)
  fields=head.split(b'\r\n');n,cols,h=map(int,fields[1:4]);unit=(cols+2)*h+3
  off=[base64.b64decode(f) for f in re.findall(rb'# TASL_MODE4_OFFSETS \d+ ([^\r\n]+)',head)]or[b'']*n
  assert len(payload)==unit*n+1
  (d/(name+'.bin')).write_bytes(b''.join(payload[i*unit:(i+1)*unit]+off[i]for i in range(n)))
  rows.append((name,ref))
jdk=next(P('tools').glob('jdk-*/bin')).resolve()
subprocess.run([jdk/'javac.exe','-encoding','UTF-8','WriterTest.java'],cwd=d,check=True)
subprocess.run([jdk/'java.exe','WriterTest'],cwd=d,check=True)
r={}
for name,ref in rows:
 raw=(d/(name+'.TSL')).read_bytes();assert raw==ref,name
 r[name]=dict(length=len(raw),sha256=hashlib.sha256(raw).hexdigest())
print('Java writer and geometry OK',len(r))
P('qa/java-writer.json').write_text(json.dumps(r,indent=2))
