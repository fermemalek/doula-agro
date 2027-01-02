/** Real isolated TEST provider only; no live activation or business writes.
 * Root runs in gate-off or gate-open mode after dual approval. Credentials env only.
 * Interactive gate-open retains exact in-memory JWT across role revocation and gate close.
 */
import assert from 'node:assert/strict';import {createInterface} from 'node:readline/promises';
import {login,logoutLocal,assertAllow,assertDeny,assertTablesDenied,FARM_A,FARM_B,config,safeError} from './real-test-auth.mjs';
const mode=process.env.VAULT_TEST_PHASE;const users=[];const locallyLoggedOut=new Set();let rl;
try{
 config();assert.ok(['gate-off','gate-open-interactive'].includes(mode),'HOLD phase');
 for(const letter of ['A','B','C'])users.push(await login(letter));const [a,b,c]=users;assert.equal(new Set(users.map(s=>s.user.id)).size,3,'HOLD distinct new Auth identities');
 console.log('PASS 3 distinct actual TEST Auth users + verified signed token user claims');
 if(mode==='gate-off'){
  await assertDeny(a,FARM_A,'admin');await assertDeny(b,FARM_A,'ingenieur');await assertDeny(c,FARM_B,'executant');await assertDeny(null,FARM_A,'admin');await assertDeny({access_token:'invalid-test-token'},FARM_A,'admin');await assertTablesDenied(a);await assertTablesDenied(null);console.log('PASS gate OFF and API direct table denied');
 }else{
  await assertAllow(a,FARM_A,'admin',['FICTIVE A1','FICTIVE A2']);await assertAllow(a,FARM_A,'executant',['FICTIVE A1']);await assertAllow(b,FARM_A,'ingenieur',['FICTIVE A1','FICTIVE A2']);await assertAllow(c,FARM_B,'executant',['FICTIVE B1']);console.log('PASS actual role/farm and per-role executor parcel grants');
  await assertDeny(a,FARM_B,'admin');await assertDeny(a,FARM_A,'ingenieur');await assertDeny(b,FARM_A,'admin');await assertDeny(c,FARM_A,'executant');await assertDeny(null,FARM_A,'admin');await assertDeny({access_token:'invalid-test-token'},FARM_A,'admin');await assertTablesDenied(a);await assertTablesDenied(null);console.log('PASS actual role/farm negative and direct table/anonymous denials');
  rl=createInterface({input:process.stdin,output:process.stdout});const ask=async(message)=>{const ans=await rl.question(message+' Type CONFIRMED only after exact root operator step: ');assert.equal(ans,'CONFIRMED','HOLD operator confirmation');};
  await ask('Root: revoke ONLY the new A executant membership in farm A, do not change other identities');await assertDeny(a,FARM_A,'executant');await assertAllow(a,FARM_A,'admin',['FICTIVE A1','FICTIVE A2']);console.log('PASS same signed TEST token, revoked executor role denied, admin unaffected');
  await ask('Root: restore ONLY that exact fictive membership');await assertAllow(a,FARM_A,'executant',['FICTIVE A1']);console.log('PASS restored fixture membership');
  await logoutLocal(b);locallyLoggedOut.add(b);await assertDeny(b,FARM_A,'ingenieur');console.log('PASS same signed token denied after actual fixture local Auth logout / live session check');
  await ask('Root: after separate actual browser proof, close singleton gate OFF (still retain execute grant for denial proof)');await assertDeny(a,FARM_A,'admin');await assertDeny(c,FARM_B,'executant');console.log('PASS same active signed TEST token denied when gate disabled');
 }
}catch(e){console.error('HOLD real TEST contract failed: '+safeError(e));process.exitCode=1;}finally{rl?.close();for(const s of users){if(locallyLoggedOut.has(s))continue;try{await logoutLocal(s);}catch{console.error('HOLD exact fixture session logout not confirmed; root inspect/cleanup before closing.');process.exitCode=1;}}}
