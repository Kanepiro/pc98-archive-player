package jp.tasl.converter.rc;
import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.*;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.util.*;
import static jp.tasl.converter.rc.Util.*;

public class Main extends Activity {
 SharedPreferences p;
 LinearLayout box;
 TextView status,detail,info;
 Button input,out,start,pause,cancel,open,movie;
 Spinner mode,fps;
 CheckBox mp4;
 JSONArray catalog;
 ProgressBar progress;
 final Handler handler=new Handler(Looper.getMainLooper());
 final Runnable update=new Runnable(){public void run(){refresh();handler.postDelayed(this,600);}};
 int color=0xff0a353b;
 TextView title(String s,int size){
  TextView v=new TextView(this);v.setText(s);v.setTextSize(size);v.setTextColor(color);
  v.setPadding(6,18,6,14);box.addView(v);return v;
 }
 Button button(String s,View.OnClickListener click){
  Button v=new Button(this);v.setText(s);v.setAllCaps(false);v.setOnClickListener(click);box.addView(v,-1,-2);return v;
 }
 Spinner choose(String[] values,int i){
  Spinner s=new Spinner(this);ArrayAdapter<String> a=new ArrayAdapter<>(this,android.R.layout.simple_spinner_item,values);
  a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
  s.setAdapter(a);s.setSelection(i);box.addView(s,-1,dp(this,52));return s;
 }
 public void onCreate(Bundle state){
  super.onCreate(state);p=prefs(this);
  ScrollView scroll=new ScrollView(this);box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);
  scroll.addView(box);scroll.setBackgroundColor(0xfff6faf9);insets(scroll);setContentView(scroll);
  title("TASL   /   動画を文字に",24).setTypeface(Typeface.DEFAULT_BOLD);
  title("公開テスト版  v0.3.54-rc2　端末内で変換",14);
  input=button("1　動画を選ぶ",v->pick(false));
  out=button("2　保存フォルダーを選ぶ",v->pick(true));
  info=title("",14);title("3　変換方式",16);
  try{
   catalog=new JSONArray(text(this,"modes.json"));String[] choices=new String[8];
   for(int i=0;i<8;i++)choices[i]="モード"+(i+1)+"　"+catalog.getJSONObject(i).getString("name");
   mode=choose(choices,p.getInt("mode",1)-1);
  }catch(Exception e){throw new IllegalStateException(e);}
  detail=title("",15);
  mode.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
   public void onItemSelected(AdapterView<?> a,View v,int i,long id){
    try{detail.setText("モード"+(i+1)+"　"+catalog.getJSONObject(i).getString("name")+"\n"+catalog.getJSONObject(i).getString("desc")+(i>=6?"\n文字は20px固定。5pxは輪郭処理の幅です。":"")
      +"\n"+(i==3?"30px":i>3?"20px":"24px相当")+" ・ 元の縦横比");}catch(Exception ignored){}
   }
   public void onNothingSelected(AdapterView<?> a){}
  });
  button("変換方式と保存について　全8種の見本",v->guide("modes"));
  fps=choose(new String[]{"5 fps","10 fps（標準）","15 fps","24 fps","30 fps"},p.getInt("fi",1));
  mp4=new CheckBox(this);mp4.setText("TSLと一緒にMP4を保存（音声はAAC対応）");mp4.setChecked(p.getBoolean("mp4",false));box.addView(mp4);
  start=button("変換を開始",v->begin());start.setTextColor(Color.WHITE);start.setBackgroundColor(0xff086356);
  progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);progress.setMax(1000);box.addView(progress,-1,dp(this,17));
  status=title("",16);
  pause=button("一時停止",v->send("pause"));
  cancel=button("変換を取り消す",v->{
   if(Convert.active)send("cancel");else{p.edit().putString("state","cancelled").putString("msg","取り消しました。").apply();refresh();}
  });
  open=button("完成したTSLを再生",v->startActivity(new Intent(this,Playback.class)));
  movie=button("完成したMP4を開く",v->{
   try{startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(p.getString("mp4uri","")),"video/mp4").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));}
   catch(Exception e){toast("ファイルアプリで保存先を開いてください。");}
  });
  title("変換中は画面を消しても処理を続けます。OSの制限で中断する場合があります。Android 15以降は原則24時間で合計6時間まで。通知を許可しなくてもここで結果を確認できます。",14);
  button("使い方ガイド",v->guide("android"));
  button("動画のWeb版を開く",v->web("https://pc98-archive-player-seven.vercel.app/mobile/"));
  button("TASLカメラを開く",v->web("https://tasl-camera.vercel.app/"));
 }
 void guide(String id){startActivity(new Intent(this,Guide.class).putExtra("id",id));}
 void web(String url){try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}catch(Exception e){toast("ブラウザーを確認してください。");}}
 void toast(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
 void pick(boolean tree){
  Intent i=new Intent(tree?Intent.ACTION_OPEN_DOCUMENT_TREE:Intent.ACTION_OPEN_DOCUMENT);
  if(!tree)i.setType("video/*").addCategory(Intent.CATEGORY_OPENABLE);
  i.putExtra(Intent.EXTRA_LOCAL_ONLY,true).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION|(tree?Intent.FLAG_GRANT_WRITE_URI_PERMISSION:0));
  startActivityForResult(i,tree?2:1);
 }
 protected void onActivityResult(int req,int code,Intent data){
  super.onActivityResult(req,code,data);if(code!=RESULT_OK||data==null||data.getData()==null||Convert.active)return;
  Uri u=data.getData();int flags=data.getFlags()&3;
  try{
   getContentResolver().takePersistableUriPermission(u,flags);
   p.edit().putString(req==1?"input":"dest",u.toString()).putString(req==1?"inputName":"destName",req==1?name(this,u):DocumentsContract.getTreeDocumentId(u)).commit();
  }catch(Exception e){toast("端末内の読み書きできる場所を選んでください。");}refresh();
 }
 boolean pending(){String s=p.getString("state","");return !s.isEmpty()&&!s.equals("done")&&!s.equals("cancelled");}
 void refresh(){
  boolean busy=Convert.active,lock=pending()||busy,done="done".equals(p.getString("state",""))&&!busy;
  for(View v:new View[]{mode,fps,mp4})v.setEnabled(!lock);
  out.setEnabled(!busy);input.setEnabled(!busy);
  start.setVisibility(busy?8:0);start.setText(lock?"続きから再開":done?"新しい変換を開始":"変換を開始");
  pause.setVisibility(busy?0:8);cancel.setVisibility(lock?0:8);
  open.setVisibility(done?0:8);movie.setVisibility(done&&!p.getString("mp4uri","").isEmpty()?0:8);
  progress.setProgress(p.getInt("progress",0));
  info.setText(p.getString("inputName","未選択")+"  →  "+p.getString("destName","未指定"));
  String message=p.getString("msg","動画と保存先を指定してください。");if(lock&&!busy)message+="\n確定済み "+p.getInt("confirmed",0)+" 画面";
  status.setText(message+(lock&&!busy?"\n中断中。必要に応じて同じ素材と保存先を選び、続きから再開してください。":"")+
    (!getSystemService(NotificationManager.class).areNotificationsEnabled()?"\n通知オフ ・ 結果はこの画面で確認できます。":""));
 }
 void begin(){
  if(Convert.active)return;
  if(!p.contains("input")||!p.contains("dest")){toast("動画と保存先を指定してください。");return;}
  if(Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED&&!p.getBoolean("asked",false)){
   p.edit().putBoolean("asked",true).apply();requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},42);return;
  }
  if(!pending()){
   int fi=fps.getSelectedItemPosition();
   p.edit().putInt("confirmed",0).putInt("mode",1+mode.getSelectedItemPosition()).putBoolean("mp4",mp4.isChecked()).putInt("fi",fi).putInt("fps",new int[]{5,10,15,24,30}[fi]).putString("id",UUID.randomUUID().toString().substring(0,12)).putString("state","start").putString("mp4uri","").putString("msg","準備中").putInt("progress",0).commit();
  }
  try{startForegroundService(new Intent(this,Convert.class).setAction("start"));start.setEnabled(false);handler.postDelayed(()->start.setEnabled(true),1000);}
  catch(Exception e){toast("処理を開始できません。アプリを開き直して再開してください。");}
 }
 public void onRequestPermissionsResult(int req,String[] a,int[] b){super.onRequestPermissionsResult(req,a,b);if(req==42)begin();}
 void send(String action){startService(new Intent(this,Convert.class).setAction(action));}
 protected void onResume(){super.onResume();handler.post(update);}
 protected void onPause(){handler.removeCallbacks(update);super.onPause();}
}
class Util {
 static SharedPreferences prefs(Context c){return c.getSharedPreferences("tasl",0);}
 static int dp(Context c,int v){return Math.round(v*c.getResources().getDisplayMetrics().density);}
 static void insets(View v){int n=dp(v.getContext(),16);v.setPadding(n,n,n,n);v.setOnApplyWindowInsetsListener((view,i)->{view.setPadding(n,n+i.getSystemWindowInsetTop(),n,n+i.getSystemWindowInsetBottom());return i;});}
 static byte[] all(InputStream in)throws IOException{try(InputStream r=in;ByteArrayOutputStream o=new ByteArrayOutputStream()){byte[] b=new byte[32768];int n;while((n=r.read(b))>0)o.write(b,0,n);return o.toByteArray();}}
 static String text(Context c,String f)throws IOException{return new String(all(c.getAssets().open(f)),"UTF-8");}
 static String name(Context c,Uri u)throws IOException{try(android.database.Cursor q=c.getContentResolver().query(u,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){if(q!=null&&q.moveToFirst())return q.getString(0);}return "動画";}
}
