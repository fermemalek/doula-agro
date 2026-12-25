const req=(ok,m)=>{if(!ok)throw Error('AG-C10: '+m)};
const plain=x=>x&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const date=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
export const BUSINESS=['business_reminders','visual_config'];
export function validateBusiness(s){
 req(Array.isArray(s.business_reminders)&&s.business_reminders.length<=1000,'rappels absents ou trop nombreux');const seen=new Set();
 for(const r of s.business_reminders){
 req(plain(r)&&Object.keys(r).every(k=>['id','title','time','frequency','parcelId','active','lastCheckedAt','createdAt'].includes(k)),'champs rappel inconnus');
 req(typeof r.id==='string'&&r.id.length>0&&r.id.length<=90&&!seen.has(r.id),'identifiant rappel');seen.add(r.id);req(typeof r.title==='string'&&r.title.trim().length>0&&r.title.length<=220,'titre rappel');
 req(/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)&&['daily','weekdays','weekly'].includes(r.frequency)&&typeof r.active==='boolean'&&Number.isSafeInteger(r.createdAt)&&r.createdAt>=0,'rappel invalide');
 req(!Object.hasOwn(r,'parcelId')||r.parcelId==='FAKE-P7','parcelle hors fixture');req(!Object.hasOwn(r,'lastCheckedAt')||date(r.lastCheckedAt),'date contrôle invalide');}
 req(Array.isArray(s.visual_config)&&s.visual_config.length===1,'config affichage absente');const c=s.visual_config[0];req(plain(c)&&Object.keys(c).sort().join(',')==='bgColor,lang'&&['fr','ar'].includes(c.lang)&&['','#dcfce7','#dbeafe','#fef3c7','#ede9fe','#fce7f3'].includes(c.bgColor),'config non portable');return s;
}
export function readBusiness(storage){const raw=storage.getItem('doula-reminders'),cRaw=storage.getItem('doula-config');req(raw!==null&&cRaw!==null,'inventaire fixture incomplet');const c=JSON.parse(cRaw);req(plain(c)&&!c.bgImage,'arrière-plan image hors périmètre : export refusé');return validateBusiness({business_reminders:JSON.parse(raw),visual_config:[{lang:c.lang??'fr',bgColor:c.bgColor??''}]});}
