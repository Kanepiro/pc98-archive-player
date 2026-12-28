package jp.tasl.converter.rc;
import android.app.*;
import android.graphics.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.Charset;

class Render implements Closeable{
 final Job j; RandomAccessFile file;
 String glyphs;Bitmap sheet,canvasBitmap;Canvas canvas;Paint mark=new Paint(Paint.ANTI_ALIAS_FLAG);byte[] buf;int[] argb;
 Render(Job j)throws Exception{
  this.j=j;file=new RandomAccessFile(j.data,"r");buf=new byte[j.record];
  int cell=j.cell;
  if(j.mode>=4){
   glyphs=Util.text(j.c,"palette.txt").split("\n")[j.mode==4?0:1].replace("\r","");
   byte[] masks=Util.all(j.c.getAssets().open(j.mode==4?"mode4-atlas30.bin":"shift-atlas20.bin"));
   int[] colors=new int[masks.length];
   for(int i=0;i<colors.length;i++)colors[i]=(masks[i]<<24)|0xe3f4e8;
   int groups=masks.length/(cell*cell);
   sheet=Bitmap.createBitmap(cell,groups*cell,Bitmap.Config.ARGB_8888);
   sheet.setPixels(colors,0,cell,0,0,cell,groups*cell);
  }
  canvasBitmap=Bitmap.createBitmap((j.w+1)&~1,(j.h+1)&~1,Bitmap.Config.ARGB_8888);
  canvas=new Canvas(canvasBitmap);mark.setColor(0xffe3f4e8);mark.setTypeface(Typeface.MONOSPACE);
 }
 Bitmap frame(int i)throws Exception{
  file.seek((long)i*j.record);file.readFully(buf);canvas.drawColor(0xff080d12);
  int cell=j.cell,ox=(j.sw-j.w)/2,oy=(j.sh-j.h)/2;float step=j.w/(float)j.cols,line=j.h/(float)j.rows;
  mark.setTextSize(line*.90f);
  for(int y=0;y<j.rows;y++){
   String row=new String(buf,(j.cols+2)*y,j.cols,Charset.forName("windows-31j"));
   int x=0;for(int a=0;a<row.length();a++){
    char ch=row.charAt(a);
    if(j.mode>=4){
     int k=j.body+(y*j.cols/2+a)*2,b=glyphs.indexOf(ch);
     if(ch=='　'||b<0)continue;
     int dx=a*cell+buf[k]-60-ox,dy=y*cell+buf[k+1]-60-oy;
     canvas.drawBitmap(sheet,new Rect(0,b*cell,cell,(b+1)*cell),new Rect(dx,dy,dx+cell,dy+cell),null);
    }else{
     String str=String.valueOf(ch);int n=ch<128?1:2;
     if(ch!=' '&&ch!='　'){mark.setTextScaleX(1);mark.setTextScaleX(step*n/Math.max(1,mark.measureText(str)));canvas.drawText(str,x*step,(y+.86f)*line,mark);}
     x+=n;
    }
   }
  }
  return canvasBitmap;
 }
 public void close()throws IOException{file.close();if(sheet!=null)sheet.recycle();canvasBitmap.recycle();}
}
public class Playback extends Activity{
 Handler timer=new Handler(Looper.getMainLooper());Render r;Job j;ImageView im;SeekBar seek;long start;Button toggle;boolean running;
 public void onCreate(Bundle b){super.onCreate(b);
  try{
   j=new Job(this);j.geometry(j.p.getInt("w",0),j.p.getInt("h",0),j.p.getLong("duration",0));r=new Render(j);
   LinearLayout box=new LinearLayout(this);box.setOrientation(1);Util.insets(box);
   im=new ImageView(this);box.addView(im,new LinearLayout.LayoutParams(-1,0,1));seek=new SeekBar(this);seek.setMax(j.count-1);box.addView(seek);
   toggle=new Button(this);toggle.setOnClickListener(v->{if(running)pause();else play();});box.addView(toggle);setContentView(box);
   seek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
    public void onStartTrackingTouch(SeekBar s){pause();}
    public void onProgressChanged(SeekBar s,int i,boolean user){if(user)showFrame(i);}
    public void onStopTrackingTouch(SeekBar s){}
   });play();
  }catch(Exception e){Toast.makeText(this,"保存したTSLをWeb版で開いてください。",1).show();finish();}
 }
 void showFrame(int i){try{im.setImageBitmap(r.frame(i));im.invalidate();seek.setProgress(i);}catch(Exception e){pause();}}
 Runnable tick=new Runnable(){public void run(){
  long time=SystemClock.uptimeMillis()-start;
  if(time>=j.duration){showFrame(j.count-1);pause();return;}
  int i=Math.max(0,Math.min(j.count-1,(int)(time*j.fps/1000)));
  while(i>0&&j.time(i)>1000*time)i--;while(i<j.count-1&&j.time(i+1)<=1000*time)i++;
  showFrame(i);timer.postDelayed(this,Math.max(5,(i+1<j.count?j.time(i+1)/1000:j.duration)-(SystemClock.uptimeMillis()-start)));
 }};
 void play(){running=true;toggle.setText("一時停止");start=SystemClock.uptimeMillis()-(seek.getProgress()==j.count-1?0:j.time(seek.getProgress())/1000);tick.run();}
 void pause(){timer.removeCallbacks(tick);running=false;if(toggle!=null)toggle.setText("再生");}
 protected void onPause(){pause();super.onPause();}
 protected void onDestroy(){try{if(r!=null)r.close();}catch(Exception ignored){}super.onDestroy();}
}
