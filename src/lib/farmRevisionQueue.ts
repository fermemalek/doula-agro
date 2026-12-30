import {validateRevision,type ReminderRevision,type RevisionDecision} from './farmReminderRevision';
import {type FarmQueueStorage} from './farmReminderQueue';
import {type PruningPacket} from './farmReminderProtocol';
export type RevisionEntry={event:ReminderRevision;state:'pending'|'sent'|RevisionDecision;error?:string};
export class FarmRevisionQueue {
 private busy=false;
 constructor(private storage:FarmQueueStorage,readonly uid:string){if(!/^[0-9a-f-]{36}$/i.test(uid))throw Error('Compte invalide');}
 private key(){return 'fm-ag-reviews-v3:'+this.uid;}
 list():RevisionEntry[]{return JSON.parse(this.storage.getItem(this.key())||'[]');}
 private save(rows:RevisionEntry[]){this.storage.setItem(this.key(),JSON.stringify(rows));}
 baseline(original:PruningPacket){const accepted=this.list().filter(x=>x.event.oldPacket.sourceId===original.sourceId&&x.state==='accepted').sort((a,b)=>b.event.revision-a.event.revision)[0];return accepted?.event.action==='cancel'?null:accepted?.event.newPacket??original;}
 request(original:PruningPacket,action:'correct'|'cancel',newPacket:PruningPacket|null,requestId=crypto.randomUUID(),now=Date.now()){
  const rows=this.list(),related=rows.filter(x=>x.event.oldPacket.sourceId===original.sourceId),base=this.baseline(original);
  if(!base||related.some(x=>x.state==='pending'||x.state==='sent'))throw Error('Révision précédente à résoudre');
  const event=validateRevision({requestId,revision:Math.max(0,...related.map(x=>x.event.revision))+1,action,oldPacket:base,newPacket},now);
  this.save([...rows,{event,state:'pending'}]);return event;
 }
 async flush(publish:(e:ReminderRevision)=>Promise<void>,status:(id:string)=>Promise<RevisionDecision|null>){
  if(this.busy)return;this.busy=true;
  try{for(const snapshot of this.list()){
   if(snapshot.state==='accepted'||snapshot.state==='rejected')continue;
   try{if(snapshot.state==='pending')await publish(snapshot.event);const result=await status(snapshot.event.requestId);
    const rows=this.list(),row=rows.find(x=>x.event.requestId===snapshot.event.requestId);if(row){row.state=result||'sent';delete row.error;this.save(rows);}
   }catch{const rows=this.list(),row=rows.find(x=>x.event.requestId===snapshot.event.requestId);if(row){row.error='Décision non confirmée';this.save(rows);}}
  }}finally{this.busy=false;}
 }
 export(){return {owner:this.uid,rows:this.list()};}
 restore(raw:unknown, now=Date.now()){
  const r=raw as {owner?:string;rows?:unknown[]};if(r?.owner!==this.uid||!Array.isArray(r.rows)||r.rows.length>10000)throw Error('Sauvegarde révision non conforme');
  const rows=this.list();const incoming=r.rows.map(x=>{const y=x as RevisionEntry;return {event:validateRevision(y.event,now),state:'pending' as const};});
  for(const entry of incoming){const prior=rows.find(x=>x.event.requestId===entry.event.requestId);if(prior&&JSON.stringify(prior.event)!==JSON.stringify(entry.event))throw Error('Conflit sauvegarde');if(!prior)rows.push(entry);}
  this.save(rows);
 }
}
