// Test-only explicit browser harness; no automatic execution on load.
let db;
globalThis.H={
 async open(name,version){db?.close();db=await fixture.open(name,version)},
 async seedLegacy(id){await fixture.transact(db,['legacy'],'readwrite',t=>fixture.req(t.objectStore('legacy').add({id,payload:'FICTIVE historical unassigned',owner:null})))},
 async seed(a){return fixture.seedAuthority(db,a)}, select:a=>fixture.select(db,a), change:(a,active)=>fixture.changeAuthority(db,a,active),
 stage:(l,k,p,b)=>fixture.stage(db,l,k,p,b),
 async command(l,k){return transport.command(await fixture.rowForSend(db,l,k))},
 async send(l,k){return transport.send(await fixture.rowForSend(db,l,k))},
 ack:(l,k,response,cut='')=>fixture.ackFromTransport(db,l,k,response,{cut}),
 all:()=>fixture.all(db),visible:l=>fixture.visible(db,l),diagnostics:()=>transport.diagnostics(),
 quarantine:(l,s)=>fixture.refresh(db,l,fixture.mockedRead(l,s)),
 close:()=>{db?.close();db=null}
};
