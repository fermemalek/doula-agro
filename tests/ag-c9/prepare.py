#!/usr/bin/env python3
"""Prepare only a disposable checkout of the public AG test branch; never the normal working tree."""
import hashlib, json, pathlib, re, shutil, sys
p=pathlib.Path.cwd().resolve()
here=pathlib.Path(__file__).resolve().parent
if len(sys.argv)!=2 or sys.argv[1]!='--disposable-ag-c9' or here != p/'tests/ag-c9' or not p.name.startswith('ag-c9-disposable-'):
    raise SystemExit('Refus: exiger copie ag-c9-disposable-* et jeton explicite')
a=p/'android'; app=a/'app'; main=app/'src/main'
actual=(p/'src/lib/offline/db.ts').read_text()
expected={'outbox':'client_id, status, next_retry_at, table, op, created_at','photos_outbox':'client_id, status, next_retry_at, linked_outbox_id, created_at','conflict_log':'++id, table, record_id, created_at, synced_to_server'}
for k,v in expected.items():
    if not re.search(r'\b'+k+r'\s*:\s*["\']'+re.escape(v)+r'["\']',actual): raise SystemExit('Schéma AG divergent: '+k)
# Preserve proof of exact original blob from the publicly fetched commit.
blob=hashlib.sha1(('blob '+str(len(actual.encode()))+'\0').encode()+actual.encode()).hexdigest()
if blob!='d7fc017cddbaf4da9a64b30262df252ab68b8f13':raise SystemExit('source offline DB différente du ref contrôlé')
def write(path,text): path.parent.mkdir(parents=True,exist_ok=True);path.write_text(text,encoding='utf-8')
# Remove app-specific Java/plugin assets in disposable copy only; no production bundle included.
for target in [main/'java', app/'src/androidTest/java',main/'assets']:
    if target.exists():shutil.rmtree(target)
shutil.copytree(here/'java',main/'java')
shutil.copytree(here/'androidTest',app/'src/androidTest/java')
shutil.copytree(here/'web',main/'assets/public')
# Strip browser-only mock injection in native package.
entry=main/'assets/public/main.mjs'
js=entry.read_text()
if js.count('const reg=globalThis.__agMockRegister??registerPlugin;')!=1:raise SystemExit('Mock injection anchor absent')
entry.write_text(js.replace('const reg=globalThis.__agMockRegister??registerPlugin;','const reg=registerPlugin;'))

shutil.copyfile(p/'node_modules/@capacitor/core/dist/index.js',main/'assets/public/capacitor-core.mjs')
write(main/'assets/capacitor.config.json',json.dumps({'appId':'com.doula.agro.testsim.c9','appName':'Doula Agro TEST C9','webDir':'public','server':{'hostname':'localhost','androidScheme':'https','cleartext':False}}))
write(main/'assets/capacitor.plugins.json','[]')
for name in ['AndroidManifest.xml','backup_exclusion_pre31.xml','backup_exclusion_api31.xml']:
    target=main/name if name.endswith('Manifest.xml') else main/'res/xml'/name
    target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(here/name,target)
write(main/'res/values/strings.xml','''<?xml version="1.0" encoding="utf-8"?>
<resources><string name="app_name">Doula Agro TEST C9</string><string name="title_activity_main">Doula Agro TEST C9</string><string name="package_name">com.doula.agro.testsim.c9</string><string name="custom_url_scheme">com.doula.agro.testsim.c9</string></resources>''')
write(a/'settings.gradle',"""include ':app'
include ':capacitor-android'
project(':capacitor-android').projectDir = new File('../node_modules/@capacitor/android/capacitor')
""")
top=(a/'build.gradle').read_text()
if "classpath 'com.google.gms:google-services:4.4.4'" not in top:raise SystemExit('base gradle différente')
write(a/'build.gradle',top.replace("        classpath 'com.google.gms:google-services:4.4.4'\n",''))
write(app/'build.gradle',"""apply plugin: 'com.android.application'
android {
 namespace = "com.fermemalek.doulaagro"
 compileSdk = rootProject.ext.compileSdkVersion
 buildToolsVersion = "35.0.0"
 defaultConfig {
   applicationId "com.doula.agro.testsim.c9"
   minSdkVersion rootProject.ext.minSdkVersion
   targetSdkVersion rootProject.ext.targetSdkVersion
   versionCode 9
   versionName "1.0-testsim-c9"
   manifestPlaceholders = [fmNotificationAppId: "AG"]
   testInstrumentationRunner "androidx.test.runner.AndroidJUnitRunner"
 }
 compileOptions { sourceCompatibility JavaVersion.VERSION_21; targetCompatibility JavaVersion.VERSION_21 }
}
dependencies {
 implementation "androidx.appcompat:appcompat:$androidxAppCompatVersion"
 implementation "androidx.coordinatorlayout:coordinatorlayout:$androidxCoordinatorLayoutVersion"
 implementation "androidx.core:core-splashscreen:$coreSplashScreenVersion"
 implementation project(':capacitor-android')
 testImplementation "junit:junit:$junitVersion"
 androidTestImplementation "androidx.test.ext:junit:$androidxJunitVersion"
 androidTestImplementation "androidx.test.espresso:espresso-core:$androidxEspressoCoreVersion"
 androidTestImplementation "androidx.test.uiautomator:uiautomator:2.3.0"
}
""")
# Never use cap sync/copy or npm build: no production JS, URLs or Firebase plugins enter the package.
print('AG fixture schema + static isolated assets prepared; no backend/client imported.')
