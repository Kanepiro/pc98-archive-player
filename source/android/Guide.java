package jp.tasl.converter.rc;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
public class Guide extends Activity{
 public void onCreate(Bundle b){super.onCreate(b);WebView w=new WebView(this);Util.insets(w);setContentView(w);w.getSettings().setBlockNetworkLoads(true);w.loadUrl("file:///android_asset/guide/index.html#"+getIntent().getStringExtra("id"));}
}
