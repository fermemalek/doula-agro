import { validatePruningPacket,type PruningPacket } from './farmReminderProtocol';
export type RevisionDecision='accepted'|'rejected';
export type ReminderRevision={requestId:string;revision:number;action:'correct'|'cancel';oldPacket:PruningPacket;newPacket:PruningPacket|null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function validateRevision(raw:unknown,now=Date.now()):ReminderRevision{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Révision invalide');
 const r=raw as Record<string,unknown>;
 if(typeof r.requestId!=='string'||!uuid.test(r.requestId)||!Number.isSafeInteger(r.revision)||Number(r.revision)<1||Number(r.revision)>1000000||(r.action!=='correct'&&r.action!=='cancel'))throw Error('Révision invalide');
 const oldPacket=validatePruningPacket(r.oldPacket,now);
 const newPacket=r.action==='correct'?validatePruningPacket(r.newPacket,now):null;
 if(r.action==='cancel'&&r.newPacket!==null)throw Error('Annulation invalide');
 if(newPacket&&(newPacket.sourceId!==oldPacket.sourceId||newPacket.parcelId!==oldPacket.parcelId||JSON.stringify(newPacket)===JSON.stringify(oldPacket)))throw Error('Correction incohérente');
 return {requestId:r.requestId.toLowerCase(),revision:Number(r.revision),action:r.action,oldPacket,newPacket};
}
