import { useEffect,useState,useCallback } from "react";
import { supabase,IS_ISOLATED_TEST_MODE } from "@/integrations/supabase/client";
import { enqueueOp } from "./offline/sync-engine";
const KEY="doula-predictions";
export interface ParcelPrediction {id:string;parcelId:string;lineNumber:number;treeNumber:number;isFruiting:boolean;estimatedQty:number;treeType?:string}
type ReadStatus="local-history"|"invalid-cache"|"server-records"|"empty-server"|"partial-server"|"unavailable";
type Scope={status:ReadStatus;rows:ParcelPrediction[];editable:boolean;remoteRows?:ParcelPrediction[];remoteStatus?:"complete"|"partial"|"unavailable"};
type SessionIdentity={id:string;token:string};
let scope:Scope={status:"unavailable",rows:[],editable:false};
let lastRaw:string|null=null, localPresent=false,localInvalid=false;
let serverIdentity:SessionIdentity|null=null;
let generation=0,request=0;
const listeners=new Set<()=>void>();
function emit(next:Scope){scope=next;listeners.forEach(l=>l());}
function obj(v:unknown):v is Record<string,unknown>{return v!==null&&typeof v==="object"&&!Array.isArray(v);}
const positiveInt=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
const nonnegative=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
function validPrediction(v:unknown):v is ParcelPrediction{
 return obj(v)&&typeof v.parcelId==="string"&&!!v.parcelId&&positiveInt(v.lineNumber)&&positiveInt(v.treeNumber)&&
 v.id===`${v.parcelId}-${v.lineNumber}-${v.treeNumber}`&&typeof v.isFruiting==="boolean"&&nonnegative(v.estimatedQty)&&
 (v.treeType===undefined||v.treeType===null||typeof v.treeType==="string");
}
function uniqueValid(rows:unknown):rows is ParcelPrediction[]{
 return Array.isArray(rows)&&rows.every(validPrediction)&&new Set(rows.map(r=>r.id)).size===rows.length;
}
function mapFromDb(v:unknown):ParcelPrediction|null{
 if(!obj(v))return null;const p={id:v.id,parcelId:v.parcel_id,lineNumber:v.line_number,treeNumber:v.tree_number,isFruiting:v.is_fruiting,estimatedQty:v.estimated_qty,treeType:v.tree_type??undefined};
 return validPrediction(p)?p:null;
}
function mapToDb(p:ParcelPrediction){return {id:p.id,parcel_id:p.parcelId,line_number:p.lineNumber,tree_number:p.treeNumber,is_fruiting:p.isFruiting,estimated_qty:p.estimatedQty,tree_type:p.treeType??null};}
// Existing actorless historical local path preserved; never assign an owner or
// treat it as a current account's authoritative snapshot. No read-time writing.
function readLocal(){
 try{
  if(typeof window==="undefined")return;
  const raw=localStorage.getItem(KEY);
  if(raw===lastRaw&&!localInvalid&&scope.status!=="unavailable")return;
  lastRaw=raw;
  if(raw===null){const wasLocal=localPresent;localPresent=false;localInvalid=false;if(wasLocal)emit({status:"unavailable",rows:[],editable:false});return;}
  localPresent=true;
  const parsed:unknown=JSON.parse(raw);
  if(!uniqueValid(parsed))throw Error("legacy shape");
  localInvalid=false;
  emit({status:"local-history",rows:parsed,editable:true});
 }catch{
  localPresent=true;localInvalid=true;emit({status:"invalid-cache",rows:[],editable:false});
 }
}
readLocal();
const same=(a:SessionIdentity|null,b:SessionIdentity|null)=>!!a&&!!b&&a.id===b.id&&a.token===b.token;
async function getIdentity():Promise<SessionIdentity|null>{
 const {data,error}=await supabase.auth.getSession();const s=data?.session;
 return !error&&typeof s?.user?.id==="string"&&s.user.id&&typeof s.access_token==="string"&&s.access_token?{id:s.user.id,token:s.access_token}:null;
}
function clearServer(){
 generation++;request++;serverIdentity=null;
 if(!localPresent)emit({status:"unavailable",rows:[],editable:false});else emit({...scope,remoteRows:[],remoteStatus:"unavailable"});
}
// No automatic persistence or merging across local/remote sources, including realtime.
export async function fetchPredictionSnapshot(){
 readLocal();
 // Historical local cache stays exactly as it is. Server observation cannot
 // replace even a matching row or silently append another account's data.
 if(IS_ISOLATED_TEST_MODE)return;
 const gen=generation,req=++request;
 const live=()=>gen===generation&&req===request;
 try{
  const before=await getIdentity();if(!live())return;
  if(!before){clearServer();return;}
  if(!same(before,serverIdentity)){
   serverIdentity=before;
   if(localPresent)emit({...scope,remoteRows:[],remoteStatus:"unavailable"});
   else emit({status:"unavailable",rows:[],editable:false});
  }
  const {data,count,error}=await supabase.from("parcel_predictions" as any).select("*",{count:"exact"}).order("id");
  const after=await getIdentity();if(!live())return;
  readLocal(); // an explicit/local writer may have appeared during GET
  if(!same(before,after)){clearServer();return;}
  if(error||!Array.isArray(data)||!Number.isSafeInteger(count)||count!==data.length){
   if(localPresent)emit({...scope,remoteRows:[],remoteStatus:"partial"});else emit({...scope,status:"partial-server",editable:false});return;
  }
  const rows=data.map(mapFromDb);
  if(!uniqueValid(rows)){
   if(localPresent)emit({...scope,remoteRows:[],remoteStatus:"partial"});else emit({...scope,status:"partial-server",editable:false});return;
  }
  if(localPresent){
   // Distinct read-only server observation; never changes the legacy editor's rows.
   emit({...scope,remoteRows:rows,remoteStatus:"complete"});return;
  }
  if(rows.length===0&&scope.rows.length>0){
   // Empty reply is not authority to discard a prior in-memory observation.
   emit({...scope,status:"partial-server",editable:false});return;
  }
  emit({status:rows.length?"server-records":"empty-server",rows,editable:true});
 }catch{if(live()){readLocal();clearServer();}}
}
export function usePredictionSnapshot(parcelId?:string):Scope{
 const [,tick]=useState(0);
 useEffect(()=>{
  const listener=()=>tick(v=>v+1);listeners.add(listener);
  const refresh=()=>{if(listeners.size)void fetchPredictionSnapshot();};
  const visible=()=>{if(document.visibilityState==="visible")refresh();};
  let authSub:{unsubscribe:()=>void}|undefined,channel:any;
  if(!IS_ISOLATED_TEST_MODE){
   authSub=supabase.auth.onAuthStateChange(()=>{clearServer();setTimeout(refresh,0)}).data.subscription;
   channel=supabase.channel("realtime-parcel-predictions")
    .on("postgres_changes" as never,{event:"*",schema:"public",table:"parcel_predictions"} as never,refresh).subscribe();
  }
  refresh();window.addEventListener("visibilitychange",visible);window.addEventListener("online",refresh);
  const onStorage=(event:StorageEvent)=>{if(event.key===KEY||event.key===null){readLocal();clearServer();}};
  window.addEventListener("storage",onStorage);
  return()=>{listeners.delete(listener);window.removeEventListener("visibilitychange",visible);window.removeEventListener("online",refresh);window.removeEventListener("storage",onStorage);authSub?.unsubscribe();if(channel)void supabase.removeChannel(channel);if(!listeners.size)clearServer();};
 },[]);
 return {...scope,rows:parcelId?scope.rows.filter(p=>p.parcelId===parcelId):scope.rows,remoteRows:scope.remoteRows?.filter(p=>!parcelId||p.parcelId===parcelId)};
}
export function usePredictions(parcelId?:string):ParcelPrediction[]{return usePredictionSnapshot(parcelId).rows;}

