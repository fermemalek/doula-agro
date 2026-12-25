package com.doula.agro.testsim.c9;
import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import androidx.test.uiautomator.Until;
import com.fermemalek.doulaagro.MainActivity;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public final class FmAGWebViewTest{
 static final String PW="FICTIF-AG-C9-12345";
 static final String STATUS="document.querySelector('#ag-status')?.textContent||''";
 static final String NSTATUS="document.querySelector('#ag-notif-status')?.textContent||''";
 static Context ctx(){Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();assertEquals("com.doula.agro.testsim.c9",c.getPackageName());assertEquals(PackageManager.PERMISSION_DENIED,c.checkSelfPermission(Manifest.permission.INTERNET));return c;}
 static String eval(ActivityScenario<MainActivity> s,String js)throws Exception{
  AtomicReference<String> value=new AtomicReference<>();CountDownLatch done=new CountDownLatch(1);
  s.onActivity(a->{if(a.getBridge()==null||a.getBridge().getWebView()==null){value.set("null");done.countDown();return;}a.getBridge().getWebView().evaluateJavascript(js,v->{value.set(v);done.countDown();});});
  assertTrue("WebView JS timeout",done.await(10,TimeUnit.SECONDS));return value.get();
 }
 static void waitTrue(ActivityScenario<MainActivity> s,String expr,String label)throws Exception{
  long until=SystemClock.elapsedRealtime()+50000;while(SystemClock.elapsedRealtime()<until){try{if("true".equals(eval(s,expr)))return;}catch(IllegalStateException transientActivity){}SystemClock.sleep(300);}
  String detail;try{detail=eval(s,"document.body.innerText");}catch(Exception ex){detail="Activity unavailable";}fail(label+" : "+detail);
 }
 static void status(ActivityScenario<MainActivity> s,String expr,String part)throws Exception{waitTrue(s,"("+expr+").includes("+JSONObject.quote(part)+")","Statut "+part);}
 static void click(ActivityScenario<MainActivity> s,String id)throws Exception{waitTrue(s,"!!document.querySelector('#"+id+"')&&!document.querySelector('#"+id+"').disabled","Bouton "+id);assertEquals("true",eval(s,"(()=>{document.querySelector('#"+id+"').click();return true})()"));}
 static void password(ActivityScenario<MainActivity> s,String p,boolean confirm)throws Exception{String q=JSONObject.quote(p);assertEquals("true",eval(s,"(()=>{document.querySelector('#ag-password').value="+q+";"+(confirm?"document.querySelector('#ag-confirm').value="+q+";":"")+"return true})()"));}
 static void picker(UiDevice d){assertTrue("DocumentsUI local absent",d.wait(Until.hasObject(By.pkg(Pattern.compile("com\\.(google\\.android|android)\\.documentsui"))),15000));}
 static void save(UiDevice d){UiObject2 b=d.wait(Until.findObject(By.text(Pattern.compile("(?i)^save$|^enregistrer$"))),15000);if(b==null)b=d.findObject(By.res(Pattern.compile(".*:id/action_menu_save")));assertNotNull("Bouton Save absent",b);b.click();}
 static void choose(UiDevice d){UiObject2 item=d.wait(Until.findObject(By.text(Pattern.compile("DoulaAgro-Test-Offline-Backup-.*\\.encrypted\\.json"))),20000);assertNotNull("Archive locale sauvegardée introuvable",item);item.click();}
 static void ready(ActivityScenario<MainActivity> s)throws Exception{status(s,"document.querySelector('#ag-ready')?.textContent||''","Prêt");}
 @Test public void encryptedSafThroughWebViewRestoresIndependentAGStoresAndReopens()throws Exception{
  ctx();UiDevice d=UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
  try(ActivityScenario<MainActivity> s=ActivityScenario.launch(MainActivity.class)){
   ready(s);
   password(s,PW,true);click(s,"ag-export");picker(d);d.pressBack();status(s,STATUS,"Export annulé");
   password(s,PW,true);click(s,"ag-export");picker(d);save(d);status(s,STATUS,"enregistré et relu intégralement");
   password(s,PW,false);click(s,"ag-open");picker(d);d.pressBack();status(s,STATUS,"Sélection annulée");
   password(s,"FAUX-AG-fictif-123456",false);click(s,"ag-open");picker(d);choose(d);status(s,STATUS,"REFUS");
   assertEquals("true",eval(s,"document.querySelector('#ag-restore').disabled"));
   password(s,PW,false);click(s,"ag-open");picker(d);choose(d);status(s,STATUS,"authentifiée par mot de passe");
   waitTrue(s,"document.querySelector('#ag-counts').textContent.includes('photos_outbox: 1')&&document.querySelector('#ag-counts').textContent.includes('conflict_log: 1')","inventaire");
   password(s,PW,false);click(s,"ag-restore");status(s,STATUS,"Restauration indépendante validée");
   status(s,STATUS,"compteur 901");
   s.recreate();ready(s);
   password(s,PW,false);click(s,"ag-open");picker(d);choose(d);status(s,STATUS,"authentifiée par mot de passe");
   waitTrue(s,"document.querySelector('#ag-counts').textContent.includes('outbox: 1')","Archive après recréation");
   ctx();
  }
 }
 static boolean active(NotificationManager m,int id){for(StatusBarNotification n:m.getActiveNotifications())if(n.getId()==id&&"FM_NOTIFICATION".equals(n.getTag()))return true;return false;}
 @Test public void webViewAGNotificationPlanSurvivesRecreationAndCancelsAOnly()throws Exception{
  Context c=ctx();if(Build.VERSION.SDK_INT>=33)InstrumentationRegistry.getInstrumentation().getUiAutomation().grantRuntimePermission(c.getPackageName(),Manifest.permission.POST_NOTIFICATIONS);
  NotificationManager manager=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);assertNotNull(manager);assertTrue(manager.areNotificationsEnabled());
  int a,b;
  try(ActivityScenario<MainActivity> s=ActivityScenario.launch(MainActivity.class)){
   ready(s);click(s,"ag-notif-start");status(s,NSTATUS,"A et B planifiées");
   String prefix="JSON.parse(document.querySelector('#ag-notif-proof').textContent).actual.find(r=>JSON.parse(JSON.parse(r.key)[1])[3]===";
   a=Integer.parseInt(eval(s,prefix+"'A').id"));b=Integer.parseInt(eval(s,prefix+"'B').id"));assertNotEquals(a,b);
   s.recreate();ready(s);click(s,"ag-notif-state");status(s,NSTATUS,"Journal relu");
   waitTrue(s,"JSON.parse(document.querySelector('#ag-notif-proof').textContent).rows.length===2","journal A/B après activité recréée");
   click(s,"ag-notif-cancel-a");status(s,NSTATUS,"A annulée, B conservée");
   waitTrue(s,"JSON.parse(document.querySelector('#ag-notif-proof').textContent).actual.length===1","Une seule alarme");
  }
  try{
   long until=SystemClock.elapsedRealtime()+195000;boolean received=false;
   while(SystemClock.elapsedRealtime()<until){assertFalse("A annulée livrée",active(manager,a));if(active(manager,b)){received=true;break;}SystemClock.sleep(500);}
   assertTrue("B non reçue par NotificationManager",received);
   long grace=SystemClock.elapsedRealtime()+5000;while(SystemClock.elapsedRealtime()<grace){assertFalse("A annulée livrée tardivement",active(manager,a));SystemClock.sleep(500);}
  }finally{manager.cancel("FM_NOTIFICATION",a);manager.cancel("FM_NOTIFICATION",b);}
 }
}
