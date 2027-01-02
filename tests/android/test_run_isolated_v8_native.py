import importlib.util, pathlib, re, sys, unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[2]
SPEC=importlib.util.spec_from_file_location('v8native',ROOT/'.github/scripts/run-isolated-v8-native.py')
M=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(M)
A='a'*64; T='b'*64
BUILD='\n'.join(M.STATIC+('APP_SHA256='+A,'TEST_SHA256='+T))+'\n'
def packet(code, order=('class','current','id','numtests','stream','test')):
    fields={'class':M.CLASS,'current':'1','id':'AndroidJUnitRunner','numtests':'1','stream':'\n'+M.CLASS+':' if code=='1' else '.','test':M.METHOD}
    return '\n'.join(tuple('INSTRUMENTATION_STATUS: '+key+'='+fields[key] for key in order)+('INSTRUMENTATION_STATUS_CODE: '+code,))
def summary():
    return '\n'.join(('INSTRUMENTATION_RESULT: stream=','','Time: 0.001','','OK (1 test)','','','INSTRUMENTATION_CODE: -1'))
def result():
    return '\n'.join((packet('1'),packet('0'),summary()))
def row(phase,truth): return phase+' '+' '.join(k+'='+str(k in truth).lower() for k in M.KEYS)
def logs():
    return '\n'.join((row('before',{'login','loginHeading','sandbox','mode','notice','button','sessionReadable'}),
                      'native_tap_dispatched=true',
                      row('after_native_tap',{'observer','clicked','trusted','session','home','ar','engineerAr'}),
                      'native_tap_dispatched=true',row('after_native_reco',{'reco','recoAr','session','ar'})))
