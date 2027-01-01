package com.fermemalek.doulaagro;

import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Rect;
import android.os.SystemClock;
import android.util.Log;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/** TEST-only investigation. Native coordinate tap on one exact accessibility node;
 * JS is used only to scroll, observe static predicates and classify click delivery. */
@RunWith(AndroidJUnit4.class)
public class IsolatedRoleWebViewDiagnosticTest {
    private static final String PKG="com.fermemalek.doulaagro.test";
    private static final String LABEL="Ingénieur Test (Zeinab fictive — AR)";
    private static final String TAG="AGRoleDiagnostic";
    private static final String PROBE="(()=>{const t=(s)=>Array.from(document.querySelectorAll(s));const one=(sel,label)=>t(sel).some(e=>e.textContent.trim()===label);const b=document.getElementById('isolated-test-account-ingenieur_test');let session=false,sessionReadable=true;try{session=sessionStorage.getItem('doula_isolated_test_session_v1')==='ingenieur_test'}catch(e){sessionReadable=false};const w=window.__agRoleDiagnostic;return JSON.stringify({login:location.hash==='#/login',home:location.hash==='#/',reco:location.hash==='#/recommandations',loaded:document.readyState==='complete',loginHeading:one('h1','Doula Agro'),sandbox:one('span','SANDBOX'),mode:t('span').some(e=>e.textContent.includes('MODE RECETTE ISOLÉE')),notice:t('p').some(e=>e.textContent.includes('Connexion fictive locale uniquement')&&e.textContent.includes('Aucun appel ni écriture vers la base de production Supabase')),realForm:t('input').some(e=>e.getAttribute('placeholder')==='Ex: jean ou jean@example.com')||one('button','Se connecter'),button:!!b&&b.getAttribute('aria-label')==='Ingénieur Test (Zeinab fictive — AR)',ar:document.documentElement.lang==='ar',engineerAr:one('h1','فضاء المهندس'),engineerFr:one('h1','Espace ingénieur'),recoAr:one('h1','توصيات المهندس'),genericError:one('h2',\"Une erreur est survenue lors de l'affichage\"),sessionReadable,session,observer:!!w,clicked:!!w&&w.clicked===true,trusted:!!w&&w.trusted===true})})()";
    private static JSONObject eval(ActivityScenario<MainActivity> scenario,String js) throws Exception {
        CountDownLatch done=new CountDownLatch(1); AtomicReference<String> value=new AtomicReference<>();
        scenario.onActivity(a->a.getBridge().getWebView().evaluateJavascript(js,v->{value.set(v);done.countDown();}));
        assertTrue("WebView callback timeout",done.await(8,TimeUnit.SECONDS));
        try { Object decoded=new JSONTokener(value.get()).nextValue(); return new JSONObject((String)decoded); }
        catch(Exception e){ throw new AssertionError("WebView probe unavailable or malformed (raw not logged)"); }
    }
    private static JSONObject probe(ActivityScenario<MainActivity> s)throws Exception{return eval(s,PROBE);}
    private static void report(String phase,JSONObject p){
        // Output only ordered boolean predicates. No raw location, DOM, session data, ids, tokens or coordinates.
        String[] names={"login","home","reco","loaded","loginHeading","sandbox","mode","notice","realForm","button","ar","engineerAr","engineerFr","recoAr","genericError","sessionReadable","session","observer","clicked","trusted"};
        StringBuilder out=new StringBuilder(phase); for(String key:names)out.append(' ').append(key).append('=').append(p.optBoolean(key,false));Log.i(TAG,out.toString());
    }
    private static boolean exact(CharSequence value,String label){return value!=null&&label.contentEquals(value);}
    private static void collect(AccessibilityNodeInfo n,String label,Set<Rect> result){ if(n==null)return;
        if(PKG.contentEquals(n.getPackageName()==null?"":n.getPackageName()) && n.isVisibleToUser() && n.isEnabled() && (exact(n.getText(),label)||exact(n.getContentDescription(),label))){Rect r=new Rect();n.getBoundsInScreen(r);if(!r.isEmpty())result.add(r);}
        for(int i=0;i<n.getChildCount();i++){AccessibilityNodeInfo child=n.getChild(i);if(child!=null){try{collect(child,label,result);}finally{child.recycle();}}}
    }
    private static void nativeTap(Instrumentation ins,String label)throws Exception{
        UiAutomation ui=ins.getUiAutomation();Set<Rect> matches=new HashSet<>();long limit=SystemClock.elapsedRealtime()+10_000;
        do{matches.clear();AccessibilityNodeInfo root=ui.getRootInActiveWindow();if(root!=null){try{collect(root,label,matches);}finally{root.recycle();}}if(matches.size()==1)break;SystemClock.sleep(250);}while(SystemClock.elapsedRealtime()<limit);
        assertEquals("Native exact target not unique/visible; no tap",1,matches.size());Rect r=matches.iterator().next();long time=SystemClock.uptimeMillis();
        MotionEvent down=MotionEvent.obtain(time,time,MotionEvent.ACTION_DOWN,r.centerX(),r.centerY(),0), up=MotionEvent.obtain(time,time+50,MotionEvent.ACTION_UP,r.centerX(),r.centerY(),0);down.setSource(InputDevice.SOURCE_TOUCHSCREEN);up.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        boolean a,b;try{a=ui.injectInputEvent(down,true);b=ui.injectInputEvent(up,true);}finally{down.recycle();up.recycle();}
        assertTrue("Native event injection unavailable",a&&b);Log.i(TAG,"native_tap_dispatched=true");
    }
    @Test public void engineerNativeTapThenReadOnlyRoute()throws Exception{
        Instrumentation ins=InstrumentationRegistry.getInstrumentation();Context c=ins.getTargetContext();assertEquals("TEST package required",PKG,c.getPackageName());
        PackageInfo pi=c.getPackageManager().getPackageInfo(PKG,PackageManager.GET_PERMISSIONS);if(pi.requestedPermissions!=null)for(String perm:pi.requestedPermissions)assertFalse("INTERNET not permitted in diagnostic target","android.permission.INTERNET".equals(perm));
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            JSONObject p=probe(scenario);long limit=SystemClock.elapsedRealtime()+20_000;while(!(p.optBoolean("login")&&p.optBoolean("sandbox")&&p.optBoolean("button"))&&SystemClock.elapsedRealtime()<limit){SystemClock.sleep(250);p=probe(scenario);}report("before",p);
            assertTrue("Fresh isolated login guards failed; no tap",p.optBoolean("login")&&p.optBoolean("loginHeading")&&p.optBoolean("sandbox")&&p.optBoolean("mode")&&p.optBoolean("notice")&&!p.optBoolean("realForm")&&p.optBoolean("button")&&p.optBoolean("sessionReadable")&&!p.optBoolean("session"));
            JSONObject scroll=eval(scenario,"(()=>{const b=document.getElementById('isolated-test-account-ingenieur_test');if(!b)return JSON.stringify({ready:false});window.__agRoleDiagnostic={clicked:false,trusted:false};document.addEventListener('click',e=>{const el=e.target instanceof Element?e.target.closest('button'):null;if(el===b){window.__agRoleDiagnostic.clicked=true;window.__agRoleDiagnostic.trusted=e.isTrusted}},true);b.scrollIntoView({block:'center',behavior:'instant'});return JSON.stringify({ready:true})})()");assertTrue("Static observe/scroll setup failed",scroll.optBoolean("ready"));
            // JS scroll only; actual native event delivered via exact accessibility node bounds.
            nativeTap(ins,LABEL);limit=SystemClock.elapsedRealtime()+25_000;do{p=probe(scenario);if(p.optBoolean("home")&&p.optBoolean("engineerAr"))break;SystemClock.sleep(250);}while(SystemClock.elapsedRealtime()<limit);report("after_native_tap",p);
            assertTrue("Trusted exact click not observed in WebView",p.optBoolean("observer")&&p.optBoolean("clicked")&&p.optBoolean("trusted"));
            assertTrue("Fictive engineer role/home/Arabic heading not reached",p.optBoolean("session")&&p.optBoolean("home")&&p.optBoolean("ar")&&p.optBoolean("engineerAr")&&!p.optBoolean("genericError"));
            nativeTap(ins,"التوصيات");limit=SystemClock.elapsedRealtime()+20_000;do{p=probe(scenario);if(p.optBoolean("reco")&&p.optBoolean("recoAr"))break;SystemClock.sleep(250);}while(SystemClock.elapsedRealtime()<limit);report("after_native_reco",p);
            assertTrue("Arabic recommendations route/heading not reached",p.optBoolean("reco")&&p.optBoolean("recoAr")&&p.optBoolean("session")&&p.optBoolean("ar"));
        }
    }
}
