#!/usr/bin/env python3
"""Review-only native TEST harness; never exports raw adb/emulator/logcat data."""
import hashlib, json, os, pathlib, re, signal, subprocess, sys, time

APP = 'com.fermemalek.doulaagro.test'
TEST = APP + '.test'
OFFICIAL = 'com.fermemalek.doulaagro'
RUNNER = 'androidx.test.runner.AndroidJUnitRunner'
CLASS = 'com.fermemalek.doulaagro.IsolatedRoleWebViewDiagnosticTest'
METHOD = 'engineerNativeTapThenReadOnlyRoute'
AVD = 'doulaagro_v8_api34'
SERIAL = 'emulator-5554'
IMAGE = 'system-images;android-34;google_apis;x86_64'
KEYS = 'login home reco loaded loginHeading sandbox mode notice realForm button ar engineerAr engineerFr recoAr genericError sessionReadable session observer clicked trusted'.split()
PHASES = ('before','after_native_tap','after_native_reco')
STATIC = ('PASS: exact isolated app/test package ids and instrumentation target; runner confirmed.',
          'PASS: both APK manifests and AAPT2 permissions free of INTERNET; app backup/cleartext disabled.',
          'PASS: verified signatures at API34 and same single signer; min SDK compatible.',
          'PASS: app packaged fake endpoint and no full official URL; instrumentation method present in DEX.',
          'BUILD ONLY — no install, no instrumentation executed; API34 runtime NOT QUALIFIED.')
class Hold(Exception): pass
def require(ok):
    if not ok: raise Hold()
def status(key,ok): print(key+'='+('true' if ok else 'false'),flush=True)
def radio_check(key, action, report=True):
    """Record only a closed boolean; preserve the exact exception/short circuit."""
    try:
        action()
    except Exception:
        if report:status(key,False)
        raise
    if report:status(key,True)
def call(*args, timeout=45, check=True, stdin=None):
    # Raw output is captured only in process memory and never printed.
    p=subprocess.run([str(a) for a in args],input=stdin,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout)
    require(not check or p.returncode==0)
    return p
def out(*args, **kw):
    b=call(*args,**kw).stdout
    require(len(b)<=2*1024*1024)
    return b.decode('utf-8','strict').replace('\r\n','\n').strip()