class NativeGuards(unittest.TestCase):
    def test_static_pair_proof(self):
        self.assertEqual(M.expected_hashes(BUILD),(A,T))
        for raw in (BUILD.replace(M.STATIC[0],''),BUILD+'HOLD: signer mismatch\n',
                    BUILD+'APP_SHA256='+A+'\n',BUILD.replace(T,'oops'),BUILD.replace(M.STATIC[-1],'')):
            with self.subTest(raw=raw[:20]),self.assertRaises(M.Hold):M.expected_hashes(raw)
    def test_exact_one_instrumentation(self):
        self.assertTrue(M.instrument_ok(result()))
        self.assertTrue(M.instrument_ok(result().replace('\n','\r\n')+'\r\n'))
        # Bundle key order is not evidence of chronology; status/result delimiters are.
        reorder=('test','stream','class','numtests','id','current')
        self.assertTrue(M.instrument_ok('\n'.join((packet('1',reorder),packet('0',reorder),summary()))))
        self.assertTrue(M.instrument_ok(result().replace('INSTRUMENTATION_RESULT: stream=','INSTRUMENTATION_RESULT: id=AndroidJUnitRunner\nINSTRUMENTATION_RESULT: stream=')))
        bad=(result().replace(M.CLASS,'Wrong'),result().replace(M.METHOD,'Other'),
             result().replace('numtests=1','numtests=2'),result().replace('STATUS_CODE: 0','STATUS_CODE: -2'),
             result().replace('CODE: -1','CODE: 0'),result().replace('OK (1 test)','FAILURES!!!'),
             result()+'\nINSTRUMENTATION_STATUS_CODE: 0',
             result()+'\nINSTRUMENTATION_STATUS: stack=unknown',
             result()+'\nINSTRUMENTATION_FAILED: reason',
             result()+'\nINSTRUMENTATION_RESULT: failure=1',
             result().replace('id=AndroidJUnitRunner','id=wrong.runner',1),
             result().replace('current=1','current=2',1),
             result().replace('INSTRUMENTATION_STATUS: id=AndroidJUnitRunner\n','',1),
             result().replace('INSTRUMENTATION_STATUS: test='+M.METHOD+'\n','',1),
             result().replace('INSTRUMENTATION_STATUS: class='+M.CLASS+'\n','',1),
             result().replace('INSTRUMENTATION_STATUS: numtests=1\n','',1),
             result().replace('INSTRUMENTATION_STATUS: class='+M.CLASS,'INSTRUMENTATION_STATUS: class='+M.CLASS+'\nINSTRUMENTATION_STATUS: class='+M.CLASS,1),
             result().replace('INSTRUMENTATION_STATUS: class=','INSTRUMENTATION_STATUS: unsupported=',1),
             result().replace('\n'+M.CLASS+':','\nUNKNOWN:',1),
             result().replace('stream=.','stream=F',1),
             result().replace('Time: 0.001','Time: unknown',1),
             result().replace('\nOK (1 test)','\nOK (1 test)\nFAILURES!!!'),
             result().replace('INSTRUMENTATION_RESULT: stream=','INSTRUMENTATION_RESULT: failure=1\nINSTRUMENTATION_RESULT: stream='),
             result().replace('INSTRUMENTATION_CODE: -1','INSTRUMENTATION_CODE: -1\nINSTRUMENTATION_CODE: -1'),
             '\n'.join((packet('0'),packet('1'),summary())),
             packet('1').replace('\nINSTRUMENTATION_STATUS_CODE: 1','')+'\n'+packet('0')+'\n'+summary(),
             '\n'.join((packet('1'),summary(),packet('0'))),
             result().replace('INSTRUMENTATION_STATUS_CODE: 1','INSTRUMENTATION_STATUS_CODE: 1\nINSTRUMENTATION_STATUS_CODE: 1',1),
             result().replace('\n','\u2028',1),
             result().replace('INSTRUMENTATION_RESULT: stream=','INSTRUMENTATION_RESULT: id=wrong.runner\nINSTRUMENTATION_RESULT: stream='),
             result().replace('INSTRUMENTATION_RESULT: stream=','INSTRUMENTATION_RESULT: stream=\nFATAL ERROR'))
        for i,r in enumerate(bad):
            with self.subTest(case=i):self.assertFalse(M.instrument_ok(r))
    def test_boolean_only_diagnostic(self):
        self.assertTrue(M.phase_ok(M.diagnostics(logs())))
        self.assertTrue(M.phase_ok(M.diagnostics(logs().replace('\n','\r\n'))))
        self.assertFalse(M.phase_ok(M.diagnostics(logs().replace('trusted=true','trusted=false'))))
        self.assertFalse(M.phase_ok(M.diagnostics(logs().replace('recoAr=true','recoAr=false'))))
        self.assertFalse(M.phase_ok(M.diagnostics(logs().split('after_native_reco')[0])))
        self.assertFalse(M.phase_ok(M.diagnostics(logs().splitlines()[0])))
        lines=logs().splitlines()
        bad=(logs()+'\nunknown raw secret',logs()+'\n'+lines[0],
             logs()+'\nnative_tap_dispatched=true',logs().replace('login=true','login=UNKNOWN',1),
             '\n'.join(reversed(lines)),'\n'.join([lines[1],lines[0]]+lines[2:]),
             '\n'.join([lines[0],lines[1],lines[3],lines[2],lines[4]]),
             '\n'.join([lines[0],lines[1],lines[4],lines[3],lines[2]]),
             logs().replace('native_tap_dispatched=true\n','',1),logs().replace('\n','\u2028',1))
        for i,entry in enumerate(bad):
            with self.subTest(case=i),self.assertRaises(M.Hold): M.diagnostics(entry)
    def test_device_inventory_exact(self):
        self.assertEqual(M.device_rows('List of devices attached'),[])
        self.assertEqual(M.device_rows('List of devices attached\nemulator-5554\tdevice'),[[M.SERIAL,'device']])
        with self.assertRaises(M.Hold):M.device_rows('unknown')
    def test_namespace_guard_success_and_refusals(self):
        good='[{"ifname":"lo","flags":["LOOPBACK","UP"]}]'
        goodproc='NoNewPrivs:\t1\nCapEff:\t0000000000000000\nCapPrm:\t0000000000000000\nCapAmb:\t0000000000000000\n'
        with patch.object(M.os,'getuid',return_value=1000),patch.object(M.os,'readlink',return_value='net:[123]'),patch.object(M.pathlib.Path,'read_text',return_value=goodproc),patch.object(M,'out',side_effect=[good,'[]','[]']):
            M.network_guard('net:[456]')
        for uid,ns,proc,link,ipv4,ipv6 in (
            (0,'net:[123]',goodproc,good,'[]','[]'),
            (1000,'net:[456]',goodproc,good,'[]','[]'),
            (1000,'net:[123]',goodproc.replace('NoNewPrivs:\t1','NoNewPrivs:\t0'),good,'[]','[]'),
            (1000,'net:[123]',goodproc.replace('CapEff:\t0000000000000000','CapEff:\t0000000000000001'),good,'[]','[]'),
            (1000,'net:[123]',goodproc.replace('CapPrm:\t0000000000000000','CapPrm:\t0000000000000001'),good,'[]','[]'),
            (1000,'net:[123]',goodproc.replace('CapAmb:\t0000000000000000','CapAmb:\t0000000000000001'),good,'[]','[]'),
            (1000,'net:[123]',goodproc,'[{"ifname":"lo","flags":["UP"]},{"ifname":"eth0"}]','[]','[]'),
            (1000,'net:[123]',goodproc,'[{"ifname":"lo","flags":[]}]','[]','[]'),
            (1000,'net:[123]',goodproc,good,'[{"dst":"default"}]','[]'),
            (1000,'net:[123]',goodproc,good,'[]','[{"dst":"default"}]')):
            with patch.object(M.os,'getuid',return_value=uid),patch.object(M.os,'readlink',return_value=ns),patch.object(M.pathlib.Path,'read_text',return_value=proc),patch.object(M,'out',side_effect=[link,ipv4,ipv6]),self.assertRaises(M.Hold):
                M.network_guard('net:[456]')
    def test_workflow_preserves_exact_build_steps(self):
        old=(ROOT/'.github/workflows/android-v8-instrumentation-build-only.yml').read_text()
        new=(ROOT/'.github/workflows/android-v8-instrumentation-native.yml').read_text()
        src=(ROOT/'.github/scripts/run-isolated-v8-native.py').read_text()
        start='    steps:\n'
        begin=old[old.index(start):old.index('      - name: Report build-only verification')]
        step='      - uses: gradle/actions/setup-gradle@v4\n'
        hardened=step+'        with:\n          cache-read-only: true\n'
        self.assertEqual(begin.count(step),1)
        self.assertTrue(new[new.index(start):].startswith(begin.replace(step,hardened)))
        self.assertEqual(new.count('cache-read-only: true'),1)
        self.assertNotIn('cache-write-only',new)
        self.assertNotIn('actions/cache@',new)
        self.assertIn('Remove only ephemeral build APKs (no retention)',new)
        self.assertIn('  workflow_dispatch:\n\npermissions:\n  contents: read\n',new)
        self.assertNotIn('pull_request:',new)
        self.assertEqual(new.count('uses: actions/upload-artifact@v4'),1)
        self.assertIn('path: v8-native-status.txt\n',new)
        for marker in ('--net --fork --kill-child=SIGKILL','/usr/sbin/ip link set lo up',
                       '--no-new-privs','/usr/bin/env -i','</dev/null',
                       'verify-isolated-v8-pair.py > v8-isolated-build-status.txt',
                       'if-no-files-found: error'):
            self.assertIn(marker,new)
        self.assertNotIn('yes |',new)
        self.assertIn("require(expected_hashes(verify)==saved and (digest(a),digest(t))==saved)",src)
        self.assertIn("require(digest(p)==sha)",src)
        self.assertEqual(src.count("d('install','-t','--no-streaming',str(p),timeout=90)"),1)
        self.assertNotIn("d('install','--no-streaming'",src)
        self.assertIn("for p,sha in ((a,saved[0]),(t,saved[1])):",src)
        self.assertIn("'-wipe-data','-no-snapshot'",src)
        self.assertIn("CLASS+'#'+METHOD,TEST+'/'+RUNNER",src)
        self.assertIn("p.returncode==0 and instrument_ok",src)
        self.assertNotIn('logcat >',new)
if __name__=='__main__':unittest.main()
