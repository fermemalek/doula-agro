#!/usr/bin/env python3
"""Verify a compiled isolated pair; never execute/install or print raw command output."""
import hashlib, os, pathlib, re, subprocess, sys, xml.etree.ElementTree as ET, zipfile

APP='com.fermemalek.doulaagro.test'
TEST=APP+'.test'  # AGP default testApplicationId for the isolated variant; mismatch fails closed.
RUNNER='androidx.test.runner.AndroidJUnitRunner'
CLASS='com.fermemalek.doulaagro.IsolatedRoleWebViewDiagnosticTest'
METHOD='engineerNativeTapThenReadOnlyRoute()V'
ANDROID='{http://schemas.android.com/apk/res/android}'
API=34
FAKE=b'https://isolated-test.doula-agro.invalid'
OFFICIAL=b'https://krmvdahejfczrziobesi.supabase.co'

class Refusal(Exception): pass

def require(condition, reason):
    if not condition: raise Refusal(reason)

def run(*args, stdin=None):
    try:
        return subprocess.run([str(x) for x in args], input=stdin, capture_output=True, check=True, timeout=90).stdout
    except (subprocess.SubprocessError,OSError): raise Refusal('SDK verification command failed (no raw output)') from None

def manifests(app_xml,test_xml):
    def decode(raw):
        require(len(raw)<=2*1024*1024 and b'<!DOCTYPE' not in raw.upper() and b'<!ENTITY' not in raw.upper(),'decoded manifest unsafe/too large')
        try: root=ET.fromstring(raw)
        except ET.ParseError: raise Refusal('decoded manifest invalid') from None
        require(root.tag=='manifest','manifest root absent')
        require(all(e.get(ANDROID+'name')!='android.permission.INTERNET' for e in root.iter()),'INTERNET declared in decoded manifest')
        sdk=root.findall('uses-sdk'); require(len(sdk)==1,'uses-sdk missing/ambiguous')
        minimum=sdk[0].get(ANDROID+'minSdkVersion',''); require(minimum.isdecimal() and int(minimum)<=API,'minimum SDK incompatible with API34')
        return root
    a,t=decode(app_xml),decode(test_xml)
    require(a.get('package')==APP and t.get('package')==TEST and APP!=TEST,'app/test package mismatch')
    require(len(a.findall('instrumentation'))==0,'app must not contain instrumentation runner')
    i=t.findall('instrumentation');require(len(i)==1,'instrumentation target ambiguous/missing')
    require(i[0].get(ANDROID+'targetPackage')==APP and i[0].get(ANDROID+'name')==RUNNER,'instrumentation target or runner mismatch')
    apps=a.findall('application');require(len(apps)==1,'app manifest application missing or ambiguous')
    require(apps[0].get(ANDROID+'allowBackup')=='false' and apps[0].get(ANDROID+'usesCleartextTraffic')=='false','app backup/cleartext hardening not confirmed')

def signer(raw):
    lines=re.findall(rb'^Signer #(\d+) certificate SHA-256 digest: ([a-fA-F0-9]{64})\s*$',raw,re.M)
    require(len(lines)==1 and lines[0][0]==b'1','single APK signer not confirmed')
    return lines[0][1].lower()

def packaged_assets(apk):
    with zipfile.ZipFile(apk) as z:
        files=[n for n in z.namelist() if n.startswith('assets/public/') and n.endswith('.js')]
        require('assets/public/index.html' in z.namelist() and bool(files),'Capacitor web assets missing')
        found=False
        for name in files:
            payload=z.read(name)
            require(OFFICIAL not in payload,'official endpoint found in TEST app assets')
            found|=FAKE in payload
        require(found,'fake endpoint missing in packaged TEST app')

def one_path(paths,what):
    paths=list(paths);require(len(paths)==1 and paths[0].is_file() and not paths[0].is_symlink(),what+' missing/ambiguous')
    return paths[0]

def main():
    root=pathlib.Path('android/app/build/outputs/apk')
    app=one_path((root/'debug').glob('doula-agro-debug.apk'),'application APK')
    test=one_path((root/'androidTest/debug').glob('*.apk'),'instrumentation APK')
    require(app.resolve()!=test.resolve(),'identical APK paths')
    sdk=pathlib.Path(os.environ['ANDROID_HOME']);bt=[p for p in (sdk/'build-tools').iterdir() if p.is_dir() and re.fullmatch(r'\d+\.\d+\.\d+',p.name)]
    require(bool(bt),'stable Android build-tools absent');tools=max(bt,key=lambda x:tuple(map(int,x.name.split('.'))));aapt=tools/'aapt2';sign=tools/'apksigner'
    analyzer=sdk/'cmdline-tools/latest/bin/apkanalyzer';require(analyzer.is_file(),'SDK apkanalyzer missing')
    for apk,package in ((app,APP),(test,TEST)):
        badging=run(aapt,'dump','badging',apk)
        actual=re.findall(rb"^package: name='([^']+)'",badging,re.M)
        require(actual==[package.encode()],'AAPT2 package id mismatch')
        permissions=run(aapt,'dump','permissions',apk)
        require(b'android.permission.INTERNET' not in permissions,'AAPT2 permission INTERNET present')
        if apk==app: require(b'android.permission.CAMERA' in permissions,'application CAMERA guard mismatch')
        tree=run(aapt,'dump','xmltree',apk,'--file','AndroidManifest.xml')
        require(bool(tree.strip()) and b'android.permission.INTERNET' not in tree,'manifest tree INTERNET or unreadable')
        if apk==app: run(sys.executable,'-I','.github/scripts/verify-isolated-apk-manifest.py',stdin=tree)
    manifests(run(analyzer,'manifest','print',app),run(analyzer,'manifest','print',test))
    sa=signer(run(sign,'verify','--min-sdk-version',API,'--max-sdk-version',API,'--print-certs',app))
    st=signer(run(sign,'verify','--min-sdk-version',API,'--max-sdk-version',API,'--print-certs',test))
    require(sa==st,'APK signer mismatch at API34')
    packaged_assets(app)
    code=run(analyzer,'dex','code','--class',CLASS,'--method',METHOD,test)
    require(re.search(rb'^\.method\b[^\r\n]*\bengineerNativeTapThenReadOnlyRoute\(\)V\s*$',code,re.M) is not None,'exact instrumentation class/method bytecode not confirmed')
    # State only the named static checks and two APK hashes. No raw cert, manifest or dex output.
    print('PASS: exact isolated app/test package ids and instrumentation target; runner confirmed.')
    print('PASS: both APK manifests and AAPT2 permissions free of INTERNET; app backup/cleartext disabled.')
    print('PASS: verified signatures at API34 and same single signer; min SDK compatible.')
    print('PASS: app packaged fake endpoint and no full official URL; instrumentation method present in DEX.')
    print('APP_SHA256='+hashlib.sha256(app.read_bytes()).hexdigest())
    print('TEST_SHA256='+hashlib.sha256(test.read_bytes()).hexdigest())
    print('BUILD ONLY — no install, no instrumentation executed; API34 runtime NOT QUALIFIED.')

if __name__=='__main__':
    try: main()
    except Refusal as e:
        print('HOLD: '+str(e));sys.exit(1)
    except Exception:
        print('HOLD: verification unavailable (no raw detail emitted).');sys.exit(1)
