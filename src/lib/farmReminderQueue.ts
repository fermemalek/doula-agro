import { validatePruningPacket, type PruningPacket } from './farmReminderProtocol';
export type QueueEntry = { packet: PruningPacket; state: 'pending'|'sent'|'received'|'review'; error?: string; };
export interface FarmQueueStorage { getItem(key: string): string|null; setItem(key: string,value: string): void; }
const safeUid = /^[0-9a-f-]{36}$/i;
export class FarmReminderQueue {
  private busy = false;
  constructor(private storage: FarmQueueStorage, readonly uid: string) { if (!safeUid.test(uid)) throw new Error('Compte ferme non identifié'); }
  private key() { return 'fm-ag-outbox-v2:' + this.uid; }
  list(): QueueEntry[] { const raw=this.storage.getItem(this.key()); return raw ? JSON.parse(raw) : []; }
  private save(rows: QueueEntry[]) { this.storage.setItem(this.key(),JSON.stringify(rows)); }
  enqueue(raw: unknown, now=Date.now()) {
    const packet=validatePruningPacket(raw,now), rows=this.list(), old=rows.find(x=>x.packet.sourceId===packet.sourceId);
    if(old) {
      if(JSON.stringify(old.packet)!==JSON.stringify(packet)) { old.state='review'; old.error='Correction à traiter explicitement'; this.save(rows); }
      return old;
    }
    const entry:QueueEntry={packet,state:'pending'}; this.save([...rows,entry]); return entry;
  }
  markReview(source: string, reason: string) {
    const rows=this.list(), row=rows.find(x=>x.packet.sourceId===source);
    if(row) {row.state='review';row.error=reason;this.save(rows);}
  }
  export(){return {owner:this.uid,rows:this.list()};}
  restore(raw:unknown,now=Date.now()){
    const r=raw as {owner?:string;rows?:unknown[]};
    if(r?.owner!==this.uid||!Array.isArray(r.rows)||r.rows.length>10000)throw Error('Sauvegarde file non conforme');
    const rows=this.list(),incoming=r.rows.map(x=>{const v=x as QueueEntry;return {packet:validatePruningPacket(v.packet,now),state:'pending' as const};});
    for(const entry of incoming){const prior=rows.find(x=>x.packet.sourceId===entry.packet.sourceId);if(prior&&JSON.stringify(prior.packet)!==JSON.stringify(entry.packet))throw Error('Conflit sauvegarde');if(!prior)rows.push(entry);}
    this.save(rows);
  }
  async flush(publish:(p:PruningPacket)=>Promise<unknown>, received:(source:string)=>Promise<boolean>) {
    if(this.busy) return; this.busy=true;
    try {
      for(const snapshot of this.list()) {
        if(snapshot.state==='review'||snapshot.state==='received') continue;
        try {
          if(snapshot.state==='pending') await publish(snapshot.packet);
          const ack=await received(snapshot.packet.sourceId);
          const rows=this.list(), row=rows.find(x=>x.packet.sourceId===snapshot.packet.sourceId);
          if(row && row.state!=='review') {row.state=ack?'received':'sent';delete row.error;this.save(rows);}
        } catch {
          const rows=this.list(), row=rows.find(x=>x.packet.sourceId===snapshot.packet.sourceId);
          if(row && row.state!=='review'){row.error='Non confirmé : réessai automatique';this.save(rows);}
        }
      }
    } finally {this.busy=false;}
  }
}
