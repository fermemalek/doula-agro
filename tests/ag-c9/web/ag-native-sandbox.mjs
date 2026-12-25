import {exportOffline,previewOffline,restoreOffline,SCHEMA,SECTIONS} from './ag-offline-adapter.mjs';
import {planAG,reconcileAGFixture} from './ag-notifications-c7.mjs';
import {nativeId} from './notification-core-v2.mjs';
import {createFmNativeAdapter} from './fm-native-adapter.mjs';
const MAX=4*1024*1024;
const PACKAGE='com.doula.agro.testsim.c9';
const need=(x,msg)=>{if(!x)throw Error('AG-TESTSIM: '+msg)};
const utf8=s=>new TextEncoder().encode(s).length;
const bounded=s=>{need(typeof s==='string'&&s.length<=MAX&&utf8(s)<=MAX,'SAF 4 Mio maximum');return s};
const fixture=n=>typeof n==='string'&&/^fm-ag-test-[a-zA-Z0-9_-]+$/.test(n);
const pass=p=>need(typeof p==='string'&&[...p].length>=12&&utf8(p)<=256&&p.trim(),'mot de passe invalide');
const scopeKey=(record,user,farm)=>Array.isArray(record)&&record.length===4&&['task','reminder'].includes(record[0])&&record[1]===farm&&record[2]===user;
function requireScopeInput(input){need(input?.identity?.authenticated===true&&input.identity.userId===input.snapshot?.scope?.userId&&input.identity.farmId===input.snapshot?.scope?.farmId,'snapshot non attesté');}
export function createAGSandbox({registerPlugin,backup={exportOffline,previewOffline,restoreOffline}}={}){
 need(typeof registerPlugin==='function','plugin injecté requis');
 const docs=registerPlugin('FmBackupDocuments'),rawAlarm=registerPlugin('FmAlarm'),alarms=createFmNativeAdapter(registerPlugin);
 let busy=false,pendingText=null;
 async function exclusive(f){need(!busy,'opération déjà en cours');busy=true;try{return await f()}finally{busy=false}}
 async function qualify(){const q=await docs.qualification();need(q?.status==='test-sandbox'&&q.appId==='AG'&&q.schemaVersion===SCHEMA&&q.packageName===PACKAGE,'pont non AG-sandbox');return q}
 async function inspected(text,password){
  bounded(text);const p=await backup.previewOffline(text,password);
  need(p?.appId==='AG'&&p?.schemaVersion===SCHEMA&&Object.keys(p.sections).length===SECTIONS.length&&SECTIONS.every(s=>Array.isArray(p.sections[s])),'inventaire AG hors ligne incompatible');
  return {scope:'AG-OFFLINE-TEST-ONLY',counts:Object.fromEntries(SECTIONS.map(s=>[s,p.sections[s].length]))};
 }
 return {
  async saveOffline(db,password,confirmation,createdAt){return exclusive(async()=>{
   await qualify();need(db&&fixture(db.name),'base de recette obligatoire');pass(password);need(password===confirmation,'confirmation mot de passe différente');
   const text=bounded(await backup.exportOffline(db,password,createdAt));
   const report=await inspected(text,password);
   const filename='DoulaAgro-Test-Offline-Backup-'+new Date(createdAt).toISOString().slice(0,10)+'.encrypted.json';
   const res=await docs.createEncrypted({filename,text});
   if(res?.status==='cancelled')return {status:'cancelled'};
   need(res?.status==='saved'&&res.bytes===utf8(text),'écriture/relecture SAF non confirmée');
   return {status:'saved',bytes:res.bytes,...report};
  })},
  async openOffline(password){return exclusive(async()=>{
   pendingText=null;await qualify();pass(password);
   const res=await docs.openEncrypted();if(res?.status==='cancelled')return {status:'cancelled'};
   need(res?.status==='opened','lecture SAF non confirmée');
   const text=bounded(res.text),report=await inspected(text,password);pendingText=text;
   return {status:'preview-only',...report};
  })},
  async restoreNew(password,targetName,sourceName,confirmation){return exclusive(async()=>{
   await qualify();pass(password);need(fixture(targetName)&&fixture(sourceName)&&targetName!==sourceName,'nom neuf de recette distinct obligatoire');
   need(confirmation==='RESTAURER-AG-TEST'&&typeof pendingText==='string','aperçu et confirmation obligatoires');
   const text=pendingText;pendingText=null;await inspected(text,password);
   const r=await backup.restoreOffline(text,password,targetName,{confirmed:true});
   try{return {status:'restored-test-staging-only',counts:Object.fromEntries(SECTIONS.map(s=>[s,r.payload.sections[s].length]))};}finally{r.db.close()}
  })},
  clearPreview(){pendingText=null},
  async reconcileBusiness(input,userPrefs){return exclusive(async()=>{
   await qualify();requireScopeInput(input);
   const caps=await alarms.capabilities();need(caps?.status==='ok'&&caps.appId==='AG'&&caps.unknownState===false&&typeof caps.notifications==='boolean'&&typeof caps.exact==='boolean','état natif inconnu');
   const pref={...userPrefs,notificationPermission:caps.notifications,exactPermission:caps.exact};
   const {plan}=planAG(input,pref);
   if(!caps.notifications)return {complete:false,blocked:'permission',journal:[],actual:null,ledger:input.ledger??{}};
   const all=(await alarms.listManaged()).rows,ids=new Map(),owned=[];
   for(const row of all){let tuple,rec;try{tuple=JSON.parse(row.key);rec=JSON.parse(tuple[1])}catch{need(false,'journal legacy/test/inconnu: migration indépendante requise')}
    need(row.appId==='AG'&&Array.isArray(tuple)&&tuple.length===3&&tuple[0]==='AG'&&JSON.stringify(tuple)===row.key&&Array.isArray(rec)&&rec.length===4&&['task','reminder'].includes(rec[0])&&rec.every(v=>typeof v==='string'&&v.trim())&&JSON.stringify(rec)===tuple[1]&&row.id===nativeId(row.key)&&!ids.has(row.id),'journal legacy/test/collision: aucune annulation');
    ids.set(row.id,row);if(scopeKey(rec,input.identity.userId,input.identity.farmId))owned.push(row);
   }
   for(const row of plan.desired){const prior=ids.get(row.id);need(!prior||prior.key===row.key,'collision inter-ferme/compte: refus global')}
   const warnings=[];
   const adapter={
    async schedule(row){const r=await rawAlarm.schedule({...row,triggerAtMs:Date.parse(row.dueAt)});need(r?.status==='scheduled'&&['exact','approximate'].includes(r.mode),'planification native refusée');if(r.cleanupPending)warnings.push({key:row.key,result:'cleanup-pending'});return {mode:r.mode}},
    async cancel(row){const r=await rawAlarm.cancel(row);need(['cancelled','absent'].includes(r?.status),'annulation native refusée');if(r.cleanupPending)warnings.push({key:row.key,result:'cleanup-pending'})}
   };
   const result=await reconcileAGFixture({input,preferences:pref,previous:owned,adapter});
   return {...result,complete:result.complete&&!warnings.length,warnings,journalOnly:true};
  })}
 };
}
