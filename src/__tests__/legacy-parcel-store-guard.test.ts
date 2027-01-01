import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({rows:[] as any[], treeRows:[] as any[], readRow:null as any, written:null as any, writes:[] as any[], lastEq:[] as [string,unknown][], upserts:0, insertions:0, error:false}));
vi.mock('react',()=>({useEffect:()=>{},useState:(x:unknown)=>[x,()=>{}],useCallback:(fn:unknown)=>fn,useMemo:(fn:()=>unknown)=>fn()}));
vi.mock('sonner',()=>({toast:{warning:vi.fn()}}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{auth:{getSession:async()=>({data:{session:{user:{id:'FICTIVE'}}}}),onAuthStateChange:vi.fn()},channel:()=>({on:()=>({subscribe:()=>({})})}),from:(table:string)=>{
 let mode='read',cols='',payload:unknown;const eqs:[string,unknown][]=[];
 const builder:any={select:(value:string)=>{cols=value;return builder},eq:(k:string,v:unknown)=>{eqs.push([k,v]);return builder},maybeSingle:async()=>{if(mode==='update'){h.writes.push({table,payload,eqs:[...eqs]});return {data:h.error?null:h.written,error:h.error?{}:null}}return {data:h.readRow,error:null}},single:async()=>({data:h.written,error:null}),update:(v:unknown)=>{mode='update';payload=v;return builder},upsert:()=>{h.upserts++;return Promise.resolve({data:null,error:null})},insert:()=>{h.insertions++;return builder},then:(f:(v:unknown)=>unknown)=>Promise.resolve({data:table==='trees'?h.treeRows:h.rows,error:null}).then(f)};
 return builder;
}}}));
let values:Map<string,string>;
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();values=new Map();h.rows=[];h.treeRows=[];h.readRow=null;h.written=null;h.writes=[];h.upserts=0;h.insertions=0;h.error=false;vi.stubGlobal('window',{addEventListener:vi.fn()});vi.stubGlobal('localStorage',{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const settle=async()=>{for(let i=0;i<25;i++)await Promise.resolve()};
describe('legacy : lecture des fiches sans réécriture',()=>{
 it('ne modifie pas une surface locale ou seed une table vide sur lecture',async()=>{
  values.set('doula-parcels',JSON.stringify({p1:{info:{surface:'2,16'}}}));
  const m=await import('@/lib/parcel-store');await m.fetchCloudParcels();
  expect(m.useParcels().find(x=>x.id==='p1')?.info.surface).toBe('2,16');expect(h.upserts).toBe(0);expect(h.insertions).toBe(0);expect(h.writes).toEqual([]);
 });
 it('garde une surface lue du cloud telle quelle, sans écriture',async()=>{
  h.rows=[{id:'p1',name:'FICTIVE P1',status:'sain',metadata:{info:{surface:'1,60'}},updated_at:'v1'}];
  const m=await import('@/lib/parcel-store');await m.fetchCloudParcels();expect(m.useParcels().find(x=>x.id==='p1')?.info.surface).toBe('1,60');expect(h.writes).toEqual([]);expect(h.upserts).toBe(0);
 });
 it('le pollinisateur connu est conservé en lecture ; conflit FALSE laissé intact',async()=>{
  const tree={vitality:'sain',problem:'aucun',pollinator:'G',heightCm:'1,2',trunkMm:'3,4',photos:[],notes:''};values.set('doula-trees',JSON.stringify({p1:{L5P25:tree}}));
  h.treeRows=[{parcel_id:'p1',l:5,p:25,vitality:'sain',pollinator:true,updated_at:'v1'}];
  const m=await import('@/lib/tree-store');await m.fetchCloudTrees();expect(m.getTree('p1','L5P25').pollinator).toBe('G');
  h.treeRows[0].pollinator=false;await m.fetchCloudTrees();expect(m.getTree('p1','L5P25').pollinator).toBe('G');expect(h.writes).toEqual([]);
 });
 it('une écriture localStorage refusée ne laisse pas une fiche fantôme en mémoire',async()=>{
  const m=await import('@/lib/tree-store');vi.stubGlobal('localStorage',{getItem:(k:string)=>values.get(k)??null,setItem:()=>{throw Error('quota fictif')}});
  expect(()=>m.useTreeActions().update('p1','L5P25',{vitality:'faible'})).toThrow('quota fictif');
  expect(m.useTrees('p1')['L5P25']).toBeUndefined();expect(h.upserts).toBe(0);
 });
});
