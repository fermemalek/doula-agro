import importlib.util, pathlib, unittest, tempfile, zipfile, os, io, contextlib
from unittest.mock import patch
path=pathlib.Path('.github/scripts/verify-isolated-v8-pair.py')
spec=importlib.util.spec_from_file_location('v8',path);v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)
A=f'''<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="{v.APP}"><uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36"/><uses-permission android:name="android.permission.CAMERA"/><application android:allowBackup="false" android:usesCleartextTraffic="false"/></manifest>'''.encode()
T=f'''<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="{v.TEST}"><uses-sdk android:minSdkVersion="24"/><instrumentation android:name="{v.RUNNER}" android:targetPackage="{v.APP}"/><application/></manifest>'''.encode()
S=b'Verifies\nNumber of signers: 1\nSigner #1 certificate SHA-256 digest: '+b'a'*64+b'\n'
S37_FLAGS=b'Verifies\nVerified using v3 scheme (APK Signature Scheme v3): true\nVerified using v3.1 scheme (APK Signature Scheme v3.1): false\nVerified using v3.2 scheme (APK Signature Scheme v3.2): false\nNumber of signers: 1\n'
S37=S37_FLAGS+b'V3.0 Signer: certificate SHA-256 digest: '+b'a'*64+b'\n'
S37_RANGE=S37_FLAGS+b'V3.0 Signer: (minSdkVersion=28, maxSdkVersion=2147483647) certificate SHA-256 digest: '+b'a'*64+b'\n'
S37_V2_FLAGS=b'Verifies\nVerified using v1 scheme (JAR signing): false\nVerified using v2 scheme (APK Signature Scheme v2): true\nVerified using v3 scheme (APK Signature Scheme v3): false\nVerified using v3.1 scheme (APK Signature Scheme v3.1): false\nVerified using v3.2 scheme (APK Signature Scheme v3.2): false\nNumber of signers: 1\n'
S37_V2=S37_V2_FLAGS+b'V2 Signer: certificate SHA-256 digest: '+b'a'*64+b'\n'
class PairTests(unittest.TestCase):
 def test_positive_manifest(self):v.manifests(A,T)
 def test_internet_both(self):
  for x,y in [(A.replace(b'<application',b'<uses-permission-sdk-23 android:name="android.permission.INTERNET"/><application'),T),(A,T.replace(b'<application',b'<uses-permission android:name="android.permission.INTERNET"/><application'))]:
   with self.assertRaises(v.Refusal):v.manifests(x,y)
 def test_wrong_target_and_runner(self):
  for t in [T.replace(f'targetPackage="{v.APP}"'.encode(),b'targetPackage="com.official"'),T.replace(v.RUNNER.encode(),b'wrong.runner'),T.replace(f'package="{v.TEST}"'.encode(),f'package="{v.APP}"'.encode())]:
   with self.assertRaises(v.Refusal):v.manifests(A,t)
 def test_backup_and_cleartext(self):
  for tag in [b'allowBackup',b'usesCleartextTraffic']:
   with self.assertRaises(v.Refusal):v.manifests(A.replace(tag+b'="false"',tag+b'="true"'),T)
 def test_sdk_and_manifest(self):
  for a in [A.replace(b'24',b'35'),A.replace(b'<uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36"/>',b''),b'<!DOCTYPE manifest>'+A,b'<bad>']:
   with self.assertRaises(v.Refusal):v.manifests(a,T)
 def test_signer(self):
  self.assertEqual(v.signer(S),b'a'*64)
  for s in [b'',S+S,S.replace(b'#1',b'#2'),S.replace(b'a'*64,b'a'*63),S.replace(b'Number of signers: 1',b'Number of signers: 2'),S.replace(b'Number of signers: 1\n',b''),S.replace(b'Verifies\n',b''),S.replace(b'#1',b'(minSdkVersion=33, maxSdkVersion=2147483647)'),S+b'Signer other certificate SHA-256 digest: '+b'b'*64+b'\n',S+b'Signer #2 certificate SHA-256 digest: '+b'b'*64+b'\n']:
   with self.assertRaises(v.Refusal):v.signer(s)
 def test_sanitized_signer_diagnostics(self):
  alt=S.replace(b'#1',b'(minSdkVersion=33, maxSdkVersion=2147483647)')+b'Signer (minSdkVersion=24, maxSdkVersion=32) certificate SHA-256 digest: '+b'b'*64+b'\n'
  unknown=S.replace(b'#1',b'FICTIVE_FORMAT')
  for raw,expected in [(S,'declared_signers=1 numbered_digest_rows=1 range_digest_rows=0 other_digest_rows=0 numbered_index_one=true'),
     (alt,'declared_signers=1 numbered_digest_rows=0 range_digest_rows=multiple other_digest_rows=0 numbered_index_one=false'),
     (unknown,'declared_signers=1 numbered_digest_rows=0 range_digest_rows=0 other_digest_rows=1 numbered_index_one=false')]:
   out=io.StringIO()
   with contextlib.redirect_stdout(out):v.report_signer_observation('APP',raw)
   self.assertIn(expected,out.getvalue());self.assertNotIn('a'*64,out.getvalue());self.assertNotIn('b'*64,out.getvalue());self.assertNotIn('FICTIVE',out.getvalue());self.assertNotIn('2147483647',out.getvalue())
  with self.assertRaises(v.Refusal):v.signer(alt)
  with self.assertRaises(v.Refusal):v.signer(unknown)
 def test_source_stamp_not_apk_signer(self):
  self.assertEqual(v.signer(S+b'Source Stamp Signer certificate SHA-256 digest: '+b'f'*64+b'\n'),b'a'*64)
 def test_sdk37_strict_plain_and_range(self):
  for raw in (S37,S37_RANGE,S37.replace(b'Verified using v3.2 scheme (APK Signature Scheme v3.2): false\n',b'')):
   self.assertEqual(v.signer(raw,'37.0.0'),b'a'*64)
  for version in (None,'36.0.0','37.0.1','38.0.0'):
   with self.assertRaises(v.Refusal):v.signer(S37,version)
  with self.assertRaises(v.Refusal):v.signer(S,'37.0.0')
 def test_sdk37_rejects_ambiguity_or_inapplicable_scheme(self):
  cases=[S37+S37, S37.replace(b'Number of signers: 1',b'Number of signers: 2'),
   S37.replace(b'Verifies\n',b''), S37.replace(b'Verified using v3 scheme (APK Signature Scheme v3): true',b'Verified using v3 scheme (APK Signature Scheme v3): false'),
   S37.replace(b'v3.1): false',b'v3.1): true'),S37.replace(b'v3.2): false',b'v3.2): true'),
   S37+b'Verified using v3.1 scheme (malformed)\n',S37.replace(b'Verified using v3.1 scheme (APK Signature Scheme v3.1): false\n',b''),
   S37.replace(b'V3.0 Signer:',b'V3.1 Signer:'),S37.replace(b'V3.0 Signer:',b'V2 Signer:'),
   S37.replace(b'V3.0 Signer:',b'V3.2 Hybrid Classical Signer:'),
   S37+b'Unknown Signer: certificate SHA-256 digest: '+b'b'*64+b'\n',
   S37+b'V3.1 Signer: certificate SHA-256 digest: '+b'a'*64+b'\n',
   S37+b'Signer #1 certificate SHA-256 digest: '+b'a'*64+b'\n',
   S37+b'V3.0 Signer: (minSdkVersion=28, maxSdkVersion=34) certificate SHA-256 digest: '+b'a'*64+b'\n',
   S37_RANGE.replace(b'minSdkVersion=28',b'minSdkVersion=35'),S37_RANGE.replace(b'maxSdkVersion=2147483647',b'maxSdkVersion=33'),
   S37_RANGE.replace(b'maxSdkVersion=2147483647',b'maxSdkVersion=2147483648'),
   S37_RANGE.replace(b'minSdkVersion=28',b'minSdkVersion=28 (dev release=true)'),
   S37.replace(b'a'*64,b'a'*63),S37.replace(b'certificate SHA-256 digest',b'public key SHA-256 digest')]
  for raw in cases:
   with self.subTest(case=cases.index(raw)):
    with self.assertRaises(v.Refusal):v.signer(raw,'37.0.0')
 def test_sdk37_sanitized_labels_and_source_stamp(self):
  raw=S37_RANGE+b'Source Stamp Signer: certificate SHA-256 digest: '+b'f'*64+b'\n'
  self.assertEqual(v.signer(raw,'37.0.0'),b'a'*64)
  out=io.StringIO()
  with contextlib.redirect_stdout(out):v.report_signer_observation('APP',raw)
  self.assertIn('v3_ranged_rows=1 v3_range_covers_api34=true v3_verified=true v31_verified=false',out.getvalue())
  self.assertNotIn('a'*64,out.getvalue());self.assertNotIn('f'*64,out.getvalue());self.assertNotIn('2147483647',out.getvalue())
 def test_sdk37_v2_exact_single_active_signer(self):
  self.assertEqual(v.signer(S37_V2,'37.0.0'),b'a'*64)
  self.assertEqual(v.signer(S37_V2+b'Source Stamp Signer: certificate SHA-256 digest: '+b'f'*64+b'\n','37.0.0'),b'a'*64)
  for version in (None,'36.0.0','37.0.1','38.0.0'):
   with self.assertRaises(v.Refusal):v.signer(S37_V2,version)
 def test_sdk37_v2_refuses_all_ambiguity(self):
  cases=[S37_V2+S37_V2,S37_V2.replace(b'Verifies\n',b''),S37_V2.replace(b'Number of signers: 1',b'Number of signers: 2'),
   S37_V2.replace(b'v2): true',b'v2): false'),S37_V2.replace(b'Verified using v2 scheme (APK Signature Scheme v2): true\n',b''),
   S37_V2+b'Verified using v2 scheme (APK Signature Scheme v2): false\n',S37_V2+b'Verified using v2 scheme (malformed)\n',
   S37_V2.replace(b'v3): false',b'v3): true'),S37_V2.replace(b'v3.1): false',b'v3.1): true'),S37_V2.replace(b'v3.2): false',b'v3.2): true'),
   S37_V2.replace(b'JAR signing): false',b'JAR signing): true'),S37_V2.replace(b'Verified using v3.2 scheme (APK Signature Scheme v3.2): false\n',b''),
   S37_V2.replace(b'V2 Signer:',b'V1 Signer:'),S37_V2.replace(b'V2 Signer:',b'V2 Signer #1:'),S37_V2.replace(b'V2 Signer:',b'Fake V2 Signer:'),
   S37_V2+b'V2 Signer: certificate SHA-256 digest: '+b'a'*64+b'\n',
   S37_V2+b'Unknown Signer: certificate SHA-256 digest: '+b'b'*64+b'\n',
   S37_V2+b'V3.0 Signer: certificate SHA-256 digest: '+b'a'*64+b'\n',
   S37_V2+b'Signer #1 certificate SHA-256 digest: '+b'a'*64+b'\n',
   S37_V2.replace(b'a'*64,b'a'*63),S37_V2.replace(b'certificate SHA-256 digest',b'public key SHA-256 digest')]
  for index,raw in enumerate(cases):
   with self.subTest(case=index):
    with self.assertRaises(v.Refusal):v.signer(raw,'37.0.0')
 def test_sdk37_v2_diag_sanitized(self):
  out=io.StringIO()
  with contextlib.redirect_stdout(out):v.report_signer_observation('TEST',S37_V2+b'Source Stamp Signer: certificate SHA-256 digest: '+b'f'*64+b'\n')
  self.assertIn('v2_plain_rows=1 v2_verified=true v1_verified=false',out.getvalue())
  self.assertNotIn('a'*64,out.getvalue());self.assertNotIn('f'*64,out.getvalue())
 def test_packaged_asset_guard(self):
  with tempfile.TemporaryDirectory() as tmp:
   p=pathlib.Path(tmp)/'x.apk'
   for data,ok in [(v.FAKE,True),(v.FAKE+v.OFFICIAL,False),(b'other',False)]:
    with zipfile.ZipFile(p,'w') as z:z.writestr('assets/public/index.html','');z.writestr('assets/public/main.js',data)
    if ok:v.packaged_assets(p)
    else:
     with self.assertRaises(v.Refusal):v.packaged_assets(p)
 def test_full_mock_pair_and_fail_closed(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=pathlib.Path(tmp);prev=pathlib.Path.cwd();os.chdir(root)
   try:
    base=root/'android/app/build/outputs/apk';a=base/'debug/doula-agro-debug.apk';t=base/'androidTest/debug/test.apk';a.parent.mkdir(parents=True);t.parent.mkdir(parents=True)
    with zipfile.ZipFile(a,'w') as z:z.writestr('assets/public/index.html','');z.writestr('assets/public/main.js',v.FAKE)
    t.write_bytes(b'fictive test APK')
    sdk=root/'sdk';(sdk/'build-tools/36.0.0').mkdir(parents=True);analyzer=sdk/'cmdline-tools/latest/bin/apkanalyzer';analyzer.parent.mkdir(parents=True);analyzer.touch()
    mode={'bad':'','sdk37':False}
    def fake(*args,stdin=None):
     args=[str(x) for x in args];apk=args[-1];is_app=apk.endswith('doula-agro-debug.apk');pkg=v.APP if is_app else v.TEST
     if 'badging' in args:return f"package: name='{pkg}' versionCode='1'\n".encode()
     if 'permissions' in args:return b'uses-permission: name=\'android.permission.CAMERA\'' if is_app else (b'android.permission.INTERNET' if mode['bad']=='internet' else b'package: test')
     if 'xmltree' in args:return b'E: manifest'
     if 'verify-isolated-apk-manifest.py' in ' '.join(args):return b'PASS'
     if 'manifest' in args and 'print' in args:return A if is_app else T
     if 'verify' in args:
      assert '--verbose' in args and '--print-certs' in args and args[args.index('--min-sdk-version')+1]=='34' and args[args.index('--max-sdk-version')+1]=='34'
      raw=S37_V2 if mode['sdk37']=='v2' else S37_RANGE if mode['sdk37'] else S
      return raw if is_app or mode['bad']!='signer' else raw.replace(b'a'*64,b'b'*64)
     if 'dex' in args:return b'.method public engineerNativeTapThenReadOnlyRoute()V\n.end method\n' if mode['bad']!='method' else b'.method public wrong()V\n'
     raise AssertionError('unexpected SDK operation')
    with patch.dict(os.environ,{'ANDROID_HOME':str(sdk)}),patch.object(v,'run',side_effect=fake):
     out=io.StringIO()
     with contextlib.redirect_stdout(out):v.main()
     self.assertRegex(out.getvalue(),r'APP_SHA256=[a-f0-9]{64}');self.assertRegex(out.getvalue(),r'TEST_SHA256=[a-f0-9]{64}');self.assertNotIn('a'*64,out.getvalue());self.assertIn('SIGNER_DIAG_APP:',out.getvalue());self.assertIn('SIGNER_DIAG_TEST:',out.getvalue())
     for sdk37 in (False,True,'v2'):
      mode['sdk37']=sdk37;mode['bad']=''
      if sdk37:(sdk/'build-tools/37.0.0').mkdir(exist_ok=True)
      out=io.StringIO()
      with contextlib.redirect_stdout(out):v.main()
      self.assertIn('APP_SHA256=',out.getvalue());self.assertNotIn('a'*64,out.getvalue())
      for bad in ['internet','signer','method']:
       mode['bad']=bad
       with self.assertRaises(v.Refusal):v.main()
   finally:os.chdir(prev)
if __name__=='__main__':unittest.main()
