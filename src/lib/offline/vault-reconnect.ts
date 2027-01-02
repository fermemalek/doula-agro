/** A possible online signal always locks immediately, but only an observed HTTP
 * response proves enough reachability to invalidate the same captured vault.
 * Browsers can emit false online pulses during offline page reload/navigation. */
export function createVaultReconnectGuard(deps:{lock:()=>void;marker:()=>string|null;purge:(marker:string)=>void;probe:(signal:AbortSignal)=>Promise<boolean>},timeoutMs=3000){
 let pending:AbortController|null=null;
 function cancel(){pending?.abort();pending=null;}
 function offline(){deps.lock();cancel();}
 async function possibleOnline(){
  deps.lock();cancel();const marker=deps.marker();if(marker===null)return;
  const controller=new AbortController();pending=controller;
  let timedOut=false;const timeout=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
  try{
   // A completed HTTP response can justify revocation even if a second cut
   // happened immediately after the response; never remove a newer enrollment.
   const reached=await deps.probe(controller.signal);
   if(reached&&!timedOut&&deps.marker()===marker)deps.purge(marker);
  }catch{/* no HTTP response: no new authority, keep encrypted copy locked */}
  finally{clearTimeout(timeout);if(pending===controller)pending=null;}
 }
 return {possibleOnline,offline,dispose:offline};
}
