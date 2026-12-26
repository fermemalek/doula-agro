package com.doula.agro.testsim.c10;
import android.Manifest;
import android.app.NotificationManager;
import android.app.AlarmManager;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.util.Log;
import org.junit.FixMethodOrder;
import org.junit.runners.MethodSorters;
import org.junit.Assume;
import java.util.List;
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
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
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
 @Test public void test01_backupIndependante()throws Exception{
 ctx();UiDevice d=UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
 try(ActivityScenario<MainActivity>s=ActivityScenario.launch(MainActivity.class)){
  ready(s);navigate(s,"rappels");addReminder(s,"C10-FICTIF-SAUVEGARDE","06:05");navigate(s,"configuration");
  password(s,PW,true);click(s,"ag-export");picker(d);d.pressBack();status(s,STATUS,"Export annulé");password(s,PW,true);click(s,"ag-export");picker(d);save(d);status(s,STATUS,"enregistré et relu intégralement");
  navigate(s,"rappels");addReminder(s,"C10-SOURCE-APRES-EXPORT","06:06");navigate(s,"configuration");
  password(s,"FAUX-AG-fictif-123456",false);click(s,"ag-open");picker(d);choose(d);status(s,STATUS,"REFUS");assertEquals("true",eval(s,"document.querySelector('#ag-restore').disabled"));
  password(s,PW,false);click(s,"ag-open");picker(d);choose(d);status(s,STATUS,"authentifiée par mot de passe");waitTrue(s,"document.querySelector('#ag-counts').textContent.includes('business_reminders: 1')&&document.querySelector('#ag-counts').textContent.includes('visual_config: 1')&&document.querySelector('#ag-counts').textContent.includes('photos_outbox: 1')","6 sections");
  password(s,PW,false);click(s,"ag-restore");status(s,STATUS,"Restauration indépendante validée");waitTrue(s,"(()=>{const p=JSON.parse(document.querySelector('#ag-restore-proof').textContent);return p.sourceIntact&&p.business.find(x=>x.section==='business_reminders').rows[0].title==='C10-FICTIF-SAUVEGARDE'&&p.business.find(x=>x.section==='business_reminders').rows.length===1})()","preuve ancien rappel restauré, source non remplacée");
  s.recreate();ready(s);navigate(s,"rappels");waitTrue(s,"document.body.innerText.includes('C10-SOURCE-APRES-EXPORT')&&document.body.innerText.includes('C10-FICTIF-SAUVEGARDE')","source après recréation intacte");
 }
 }

 static AlarmManager alarm(Context c){AlarmManager a=(AlarmManager)c.getSystemService(Context.ALARM_SERVICE);assertNotNull(a);return a;}
 static boolean exact(Context c){return Build.VERSION.SDK_INT<31||alarm(c).canScheduleExactAlarms();}
 static NotificationManager notifications(Context c){if(Build.VERSION.SDK_INT>=33)InstrumentationRegistry.getInstrumentation().getUiAutomation().grantRuntimePermission(c.getPackageName(),Manifest.permission.POST_NOTIFICATIONS);NotificationManager m=(NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);assertNotNull(m);assertTrue(m.areNotificationsEnabled());return m;}
 static void disableIfActive(ActivityScenario<MainActivity>s,String title)throws Exception{String q=JSONObject.quote(title);String js="(()=>{const li=[...document.querySelectorAll('li')].find(x=>x.textContent.includes("+q+"));const b=li?.querySelector('[role=switch]');if(b?.getAttribute('aria-checked')==='true')b.click();return true})()";assertEquals("true",eval(s,js));}
 static void disableBackupReminders(ActivityScenario<MainActivity>s)throws Exception{for(String title:new String[]{"C10-FICTIF-SAUVEGARDE","C10-SOURCE-APRES-EXPORT"})disableIfActive(s,title);}
 static String nearTime(ActivityScenario<MainActivity>s,long lead)throws Exception{return WebViewIntegerWire.time(eval(s,"new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Algiers',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(Date.now()+"+lead+"))"));}
 static String integerWireJs(String expression,long max){return "(()=>{const n=("+expression+");return Number.isSafeInteger(n)&&n>0&&n<="+max+"?String(n):null})()";}
 static int evalId(ActivityScenario<MainActivity>s,String expression)throws Exception{return WebViewIntegerWire.id(eval(s,integerWireJs(expression,WebViewIntegerWire.MAX_NATIVE_ID)));}
 static long evalDue(ActivityScenario<MainActivity>s,String first)throws Exception{
  String epoch=eval(s,integerWireJs("Date.parse("+first+".dueAt)",WebViewIntegerWire.MAX_EPOCH));
  String iso=eval(s,first+".dueAt");
  return WebViewIntegerWire.due(epoch,iso,System.currentTimeMillis(),30000,180000);
 }
 static java.util.List<UiObject2> exactLabels(UiDevice d,String text){
  java.util.List<UiObject2> out=new java.util.ArrayList<>();
  for(UiObject2 n:d.findObjects(By.pkg(ExactSettingsPolicy.SETTINGS).text(text)))if(!out.contains(n))out.add(n);
  for(UiObject2 n:d.findObjects(By.pkg(ExactSettingsPolicy.SETTINGS).desc(text)))if(!out.contains(n))out.add(n);
  return out;
 }
 static final ExactSettingsPolicy.Semantics<UiObject2> SETTINGS_SEMANTICS=new ExactSettingsPolicy.Semantics<UiObject2>(){
  public UiObject2 parent(UiObject2 n){return n.getParent();}
  public String pkg(UiObject2 n){return n.getApplicationPackage();}
  public boolean checkable(UiObject2 n){return n.isCheckable();}
  public boolean clickable(UiObject2 n){return n.isClickable();}
  public boolean enabled(UiObject2 n){return n.isEnabled();}
  public boolean checked(UiObject2 n){return n.isChecked();}
 };
 static UiObject2 chooseExactControl(Context c,UiDevice d,String label){
  return ExactSettingsPolicy.select(d.getCurrentPackageName(),exact(c),exactLabels(d,label),
    exactLabels(d,ExactSettingsPolicy.PAGE),exactLabels(d,ExactSettingsPolicy.ALLOW),
    d.findObjects(By.pkg(ExactSettingsPolicy.SETTINGS).checkable(true)),SETTINGS_SEMANTICS);
 }
 static String safeSettingsText(String v,String app){
  if(v==null||v.isEmpty())return "";
  if(v.equals(app))return "TEST_APP_LABEL";
  if(v.equals(ExactSettingsPolicy.PAGE))return "ALARMS_PAGE_TITLE";
  if(v.equals(ExactSettingsPolicy.ALLOW))return "PERMISSION_LABEL";
  return "REDACTED";
 }
 static void permissionDiagnostic(Context c,UiDevice d,String app){
  if(!ExactSettingsPolicy.SETTINGS.equals(d.getCurrentPackageName())){
   Log.w("FM_AG_TEST","C12 diagnostic skipped: Settings not foreground");return;
  }
  try{
   java.io.ByteArrayOutputStream xml=new java.io.ByteArrayOutputStream();d.dumpWindowHierarchy(xml);
   javax.xml.parsers.DocumentBuilderFactory f=javax.xml.parsers.DocumentBuilderFactory.newInstance();
   f.setFeature("http://apache.org/xml/features/disallow-doctype-decl",true);
   f.setExpandEntityReferences(false);
   org.w3c.dom.NodeList nodes=f.newDocumentBuilder().parse(new java.io.ByteArrayInputStream(xml.toByteArray())).getElementsByTagName("node");
   int count=0;
   for(int j=0;j<nodes.getLength()&&count<150;j++){
    org.w3c.dom.Element e=(org.w3c.dom.Element)nodes.item(j);
    if(!ExactSettingsPolicy.SETTINGS.equals(e.getAttribute("package")))continue;
    int depth=0;org.w3c.dom.Node a=e.getParentNode();while(a!=null){if("node".equals(a.getNodeName()))depth++;a=a.getParentNode();}
    // Do not log or save raw UI XML, private text, or unrelated windows.
    Log.i("FM_AG_TEST","C12 hierarchy depth="+depth+" index="+j+" class="+e.getAttribute("class")+" resource="+e.getAttribute("resource-id")
     +" label="+safeSettingsText(e.getAttribute("text"),app)+" desc="+safeSettingsText(e.getAttribute("content-desc"),app)
     +" checkable="+e.getAttribute("checkable")+" checked="+e.getAttribute("checked")+" clickable="+e.getAttribute("clickable")
     +" enabled="+e.getAttribute("enabled")+" bounds="+e.getAttribute("bounds"));count++;
   }
   Log.i("FM_AG_TEST","C12 hierarchy Settings-only nodes="+count+" cappedAt=150");
  }catch(Exception x){Log.w("FM_AG_TEST","C12 hierarchy unavailable: "+x.getClass().getSimpleName());}
  // Screenshot only when the foreground and unique test app identity are still verified.
  try{
   if(ExactSettingsPolicy.SETTINGS.equals(d.getCurrentPackageName())&&exactLabels(d,app).size()==1&&exactLabels(d,ExactSettingsPolicy.PAGE).size()==1){
    java.io.File base=c.getExternalFilesDir(null);if(base==null)throw new IllegalStateException("test artifact directory unavailable");
    java.io.File dir=new java.io.File(base,"fm-ag-c12-diagnostics");if(!dir.isDirectory()&&!dir.mkdirs())throw new IllegalStateException("diagnostics mkdir failed");
    java.io.File png=new java.io.File(dir,"exact-settings-"+System.currentTimeMillis()+"-"+java.util.UUID.randomUUID()+".png");
    Log.i("FM_AG_TEST","C12 screenshot saved="+d.takeScreenshot(png)+" path="+png.getAbsolutePath());
   }else Log.w("FM_AG_TEST","C12 screenshot skipped: target identity not verified");
  }catch(Exception x){Log.w("FM_AG_TEST","C12 screenshot unavailable: "+x.getClass().getSimpleName());}
 }
 static void openExactSettings(Context c,UiDevice d)throws Exception{
  if(exact(c))return;
  assertTrue(Build.VERSION.SDK_INT>=31);assertEquals("com.doula.agro.testsim.c10",c.getPackageName());
  String label=c.getApplicationInfo().loadLabel(c.getPackageManager()).toString();
  assertEquals("Doula Agro TEST C10",label);
  Intent i=new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,Uri.parse("package:"+c.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
  try{
   c.startActivity(i);UiObject2 grant=null;String last="Settings page not loaded";
   long limit=SystemClock.elapsedRealtime()+15000;
   while(SystemClock.elapsedRealtime()<limit){
    try{grant=chooseExactControl(c,d,label);break;}
    catch(IllegalStateException|androidx.test.uiautomator.StaleObjectException e){last=String.valueOf(e.getMessage());}
    SystemClock.sleep(250);
   }
   assertNotNull("Exact Settings selector refused; no change made: "+last,grant);
   // Revalidate entire page after animation/staleness and immediately before the only click.
   UiObject2 confirmed=chooseExactControl(c,d,label);
   assertTrue("Exact Settings target changed; no change made",grant.equals(confirmed));
   assertFalse("Exact permission changed unexpectedly",exact(c));
   Log.i("FM_AG_TEST","C12 Settings verified target="+label+" labelled checkable unique and unchecked class="+confirmed.getClassName());
   confirmed.click();
   long stop=SystemClock.elapsedRealtime()+15000;
   while(!exact(c)&&SystemClock.elapsedRealtime()<stop)SystemClock.sleep(250);
   assertTrue("Exact permission not granted via actual Android Settings UI",exact(c));
   Log.i("FM_AG_TEST","special access exact confirmed by AlarmManager, test package only");
   d.pressBack();
  }catch(AssertionError|RuntimeException e){permissionDiagnostic(c,d,label);throw e;}
 }
 static String proof="JSON.parse(document.querySelector('#ag-notif-proof').textContent)";
 static void reconcile(ActivityScenario<MainActivity>s)throws Exception{click(s,"ag-reconcile");waitTrue(s,"(()=>{try{return "+proof+".complete===true}catch{return false}})()","Journal planifié");}
 static void waitMode(ActivityScenario<MainActivity>s,String name,String mode,boolean exact)throws Exception{String q=JSONObject.quote(name),m=JSONObject.quote(mode);waitTrue(s,"(()=>{try{const p="+proof+";const a=p.actual.filter(x=>x.title.includes("+q+"));return p.capabilities.notifications===true&&p.capabilities.exact==="+exact+"&&a.length>0&&a.every(x=>x.actualMode==="+m+")}catch{return false}})()","Mode réel "+mode);}
 static int[] ids(ActivityScenario<MainActivity>s,String name)throws Exception{
  String x=eval(s,"(()=>{const a="+proof+".actual.filter(x=>x.title.includes("+JSONObject.quote(name)+")).map(x=>x.id);return a.every(n=>Number.isSafeInteger(n)&&n>0&&n<="+WebViewIntegerWire.MAX_NATIVE_ID+")?JSON.stringify(a.map(String)):null})()");
  Object encoded=new org.json.JSONTokener(x).nextValue();assertTrue("Array wire must be quoted JSON",encoded instanceof String);
  org.json.JSONArray ar=new org.json.JSONArray((String)encoded);assertTrue(ar.length()>0);
  int[] a=new int[ar.length()];java.util.Set<Integer> seen=new java.util.HashSet<>();
  for(int j=0;j<a.length;j++){Object r=ar.get(j);assertTrue("Array ID must be string",r instanceof String);a[j]=WebViewIntegerWire.idText((String)r);assertTrue("Duplicate native ID",seen.add(a[j]));}
  return a;
 }
 static void absent(ActivityScenario<MainActivity>s,String name)throws Exception{String q=JSONObject.quote(name);waitTrue(s,"(()=>{try{return !"+proof+".actual.some(x=>x.title.includes("+q+"))}catch{return false}})()","Annulation ciblée "+name);}
 @Test public void test02_approximationHonneteSansExact()throws Exception{
  Context c=ctx();NotificationManager m=notifications(c);Assume.assumeFalse("Exact déjà accordé: branche absence non applicable sur ce device (test pur 6/6 distinct)",exact(c));
  try(ActivityScenario<MainActivity>s=ActivityScenario.launch(MainActivity.class)){
   navigate(s,"configuration");ready(s);navigate(s,"rappels");disableBackupReminders(s);addReminder(s,"C10-APPROX-PROBE",nearTime(s,300000));reconcile(s);waitMode(s,"C10-APPROX-PROBE","approximate",false);int[] ids=ids(s,"C10-APPROX-PROBE");
   status(s,"document.querySelector('#ag-notif-status').textContent","horaire non garanti");
   assertEquals("true",eval(s,proof+".degraded===true&&"+proof+".journalOnly===true"));
   disableIfActive(s,"C10-APPROX-PROBE");reconcile(s);absent(s,"C10-APPROX-PROBE");for(int id:ids)assertFalse("Notification approximate annulée avant échéance",active(m,id));
   Log.i("FM_AG_TEST","approximate acknowledged/cancelled; no OS-delivery claim");
  }
 }
 @Test public void test03_exactNotificationDeliveredByOS()throws Exception{
  Context c=ctx();NotificationManager m=notifications(c);UiDevice d=UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());openExactSettings(c,d);assertTrue("Exact permission required for minute-bound test",exact(c));
  int idB;int[] allA,allB;long due;
  try(ActivityScenario<MainActivity>s=ActivityScenario.launch(MainActivity.class)){
   navigate(s,"configuration");ready(s);navigate(s,"rappels");disableBackupReminders(s);disableIfActive(s,"C10-APPROX-PROBE");String time=nearTime(s,180000);
   addReminder(s,"C10-ALARME-A",time);addReminder(s,"C10-ALARME-B",time);reconcile(s);waitMode(s,"C10-ALARME-A","exact",true);waitMode(s,"C10-ALARME-B","exact",true);
   allA=ids(s,"C10-ALARME-A");allB=ids(s,"C10-ALARME-B");String first=proof+".actual.filter(x=>x.title.includes('C10-ALARME-B')).sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt))[0]";
   idB=evalId(s,first+".id");due=evalDue(s,first);long remaining=due-System.currentTimeMillis();assertTrue("Due incohérent: "+remaining,remaining>30000&&remaining<=180000);
   Log.i("FM_AG_TEST","exact B id="+idB+" now="+System.currentTimeMillis()+" due="+due+" delta="+remaining);
   disableIfActive(s,"C10-ALARME-A");reconcile(s);absent(s,"C10-ALARME-A");waitMode(s,"C10-ALARME-B","exact",true);
   assertEquals(idB,evalId(s,first+".id"));assertTrue(exact(c));
  }
  try{long stop=SystemClock.elapsedRealtime()+Math.max(0,due-System.currentTimeMillis())+90000;boolean received=false;while(SystemClock.elapsedRealtime()<stop){for(int id:allA)assertFalse("A annulée livrée",active(m,id));if(active(m,idB)){received=true;break;}SystemClock.sleep(500);}assertTrue("B exacte jamais reçue par OS",received);Log.i("FM_AG_TEST","B OS reçu id="+idB+" latency="+(System.currentTimeMillis()-due));assertTrue("B livrée avant échéance",System.currentTimeMillis()>=due);long grace=SystemClock.elapsedRealtime()+5000;while(SystemClock.elapsedRealtime()<grace){for(int id:allA)assertFalse("A annulée tardive",active(m,id));SystemClock.sleep(500);}}
  finally{for(int id:allB)m.cancel("FM_NOTIFICATION",id);try(ActivityScenario<MainActivity>s=ActivityScenario.launch(MainActivity.class)){navigate(s,"configuration");ready(s);navigate(s,"rappels");disableIfActive(s,"C10-ALARME-A");disableIfActive(s,"C10-ALARME-B");reconcile(s);absent(s,"C10-ALARME-B");}}
 }
}
