package jp.tasl.converter.rc;
import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.os.*;
import android.util.Log;
import java.io.*;
import static jp.tasl.converter.rc.Util.*;

public class Convert extends Service {
 static volatile boolean active;
 volatile boolean pause,cancel,timeout;
 NotificationManager nm;
 SharedPreferences p;
 PowerManager.WakeLock wake;
 long last;
 public IBinder onBind(Intent i){return null;}
 public void onCreate(){
  super.onCreate();nm=getSystemService(NotificationManager.class);p=prefs(this);
  nm.createNotificationChannel(new NotificationChannel("work","変換の進み具合",NotificationManager.IMPORTANCE_LOW));
  nm.createNotificationChannel(new NotificationChannel("result","変換の完了・中断",NotificationManager.IMPORTANCE_DEFAULT));
 }
 PendingIntent intent(String action,int request){
  boolean home=action.equals("home")||action.equals("resume");
  Intent i=new Intent(this,home?Main.class:Convert.class).setAction(action);
  int f=PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT;
  return home?PendingIntent.getActivity(this,request,i,f):PendingIntent.getService(this,request,i,f);
 }
 Notification notification(String msg,int percent,boolean running){
  Notification.Builder b=new Notification.Builder(this,running?"work":"result").setSmallIcon(android.R.drawable.stat_sys_download_done)
   .setContentTitle(running?"TASL　変換中":"TASL　動画変換").setContentText(msg).setStyle(new Notification.BigTextStyle().bigText(msg))
   .setOnlyAlertOnce(running).setContentIntent(intent("home",1)).setOngoing(running).setAutoCancel(!running);
  if(running)b.setProgress(1000,percent,percent==0).addAction(0,"一時停止",intent("pause",2)).addAction(0,"取消",intent("cancel",3));
  else if(!"done".equals(p.getString("state",""))&&!"cancelled".equals(p.getString("state","")))b.addAction(0,"再開画面へ",intent("resume",4));
  return b.build();
 }
 void notice(int id,Notification note){try{nm.notify(id,note);}catch(SecurityException ignored){}}
 void report(String msg,int progress)throws InterruptedException{
  check();
  long now=SystemClock.elapsedRealtime();if(now-last<600)return;last=now;
  p.edit().putString("msg",msg).putInt("progress",progress).apply();notice(7,notification(msg,progress,true));
 }
 void check()throws InterruptedException{if(cancel||pause||timeout)throw new InterruptedException();}
 public int onStartCommand(Intent in,int flags,int id){
  String a=in==null?"":in.getAction();
  if("cancel".equals(a))cancel=true;
  if("pause".equals(a))pause=true;
  if(active)return START_NOT_STICKY;
  if(!"start".equals(a)||"done".equals(p.getString("state",""))||"cancelled".equals(p.getString("state",""))){stopSelf();return START_NOT_STICKY;}
  active=true;cancel=pause=timeout=false;nm.cancel(8);
  try{
   Notification n=notification("動画と保存先を確認しています",0,true);
   if(Build.VERSION.SDK_INT>=29)startForeground(7,n,Build.VERSION.SDK_INT>=35?ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING:ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
   else startForeground(7,n);
   wake=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"TASL:video");
   wake.acquire(6*3600_000L);p.edit().putString("state","running").putString("msg","動画を確認中").commit();
   new Thread(()->{
    String state="done",msg;
    try{msg=new Job(this).work();}
    catch(InterruptedException stop){state=cancel?"cancelled":"paused";msg=cancel?"取り消しました。":"一時停止しました。確定済みの位置から再開できます。";}
    catch(Throwable err){Log.e("TASL","Conversion failed",err);state="failed";msg="変換を停止しました。"+(err.getMessage()!=null?err.getMessage():"動画形式や空き容量を確認してください。");}
    finish(state,msg);
   },"tasl-media").start();
  }catch(Throwable e){finish("failed","処理を開始できません。時間制限や端末設定を確認し、画面を開いて再開してください。");}
  return START_NOT_STICKY;
 }
 void releaseWake(){if(wake!=null&&wake.isHeld())wake.release();}
 void finish(String state,String msg){
  new Handler(Looper.getMainLooper()).post(()->{
   if(!timeout){
    p.edit().putString("state",state).putString("msg",msg).putInt("progress",state.equals("done")?1000:p.getInt("progress",0)).commit();
    notice(8,notification(msg,0,false));
   }
   releaseWake();stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();active=false;
  });
 }
 @Override public void onTimeout(int id,int type){
  timeout=true;
  p.edit().putString("state","timeout").putString("msg","OSの時間制限です。画面を開いて続きから再開してください。").apply();
  releaseWake();stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();
  notice(8,notification(p.getString("msg","時間制限"),0,false));
 }
 public void onDestroy(){if(active)pause=true;releaseWake();super.onDestroy();}
}
