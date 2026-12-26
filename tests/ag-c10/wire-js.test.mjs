import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
// Verify exact generator source in the actual C13 Java instrumentation before exercising JS side.
const source=readFileSync(new URL('./FmAGWebViewTest.java',import.meta.url),'utf8');
assert.ok(source.includes('const n=("+expression+");return Number.isSafeInteger(n)&&n>0&&n<="+max+"?String(n):null'));
const build=(expression,max)=>`(()=>{const n=(${expression});return Number.isSafeInteger(n)&&n>0&&n<=${max}?String(n):null})()`;
const result=(expr,max)=>JSON.stringify(vm.runInNewContext(build(expr,max)));
const MAX_EPOCH=253402300799999,MAX_ID=2147483646;
test('logged C12 deadline',()=>assert.equal(result('1798274820000',MAX_EPOCH),'"1798274820000"'));
test('preserve nonzero milliseconds',()=>assert.equal(result('1798274820123',MAX_EPOCH),'"1798274820123"'));
test('Date.parse ISO transport exact',()=>{const n=1798274820123;assert.equal(result('Date.parse('+JSON.stringify(new Date(n).toISOString())+')',MAX_EPOCH),JSON.stringify(String(n)))});
test('scientific-rounded raw value cannot reproduce original precision',()=>{assert.notEqual(String(Number('1.79827482e+12')),'1798274820123');assert.equal(result('1798274820123',MAX_EPOCH),'"1798274820123"')});
for(const [name,expr] of Object.entries({fraction:'1.5',negative:'-1',zero:'0',unsafe:'9007199254740992',NaN:'NaN',Infinity:'Infinity',invalidDate:'Date.parse("not a date")',outOfBounds:'253402300800000',nonNumber:'"1798274820000"'}))
 test(name+' refused',()=>assert.equal(result(expr,MAX_EPOCH),'null'));
test('native ID exact upper limit and rejection above',()=>{assert.equal(result('2147483646',MAX_ID),'"2147483646"');assert.equal(result('2147483647',MAX_ID),'null')});
test('IDs array double JSON encoded then each ID string',()=>{const ids=[623937037,2147483646];const encoded=JSON.stringify(JSON.stringify(ids.map(String)));assert.deepEqual(JSON.parse(JSON.parse(encoded)),['623937037','2147483646']);});
