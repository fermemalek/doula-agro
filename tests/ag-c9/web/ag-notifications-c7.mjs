import {planNotifications,reconcileNotifications} from './notification-core-v2.mjs';
const bad=m=>{throw Error('AG-NOTIF: '+m)};
const check=(v,m)=>{if(!v)bad(m)};
const nonempty=v=>typeof v==='string'&&v.trim().length>0;
const validId=v=>nonempty(v)&&v.length<=90;
const ROLES=['admin','ingenieur','executant'];
const ADVANCE=Object.freeze({'[Rappel: 1 heure avant]':3600000,'[Rappel: 2 heures avant]':7200000,'[Rappel: 1 jour avant]':86400000,'[Rappel: 1 semaine avant]':604800000});
const TYPES=['generale','irrigation','fertilisation','pulverisation','maintenance','recolte','correction_anomalie'];
const PRIORITIES=['basse','normale','haute','urgente'];
const STATUSES=['a_faire','en_cours','fait','rejete','annule'];
const FREQ=['daily','weekdays','weekly'];
function iso(v){
 const m=typeof v==='string'&&/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(v);
 check(m,'date avec fuseau obligatoire');const [,y,mo,d,h,mi,sec,sign,oh,om]=m;
 const z=Date.parse(v),day=+d,month=+mo,year=+y;
 const leap=year%4===0&&(year%100!==0||year%400===0);
 check(Number.isFinite(z)&&month>=1&&month<=12&&day>=1&&day<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1]&&+h<=23&&+mi<=59&&+sec<=59&&!(+oh>23)&&!(+om>59),'date impossible');
 return z;
}
const utc=ms=>new Date(ms).toISOString();
const calFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Algiers',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function localParts(ms){return Object.fromEntries(calFmt.formatToParts(new Date(ms)).map(p=>[p.type,p.value]));}
function localDay(ms){const p=localParts(ms);return p.year+'-'+p.month+'-'+p.day}
function localTimestamp(day,time){
 check(/^([01]\d|2[0-3]):[0-5]\d$/.test(time),'heure HH:mm invalide');
 const z=iso(day+'T'+time+':00+01:00');
 const p=localParts(z);
 check(localDay(z)===day&&p.hour+':'+p.minute===time,'fuseau Africa/Algiers hors convention +01:00; aucune extrapolation');
 return z;
}
function daysFrom(day,n){return utc(Date.parse(day+'T00:00:00Z')+n*86400000).slice(0,10)}
function uniqueById(list,label){check(Array.isArray(list),label+' absent');const map=new Map();for(const x of list){check(x&&validId(x.id),label+' identifiant invalide');const v=JSON.stringify(x);if(map.has(x.id)){check(map.get(x.id).s===v,label+' doublon divergent');continue;}map.set(x.id,{s:v,x});}return [...map.values()].map(v=>v.x);}
function identityRecord(type,identity,id){
 const value=JSON.stringify([type,identity.farmId,identity.userId,id]);
 check(value.length<=256,'identité métier trop longue');
 return value;
}
function checkRecordScope(recordId,identity){
 let rec;try{rec=JSON.parse(recordId)}catch{bad('journal ancien/inconnu : migration explicite requise; aucune annulation')}
 check(Array.isArray(rec)&&rec.length===4&&['task','reminder'].includes(rec[0])&&rec.every(validId)&&JSON.stringify(rec)===recordId,'journal ancien/inconnu : migration explicite requise; aucune annulation');
 check(rec[1]===identity.farmId&&rec[2]===identity.userId,'journal autre ferme/compte : aucune annulation');
 return rec;
}
function ownedLedger(ledger,identity){
 check(ledger&&typeof ledger==='object'&&!Array.isArray(ledger)&&[Object.prototype,null].includes(Object.getPrototypeOf(ledger)),'registre invalide');
 for(const recordId of Object.keys(ledger)) checkRecordScope(recordId,identity);
 return ledger;
}
function titleOf(v){check(nonempty(v)&&v.trim().length<=220,'titre invalide');return v.trim();}
function checkDateOnly(v){check(/^\d{4}-\d{2}-\d{2}$/.test(v),'date locale invalide');iso(v+'T00:00:00Z')}
function mapStatus(status){return status==='fait'?'completed':status==='annule'||status==='rejete'?'cancelled':'scheduled'}
export function mapAG({snapshot,identity,now,ledger={},decodeTaskDescription,days=30}){
 const instant=iso(now);check(snapshot?.complete===true,'instantané incomplet: aucune réconciliation');
 check(identity?.authenticated===true&&validId(identity.userId)&&ROLES.includes(identity.role)&&validId(identity.farmId),'identité/authentification absente');
 check(snapshot.scope?.farmId===identity.farmId&&snapshot.scope?.userId===identity.userId,'instantané sans attestation ferme/compte');
 check(Number.isSafeInteger(days)&&days>=1&&days<=30,'horizon routine invalide');
 check(typeof decodeTaskDescription==='function','parseur source requis');
 for(const x of ['approvalComplete','reminderAudienceComplete'])check(snapshot[x]===true,'preuve '+x+' absente');
 check(Array.isArray(snapshot.approvedTaskRevisions)&&Array.isArray(snapshot.authorizedFarmReminderIds),'preuves explicites absentes');
 const proofs=new Map();for(const proof of snapshot.approvedTaskRevisions){check(proof&&validId(proof.taskId)&&nonempty(proof.updated_at),'preuve tâche invalide');check(!proofs.has(proof.taskId),'preuve dupliquée');iso(proof.updated_at);proofs.set(proof.taskId,proof.updated_at)}
 const authorized=new Set(snapshot.authorizedFarmReminderIds);check([...authorized].every(validId),'audience invalide');
 ownedLedger(ledger,identity);
 const nextLedger=structuredClone(ledger),events=[],ignored=[];
 function rev(recordId,sig,sourceVersion){
  const old=Object.hasOwn(ledger,recordId)?ledger[recordId]:undefined;
  if(old){check(old&&Number.isSafeInteger(old.revision)&&old.revision>=0&&typeof old.signature==='string','registre corrompu');
    if(sourceVersion!==null){
      check(Number.isSafeInteger(old.sourceVersion)&&sourceVersion>=old.sourceVersion,'tâche obsolète');
      if(sourceVersion===old.sourceVersion)check(old.signature===sig,'tâche modifiée sans révision');
    }
  }
  const revision=old?(old.signature===sig?old.revision:old.revision+1):0;
  check(Number.isSafeInteger(revision),'révision saturée');nextLedger[recordId]={revision,signature:sig,sourceVersion};return revision;
 }
 for(const r of uniqueById(snapshot.reminders,'Reminder')){
  check(typeof r.active==='boolean'&&FREQ.includes(r.frequency),'rappel inconnu');
  check(/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time),'rappel heure invalide');
  check(Number.isSafeInteger(r.createdAt)&&r.createdAt>=0,'createdAt invalide');
  if(r.lastCheckedAt!==undefined)checkDateOnly(r.lastCheckedAt);
  const title=titleOf(r.title);
  if(identity.role!=='admin'||!authorized.has(r.id)){ignored.push({recordId:r.id,reason:'audience non autorisée'});continue;}
  const recordId=identityRecord('reminder',identity,r.id);
  const revision=rev(recordId,JSON.stringify([title,r.time,r.frequency,r.active,r.lastCheckedAt??null]),null);
  for(let n=0;n<days;n++){
   const day=daysFrom(localDay(instant),n),dow=new Date(day+'T00:00:00Z').getUTCDay();
   if(r.frequency==='weekdays'&&(dow<1||dow>5)||r.frequency==='weekly'&&dow!==1)continue;
   const z=localTimestamp(day,r.time);
   events.push({appId:'AG',recordId,occurrence:day,revision,status:!r.active?'cancelled':r.lastCheckedAt===day?'completed':'scheduled',approved:true,dueAt:utc(z),title:'Rappel : '+title,urgent:false});
  }
 }
 for(const t of uniqueById(snapshot.tasks,'CloudTask')){
  if(t.farm_id!==identity.farmId||t.assigned_to!==identity.userId){ignored.push({recordId:t.id,reason:'autre ferme ou destinataire'});continue;}
  check(STATUSES.includes(t.status)&&TYPES.includes(t.kind)&&PRIORITIES.includes(t.priority),'tâche état invalide');
  const title=titleOf(t.title);const sourceVersion=iso(t.updated_at);
  const recordId=identityRecord('task',identity,t.id);const prefix=decodeTaskDescription(t.description).reminderPrefix;
  check(typeof prefix==='string','préfixe rappel invalide');
  const signature=JSON.stringify([title,t.status,t.due_date,t.priority,t.assigned_to,prefix]);
  const revision=rev(recordId,signature,sourceVersion);
  if(t.due_date===null){ignored.push({recordId:t.id,reason:'échéance absente'});continue;}
  const due=iso(t.due_date);
  if(prefix===''){ignored.push({recordId:t.id,reason:'aucun rappel demandé'});continue;}
  check(Object.hasOwn(ADVANCE,prefix),'avance inconnue');
  const approved=proofs.get(t.id)===t.updated_at;
  events.push({appId:'AG',recordId,occurrence:'task-reminder',revision,status:mapStatus(t.status),approved,dueAt:utc(due-ADVANCE[prefix]),title:'Tâche ('+t.priority+') : '+title,urgent:false});
 }
 return {events,ledger:nextLedger,ignored,identity,now};
}
function ownedRows(rows,identity){
 check(Array.isArray(rows),'registre natif absent');
 for(const row of rows){
 let key;try{key=JSON.parse(row.key)}catch{bad('journal ancien/inconnu : migration explicite requise; aucune annulation')};
 check(row.appId==='AG'&&Array.isArray(key)&&key.length===3&&key[0]==='AG'&&typeof key[1]==='string'&&nonempty(key[2])&&JSON.stringify(key)===row.key,'journal hors format : aucune annulation');
 checkRecordScope(key[1],identity);
 }
 return rows;
}
export function planAG(input,preferences={},restoreMode=false){
 const mapped=mapAG(input);
 const plan=planNotifications({appId:'AG',events:mapped.events,now:input.now,preferences,restoreMode});
 return {...mapped,plan};
}
export async function reconcileAGFixture({input,preferences,restoreMode=false,previous=[],adapter}){
 const {plan,ledger,ignored}=planAG(input,preferences,restoreMode);
 ownedRows(previous,input.identity);
 if(!preferences||preferences.notificationPermission!==true)
   return {actual:previous,ledger:input.ledger||{},journal:[],ignored:[...ignored,...plan.ignored],complete:false,blocked:'permission',degraded:false};
 const result=await reconcileNotifications({plan,previous,adapter});
 return {...result,ledger,ignored:[...ignored,...result.ignored]};
}