// Same old explicit-key path and outbox operation, not a new ownership/permission model.
// Valid historical local edits remain possible after reload. Malformed or externally
// changed state is refused rather than overwrite original raw. Server-only edit requires
// the same observed session; local historical path remains as before.
async function explicitUpsert(batch:Omit<ParcelPrediction,"id">[]):Promise<boolean>{
 if(!scope.editable||localInvalid||!batch.length)return false;
 const gen=generation;
 try{
  if(!localPresent){
   const current=await getIdentity();if(gen!==generation||!same(current,serverIdentity)||!scope.editable)return false;
  }
  const raw=localStorage.getItem(KEY);
  if(raw!==lastRaw){readLocal();return false;}
  const items=batch.map(pred=>({...pred,id:`${pred.parcelId}-${pred.lineNumber}-${pred.treeNumber}`}));
  if(!uniqueValid(items))return false;
  // Do not copy unrelated session records into the actorless legacy cache.
  // Only explicitly edited identities become local drafts; existing raw local
  // rows are preserved wholesale. The server observation remains ephemeral.
  const observed=scope.rows;
  const wasLocal=localPresent;
  const localBase=wasLocal?scope.rows:[];
  const byId=new Map(localBase.map(p=>[p.id,p]));
  for(const item of items)byId.set(item.id,{...byId.get(item.id),...item});
  const next=[...byId.values()];
  const nextRaw=JSON.stringify(next);
  // Only deliberate user invocation persists; no normal read calls this.
  localStorage.setItem(KEY,nextRaw);lastRaw=nextRaw;localPresent=true;localInvalid=false;
  emit({status:"local-history",rows:next,editable:true,remoteRows:scope.remoteRows??(!wasLocal?observed:undefined),remoteStatus:scope.remoteStatus??(!wasLocal?"complete":undefined)});
  for(const item of items)await enqueueOp({op:"prediction.upsert",table:"parcel_predictions",client_id:item.id,payload:mapToDb(item)});
  return true;
 }catch{return false;} // original raw/explicit draft not cleared on failure
}
export function usePredictionActions(){
 const upsertPrediction=useCallback((pred:Omit<ParcelPrediction,"id">)=>explicitUpsert([pred]),[]);
 const upsertPredictionsBatch=useCallback((batch:Omit<ParcelPrediction,"id">[])=>explicitUpsert(batch),[]);
 return {upsertPrediction,upsertPredictionsBatch};
}