def digest(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def expected_hashes(raw):
    lines=raw.splitlines()
    require(all(lines.count(s)==1 for s in STATIC) and not any(x.startswith('HOLD:') for x in lines))
    hs=[]
    for key in ('APP_SHA256','TEST_SHA256'):
        matches=[x for x in lines if x.startswith(key+'=')]
        require(len(matches)==1 and re.fullmatch(key+'=[a-f0-9]{64}',matches[0]) is not None)
        hs.append(matches[0].split('=',1)[1])
    return tuple(hs)
def exact_paths(root):
    apks=root/'android/app/build/outputs/apk'
    a=apks/'debug/doula-agro-debug.apk'; t=list((apks/'androidTest/debug').glob('*.apk'))
    require(len(t)==1)
    t=t[0]
    for p in (a,t):
        require(p.is_file() and not p.is_symlink() and p.resolve()==p)
    require(a!=t and a.stat().st_ino!=t.stat().st_ino)
    return a,t
def device_rows(raw):
    lines=raw.splitlines()
    require(bool(lines) and lines[0]=='List of devices attached')
    return [x.split() for x in lines[1:] if x.strip()]
def instrument_ok(raw):
    """Two ordered AOSP raw status bundles, then one documented final result."""
    if len(raw)>2*1024*1024: return False
    normalized=raw.replace('\r\n','\n')
    # Reject alternate line separators rather than splitlines() interpreting them.
    if '\r' in normalized or any(c in normalized for c in ('\x00','\x0b','\x0c','\x85','\u2028','\u2029')): return False
    lines=normalized.split('\n')
    i=0
    def packet(code):
        nonlocal i
        fields={}
        allowed={'class':CLASS,'test':METHOD,'numtests':'1','current':'1','id':'AndroidJUnitRunner'}
        while i<len(lines) and lines[i].startswith('INSTRUMENTATION_STATUS: '):
            m=re.fullmatch(r'INSTRUMENTATION_STATUS: ([a-z]+)=(.*)',lines[i])
            if m is None: raise Hold()
            key,value=m.groups();i+=1
            require(key not in fields)
            if key=='stream':
                # Single fresh test: multiline class heading in the start
                # packet; successful completion prints a dot.
                if code=='1':
                    require(value=='' and i<len(lines) and lines[i]==CLASS+':')
                    value='\n'+lines[i];i+=1
                else: require(value=='.')
            else: require(key in allowed and value==allowed[key])
            fields[key]=value
        require(set(fields)=={'class','test','numtests','current','id','stream'})
        require(i<len(lines) and lines[i]=='INSTRUMENTATION_STATUS_CODE: '+code);i+=1
        return fields
    try:
        start=packet('1');finish=packet('0')
        # AndroidJUnitRunner reuses the test result bundle for finish.
        require(start.keys()==finish.keys())
        require(all(start[k]==finish[k] for k in start if k!='stream'))
        # Final bundle may have documented identifier, then raw multiline JUnit stream.
        if i<len(lines) and lines[i]=='INSTRUMENTATION_RESULT: id=AndroidJUnitRunner': i+=1
        require(i<len(lines) and lines[i]=='INSTRUMENTATION_RESULT: stream=');i+=1
        # Accept only whitespace lines and the documented Time + one-test success
        # summary. No unknown result fields, stack traces, errors or hidden failure text.
        blanks=0
        while i<len(lines) and lines[i]=='' and blanks<4: i+=1;blanks+=1
        require(i<len(lines) and re.fullmatch(r'Time: [0-9]+(?:\.[0-9]+)?',lines[i]) is not None);i+=1
        require(i<len(lines) and lines[i]=='');i+=1
        require(i<len(lines) and lines[i]=='OK (1 test)');i+=1
        blanks=0
        while i<len(lines) and lines[i]=='' and blanks<4: i+=1;blanks+=1
        require(i<len(lines) and lines[i]=='INSTRUMENTATION_CODE: -1');i+=1
        require(all(line=='' for line in lines[i:]))
        return True
    except Hold: return False
def diagnostics(raw):
    """Allow only a prefix of the actual native event/phase sequence on failure."""
    rows={};events=[]
    order=('before','tap','after_native_tap','tap','after_native_reco')
    normalized=raw.replace('\r\n','\n')
    require('\r' not in normalized and not any(c in normalized for c in ('\x00','\x0b','\x0c','\x85','\u2028','\u2029')))
    for line in normalized.split('\n'):
        if not line or re.fullmatch(r'-+ beginning of (main|system|crash|events|radio|kernel)',line): continue
        require(len(events)<len(order))
        if line=='native_tap_dispatched=true':
            require(order[len(events)]=='tap');events.append('tap')
            rows['_taps']=rows.get('_taps',0)+1
            continue
        phase=line.split(' ',1)[0]
        require(phase==order[len(events)] and phase in PHASES and phase not in rows)
        pattern=phase+' '+' '.join(k+r'=(true|false)' for k in KEYS)
        m=re.fullmatch(pattern,line);require(m is not None)
        rows[phase]={k:v=='true' for k,v in zip(KEYS,m.groups())};events.append(phase)
    rows['_events']=tuple(events)
    return rows
def phase_ok(rows):
    if any(p not in rows for p in PHASES) or rows.get('_taps')!=2 or rows.get('_events')!=('before','tap','after_native_tap','tap','after_native_reco'): return False
    a,b,c=(rows[p] for p in PHASES)
    return (all(a[k] for k in ('login','loginHeading','sandbox','mode','notice','button','sessionReadable')) and
            not a['realForm'] and not a['session'] and
            all(b[k] for k in ('observer','clicked','trusted','session','home','ar','engineerAr')) and not b['genericError'] and
            all(c[k] for k in ('reco','recoAr','session','ar')))
def network_guard(host_net):
    require(os.getuid()!=0 and os.readlink('/proc/self/ns/net')!=host_net)
    proc=pathlib.Path('/proc/self/status').read_text()
    require(re.search(r'^NoNewPrivs:\s+1$',proc,re.M) is not None)
    for name in ('CapEff','CapPrm','CapAmb'):
        require(re.search(r'^'+name+r':\s+0+$',proc,re.M) is not None)
    links=json.loads(out('/usr/sbin/ip','-j','link','show'))
    require(len(links)==1 and links[0]['ifname']=='lo' and 'UP' in links[0]['flags'])
    for family in ('-4','-6'):
        require(json.loads(out('/usr/sbin/ip','-j',family,'route','show','table','main'))==[])
def sdk_path(home,rel):
    p=home/rel;require(p.is_file() and os.access(p,os.X_OK));return p
def main():
    stage='initial'; emu=None; adb=None; a=t=None; clean=False
    def cleanup():
        ok=True
        if emu is not None:
            try:
                if emu.poll() is None:os.killpg(emu.pid,signal.SIGTERM)
                emu.wait(timeout=8)
            except Exception:
                try:os.killpg(emu.pid,signal.SIGKILL);emu.wait(timeout=5)
                except Exception:ok=False
            ok=ok and emu.poll() is not None
        if adb is not None:
            try:ok=(call(adb,'kill-server',timeout=10,check=False).returncode==0) and ok
            except Exception:ok=False
        return ok
    try:
        root=pathlib.Path(sys.argv[1]);home=pathlib.Path(sys.argv[2]);host_net=sys.argv[3]
        require(root.is_absolute() and root.resolve()==root and home.is_absolute())
        require(pathlib.Path.cwd()==root)
        network_guard(host_net);status('HOST_NETWORK_LOOPBACK_ONLY',True)
        stage='hashes'
        a,t=exact_paths(root)
        saved=expected_hashes((root/'v8-isolated-build-status.txt').read_text())
        require((digest(a),digest(t))==saved)
        status('EXACT_BUILD_PAIR_HASHES',True)
        stage='emulator'
        emulator=sdk_path(home,'emulator/emulator')
        adb=sdk_path(home,'platform-tools/adb')
        avdmanager=sdk_path(home,'cmdline-tools/latest/bin/avdmanager')
        require(os.access('/dev/kvm',os.R_OK|os.W_OK))
        require((home/'system-images/android-34/google_apis/x86_64/system.img').is_file())
        # HOME, AVD home, Android user home are unique empty job-local paths.
        h=pathlib.Path(os.environ['HOME'])
        avd=pathlib.Path(os.environ['ANDROID_AVD_HOME'])
        uh=pathlib.Path(os.environ['ANDROID_USER_HOME'])
        require(h.is_dir() and avd.is_dir() and uh.is_dir() and not list(avd.iterdir()))
        call(avdmanager,'create','avd','-n',AVD,'-k',IMAGE,'-d','pixel_6',stdin=b'no\n',timeout=90)
        require((avd/(AVD+'.ini')).is_file())
        call(adb,'start-server')
        require(device_rows(out(adb,'devices'))==[])
        emu=subprocess.Popen([str(emulator),'-avd',AVD,'-port','5554','-wipe-data','-no-snapshot','-no-window','-gpu','swiftshader_indirect','-noaudio','-no-boot-anim','-accel','on'],
                stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,stdin=subprocess.DEVNULL,start_new_session=True)
        deadline=time.monotonic()+240
        def d(*args,**kw):return out(adb,'-s',SERIAL,*args,**kw)
        while time.monotonic()<deadline:
            require(emu.poll() is None)
            rows=device_rows(out(adb,'devices'))
            require(not rows or (len(rows)==1 and rows[0][0]==SERIAL and rows[0][1] in ('offline','device')))
            if rows==[[SERIAL,'device']] and d('shell','getprop','sys.boot_completed')=='1':break
            time.sleep(2)
        else:raise Hold()
        require(d('shell','getprop','ro.build.version.sdk')=='34' and d('shell','getprop','ro.product.cpu.abi')=='x86_64')
        require(d('emu','avd','name').splitlines()==[AVD,'OK'])
        network_guard(host_net)
        status('FRESH_API34_EMULATOR',True)
        stage='device_network'
        radio_check('DEVICE_CMD_AIRPLANE_ENABLE',lambda:call(adb,'-s',SERIAL,'shell','cmd','connectivity','airplane-mode','enable'))
        radio_check('DEVICE_CMD_WIFI_DISABLE',lambda:call(adb,'-s',SERIAL,'shell','svc','wifi','disable'))
        radio_check('DEVICE_CMD_DATA_DISABLE',lambda:call(adb,'-s',SERIAL,'shell','svc','data','disable'))
        def offline(report=False):
            network_guard(host_net)
            radio_check('DEVICE_SETTING_AIRPLANE_ON',lambda:require(d('shell','settings','get','global','airplane_mode_on')=='1'),report)
            radio_check('DEVICE_SETTING_WIFI_OFF',lambda:require(d('shell','settings','get','global','wifi_on')=='0'),report)
            radio_check('DEVICE_SETTING_MOBILE_DATA_OFF',lambda:require(d('shell','settings','get','global','mobile_data')=='0'),report)
        deadline=time.monotonic()+20
        while True:
            try:offline(report=True);break
            except Hold:
                if time.monotonic()>=deadline: raise
                time.sleep(1)
        status('DEVICE_OFFLINE',True)
        for k in ('window_animation_scale','transition_animation_scale','animator_duration_scale'):
            call(adb,'-s',SERIAL,'shell','settings','put','global',k,'0')
        call(adb,'-s',SERIAL,'shell','wm','dismiss-keyguard')
        stage='verify_install'
        def packages():
            return sorted(d('shell','pm','list','packages',OFFICIAL).splitlines())
        require(packages()==[])
        # Re-run exact verifier in the same network namespace, then match all APK bytes
        # to the successful proof from this very job (never use old artifact hashes).
        verify=out(sys.executable,'-I',root/'.github/scripts/verify-isolated-v8-pair.py',timeout=300)
        require(expected_hashes(verify)==saved and (digest(a),digest(t))==saved)
        for p,sha in ((a,saved[0]),(t,saved[1])):
            offline();require(device_rows(out(adb,'devices'))==[[SERIAL,'device']])
            require(digest(p)==sha)
            require(d('install','-t','--no-streaming',str(p),timeout=90).splitlines()[-1]=='Success')
        require(packages()==sorted(['package:'+APP,'package:'+TEST]))
        require(d('shell','pm','list','instrumentation',APP).splitlines()==[
            'instrumentation:'+TEST+'/'+RUNNER+' (target='+APP+')'])
        # Hash the installed APK bytes, not just the transport/install result.
        for ident,sha in ((APP,saved[0]),(TEST,saved[1])):
            line=d('shell','pm','path',ident)
            m=re.fullmatch(r'package:(/data/app/[A-Za-z0-9_./~=-]+/base\.apk)',line);require(m is not None)
            remote=d('shell','sha256sum',m.group(1))
            require(re.fullmatch(re.escape(sha)+r'[ \t]+'+re.escape(m.group(1)),remote) is not None)
        status('EXACT_INSTALLED_PAIR',True)
        stage='instrumentation'
        offline();require(device_rows(out(adb,'devices'))==[[SERIAL,'device']])
        call(adb,'-s',SERIAL,'logcat','-c')
        p=call(adb,'-s',SERIAL,'shell','am','instrument','-w','-r','-e','class',CLASS+'#'+METHOD,TEST+'/'+RUNNER,timeout=180,check=False)
        # Only fixed ordered booleans are printed from TAG-specific logcat, never raw text.
        rows=diagnostics(d('logcat','-d','-v','raw','-s','AGRoleDiagnostic:I','*:S'))
        for phase in PHASES:
            if phase in rows:
                print('DIAG_'+phase.upper()+': '+' '.join(k+'='+str(rows[phase][k]).lower() for k in KEYS),flush=True)
        status('EXACT_NATIVE_TAP_AND_RECO',phase_ok(rows))
        ok=(p.returncode==0 and instrument_ok(p.stdout.decode('utf-8','strict')) and phase_ok(rows))
        status('SINGLE_TARGET_METHOD_RESULT',ok)
        stage='final'
        offline();require(packages()==sorted(['package:'+APP,'package:'+TEST]))
        require((digest(a),digest(t))==saved);require(ok)
        stage='cleanup';clean=cleanup();require(clean)
        status('LOCAL_EMULATOR_CLEANED',True)
        status('NATIVE_TEST_PASS',True);return 0
    except Exception:
        # Never expose exception text or output from the device.
        print('NATIVE_HOLD_STAGE='+stage,flush=True);status('NATIVE_TEST_PASS',False);return 1
    finally:
        # On refusal the same namespace-local cleanup is best effort; job still fails.
        if not clean:cleanup()
if __name__=='__main__':sys.exit(main())
