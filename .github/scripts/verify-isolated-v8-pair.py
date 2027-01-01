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

NUMBERED_SIGNER=re.compile(rb'Signer #([1-9][0-9]*) certificate SHA-256 digest: ([a-fA-F0-9]{64})[ \t]*')
RANGE_SIGNER=re.compile(rb'Signer \(minSdkVersion=[0-9]+(?: \(dev release=true\))?, maxSdkVersion=[0-9]+\) certificate SHA-256 digest: [a-fA-F0-9]{64}[ \t]*')
SIGNER_COUNT=re.compile(rb'Number of signers: (0|[1-9][0-9]*)[ \t]*')
# SDK37 names the actual v3 scheme rather than the old numbered label.
# AOSP/R8 documents the plain prefix and apksig getV3SignerName documents
# the explicit min/max variant. A development-release range is not accepted.
V3_PLAIN=re.compile(rb'V3\.0 Signer: certificate SHA-256 digest: ([a-fA-F0-9]{64})[ \t]*')
V3_RANGE=re.compile(rb'V3\.0 Signer: \(minSdkVersion=([1-9][0-9]{0,9}), maxSdkVersion=([1-9][0-9]{0,9})\) certificate SHA-256 digest: ([a-fA-F0-9]{64})[ \t]*')
# AOSP ApkSignerTool single verified V2 signer uses exactly "V2 Signer:".
V2_PLAIN=re.compile(rb'V2 Signer: certificate SHA-256 digest: ([a-fA-F0-9]{64})[ \t]*')
SOURCE_STAMP=re.compile(rb'Source Stamp Signer:? certificate SHA-256 digest: [a-fA-F0-9]{64}[ \t]*')

def scheme_flag(lines,version):
    prefix=b'Verified using v1 scheme (JAR signing): ' if version=='1' else f'Verified using v{version} scheme (APK Signature Scheme v{version}): '.encode()
    rows=[line for line in lines if line.startswith(f'Verified using v{version} scheme'.encode())]
    if rows==[prefix+b'true']:return 'true'
    if rows==[prefix+b'false']:return 'false'
    if not rows:return 'absent'
    return 'ambiguous'


def count_bucket(n):
    return '0' if n==0 else '1' if n==1 else 'multiple'

def signer_observation(raw):
    # All certificate values remain in memory. Source Stamp certificates are not
    # APK signers; AOSP prints them separately. No raw output reaches logs.
    lines=raw.splitlines()
    count_lines=[line for line in lines if line.startswith(b'Number of signers')]
    count_matches=[SIGNER_COUNT.fullmatch(line) for line in count_lines]
    declared='unknown'
    if len(count_matches)==1 and count_matches[0]:
        n=count_matches[0].group(1)
        declared='0' if n==b'0' else '1' if n==b'1' else 'multiple'
    verified=lines.count(b'Verifies')==1
    # Inspect all certificate-digest labels, not just old 'Signer' prefixes.
    # Exclude only the documented Source Stamp certificate format, never
    # another signing scheme, public-key digest, or unknown certificate row.
    candidates=[line for line in lines if b'certificate SHA-256 digest:' in line and not SOURCE_STAMP.fullmatch(line)]
    numbered=[m for line in candidates if (m:=NUMBERED_SIGNER.fullmatch(line))]
    ranged=[m for line in candidates if (m:=RANGE_SIGNER.fullmatch(line))]
    v2_plain=[m for line in candidates if (m:=V2_PLAIN.fullmatch(line))]
    v3_plain=[m for line in candidates if (m:=V3_PLAIN.fullmatch(line))]
    v3_ranged=[m for line in candidates if (m:=V3_RANGE.fullmatch(line))]
    coverage=(len(v3_ranged)==1 and 1<=int(v3_ranged[0].group(1))<=API<=int(v3_ranged[0].group(2))<=2147483647)
    other=len(candidates)-len(numbered)-len(ranged)-len(v3_plain)-len(v3_ranged)-len(v2_plain)
    unique_numbered=(len(numbered)==1 and numbered[0].group(1)==b'1')
    v1,v2,v3,v31,v32=(scheme_flag(lines,v) for v in ('1','2','3','3.1','3.2'))
    return verified,count_bucket(len(count_lines)),declared,numbered,ranged,other,unique_numbered,v3_plain,v3_ranged,coverage,v3,v31,v32,v2_plain,v1,v2


