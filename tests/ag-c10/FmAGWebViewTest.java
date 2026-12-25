package com.doula.agro.testsim.c10;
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
 static final String PW="FICTIF-AG-C10-12345";
 static final String STATUS="document.querySelector('#ag-status')?.textContent||''";
 static final String NSTATUS="document.querySelector('#ag-notif-status')?.textContent||''";
 static Context ctx(){Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();assertEquals("com.doula.agro.testsim.c10",c.getPackageName());assertEquals(PackageManager.PERMISSION_DENIED,c.checkSelfPermission(Manifest.permission.INTERNET));return c;}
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
 static boolean active(NotificationManager m,int id){for(StatusBarNotification n:m.getActiveNotifications())if(n.getId()==id&&"FM_NOTIFICATION".equals(n.getTag()))return true;return false;}
 static void selector(ActivityScenario<MainActivity>s,String css)throws Exception{String q=JSONObject.quote(css);waitTrue(s,"!!document.querySelector("+q+")","selector "+css);assertEquals("true",eval(s,"(()=>{document.querySelector("+q+").click();return true})()"));}
 static void btn(ActivityScenario<MainActivity>s,String label)throws Exception{String q=JSONObject.quote(label);String find="[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==="+q+")";waitTrue(s,"!!("+find+")","button "+label);assertEquals("true",eval(s,"(()=>{("+find+").click();return true})()"));}
 static void input(ActivityScenario<MainActivity>s,String css,String value)throws Exception{String q=JSONObject.quote(css),v=JSONObject.quote(value);waitTrue(s,"!!document.querySelector("+q+")","input "+css);assertEquals("true",eval(s,"(()=>{const e=document.querySelector("+q+");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,"+v+");e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()"));}
 static void addReminder(ActivityScenario<MainActivity>s,String title,String time)throws Exception{btn(s,"Nouveau rappel");input(s,"input[placeholder='Ex. Vérifier le filtre principal']",title);input(s,"input[type=time]",time);btn(s,"Créer le rappel");waitTrue(s,"document.body.innerText.includes("+JSONObject.quote(title)+")","Rappel métier enregistré");}
 static void navigate(ActivityScenario<MainActivity>s,String route)throws Exception{selector(s,"a[href='#/"+route+"']");}
 static void toggle(ActivityScenario<MainActivity>s,String title)throws Exception{String q=JSONObject.quote(title);assertEquals("true",eval(s,"(()=>{const li=[...document.querySelectorAll('li')].find(x=>x.textContent.includes("+q+"));li.querySelector('[role=switch]').click();return true})()"));}
 @Test public void actualAGBusinessScreenSafAndNotification()throws Exception{
 Context c=ctx();if(Build.VERSION.SDK_INT>=33)InstrumentationRegistry.getInstrumentation().getUiAutomation().grantRuntimePermission(c.getPackageName(),Manifest.permission.POST_NOTIFICATIONS);
 NotificationManager manager=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);assertNotNull(manager);assertTrue(manager.areNotificationsEnabled());UiDevice d=UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
 int notificationB; int[] alarmsA;
 try(ActivityScenario<MainActivity>s=ActivityScenario.launch(MainActivity.class)){
  ready(s);navigate(s,"rappels");addReminder(s,"C10-FICTIF-SAUVEGARDE","06:05");navigate(s,"configuration");
  password(s,PW,true);click(s,"ag-export");picker(d);d.pressBack();status(s,STATUS,"Export annulé");password(s,PW,true);click(s,"ag-export");picker(d);save(d);status(s,STATUS,"enregistré et relu intégralement");
  navigate(s,"rappels");addReminder(s,"C10-SOURCE-APRES-EXPORT","06:06");navigate(s,"configuration");
  password(s,"FAUX-AG-fictif-123456",false);click(s,"ag-open");picker(d);choose(d);status(s,STATUS,"REFUS");assertEquals("true",eval(s,"document.querySelector('#ag-restore').disabled"));
  password(s,PW,false);click(s,"ag-open");picker(d);choose(d);status(s,STATUS,"authentifiée par mot de passe");waitTrue(s,"document.querySelector('#ag-counts').textContent.includes('business_reminders: 1')&&document.querySelector('#ag-counts').textContent.includes('visual_config: 1')&&document.querySelector('#ag-counts').textContent.includes('photos_outbox: 1')","6 sections");
  password(s,PW,false);click(s,"ag-restore");status(s,STATUS,"Restauration indépendante validée");waitTrue(s,"(()=>{const p=JSON.parse(document.querySelector('#ag-restore-proof').textContent);return p.sourceIntact&&p.business.find(x=>x.section==='business_reminders').rows[0].title==='C10-FICTIF-SAUVEGARDE'&&p.business.find(x=>x.section==='business_reminders').rows.length===1})()","preuve ancien rappel restauré, source non remplacée");
  s.recreate();ready(s);navigate(s,"rappels");waitTrue(s,"document.body.innerText.includes('C10-SOURCE-APRES-EXPORT')&&document.body.innerText.includes('C10-FICTIF-SAUVEGARDE')","source après recréation intacte");
  for(String title:new String[]{"C10-FICTIF-SAUVEGARDE","C10-SOURCE-APRES-EXPORT"})toggle(s,title);
  String time=eval(s,"new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Algiers',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(Date.now()+180000))").replace("\"","");
  addReminder(s,"C10-ALARME-A",time);addReminder(s,"C10-ALARME-B",time);click(s,"ag-reconcile");waitTrue(s,"(()=>{try{return JSON.parse(document.querySelector('#ag-notif-proof').textContent).actual.some(x=>x.title.includes('C10-ALARME-B'))}catch{return false}})()","pont réel planifié");
  String idsA=eval(s,"JSON.stringify(JSON.parse(document.querySelector('#ag-notif-proof').textContent).actual.filter(x=>x.title.includes('C10-ALARME-A')).map(x=>x.id))");
  org.json.JSONArray ar=new org.json.JSONArray(new org.json.JSONTokener(idsA).nextValue().toString());assertTrue(ar.length()>0);alarmsA=new int[ar.length()];for(int j=0;j<ar.length();j++)alarmsA[j]=ar.getInt(j);
  String select="JSON.parse(document.querySelector('#ag-notif-proof').textContent).actual.filter(x=>x.title.includes('C10-ALARME-B')).sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt))[0].id";notificationB=Integer.parseInt(eval(s,select));
  toggle(s,"C10-ALARME-A");click(s,"ag-reconcile");waitTrue(s,"(()=>{try{const a=JSON.parse(document.querySelector('#ag-notif-proof').textContent).actual;return a.some(x=>x.title.includes('C10-ALARME-B'))&&!a.some(x=>x.title.includes('C10-ALARME-A'))}catch{return false}})()","A annulée, B conservée");
 }
 try{long deadline=SystemClock.elapsedRealtime()+240000;boolean got=false;while(SystemClock.elapsedRealtime()<deadline){for(int id:alarmsA)assertFalse("A annulée livrée",active(manager,id));if(active(manager,notificationB)){got=true;break;}SystemClock.sleep(500);}assertTrue("B jamais reçue par OS",got);long grace=SystemClock.elapsedRealtime()+5000;while(SystemClock.elapsedRealtime()<grace){for(int id:alarmsA)assertFalse("A annulée livrée tardivement",active(manager,id));SystemClock.sleep(500);}}finally{manager.cancel("FM_NOTIFICATION",notificationB);}
 }
}