def report_signer_observation(label,raw):
    require(label in ('APP','TEST'),'invalid signer diagnostic label')
    verified,count_rows,declared,numbered,ranged,other,unique_numbered,v3_plain,v3_ranged,coverage,v3,v31,v32,v2_plain,v1,v2=signer_observation(raw)
    # Closed alphabet only: booleans, 0/1/multiple/unknown, known branch labels.
    print(f'SIGNER_DIAG_{label}: verified_banner={str(verified).lower()} count_rows={count_rows} declared_signers={declared} numbered_digest_rows={count_bucket(len(numbered))} range_digest_rows={count_bucket(len(ranged))} other_digest_rows={count_bucket(other)} numbered_index_one={str(unique_numbered).lower()} v3_plain_rows={count_bucket(len(v3_plain))} v3_ranged_rows={count_bucket(len(v3_ranged))} v3_range_covers_api34={str(coverage).lower()} v3_verified={v3} v31_verified={v31} v32_verified={v32} v2_plain_rows={count_bucket(len(v2_plain))} v2_verified={v2} v1_verified={v1}')

def signer(raw,build_tools=None):
    verified,count_rows,declared,numbered,ranged,other,unique_numbered,v3_plain,v3_ranged,coverage,v3,v31,v32,v2_plain,v1,v2=signer_observation(raw)
    require(verified and count_rows=='1' and declared=='1' and not ranged and other==0,'single APK signer not confirmed')
    # Retain the old numbered proof. Do not mix old/new labels.
    if build_tools!='37.0.0' and unique_numbered and not v3_plain and not v3_ranged and not v2_plain:
        return numbered[0].group(2).lower()
    # AOSP verifies V2 on API34 when no V3 or newer signing block is found.
    # Accept only the exact SDK37 single V2 signer spelling when the actual
    # verifier explicitly confirms V2 and no other verified scheme. A failed
    # verify command cannot reach this parser; V1-only, rotation, ambiguity,
    # mixed labels, and unrecognized output remain refused.
    if v2_plain:
        require(build_tools=='37.0.0' and not numbered and not v3_plain and not v3_ranged
            and len(v2_plain)==1 and v2=='true' and v1=='false' and v3=='false' and v31=='false' and v32=='false',
            'single APK signer not confirmed')
        return v2_plain[0].group(1).lower()
    # Accept this new spelling only for the observed, documented SDK37.0.0.
    # The verified API=34 command, exact v3 scheme evidence and one signer
    # digest together identify a single certificate; no rotation/hybrid/scheme
    # ambiguity, duplicate rows or unsupported ranges are accepted.
    require(build_tools=='37.0.0' and not numbered and v3=='true' and v31=='false' and v32 in ('false','absent')
        and len(v3_plain)+len(v3_ranged)==1 and (not v3_ranged or coverage),'single APK signer not confirmed')
    return (v3_plain[0].group(1) if v3_plain else v3_ranged[0].group(3)).lower()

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
    print('SIGNER_DIAG_BUILD_TOOLS='+tools.name)
    app_signature=run(sign,'verify','--min-sdk-version',API,'--max-sdk-version',API,'--verbose','--print-certs',app)
    report_signer_observation('APP',app_signature)
    test_signature=run(sign,'verify','--min-sdk-version',API,'--max-sdk-version',API,'--verbose','--print-certs',test)
    report_signer_observation('TEST',test_signature)
    sa=signer(app_signature,tools.name)
    st=signer(test_signature,tools.name)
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
