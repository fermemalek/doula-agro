// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const h=vi.hoisted(()=>({rows:[] as any[],remove:vi.fn(),removeReco:vi.fn(),cascade:vi.fn(),refresh:vi.fn(),from:vi.fn(),invalidateQueries:vi.fn()}));
vi.mock("@/components/ui/dialog",()=>({
  Dialog:({open,children}:{open:boolean;children:React.ReactNode})=>open?<section>{children}</section>:null,
  DialogContent:({children}:{children:React.ReactNode})=><div>{children}</div>,
  DialogHeader:({children}:{children:React.ReactNode})=><div>{children}</div>,
  DialogTitle:({children}:{children:React.ReactNode})=><h2>{children}</h2>,
  DialogDescription:({children}:{children:React.ReactNode})=><div>{children}</div>,
}));
vi.mock("@/lib/cloud/recommendations",()=>({useRecommendations:()=>({data:[]}),useRecommendationActions:()=>({remove:{mutateAsync:h.removeReco}})}));
vi.mock("@/lib/modules-store",()=>({useAllModuleRecords:()=>h.rows,useModuleActions:()=>({remove:h.remove}),removeModuleRecordsByRecoId:h.cascade,fetchCloudModules:h.refresh}));
vi.mock("@/lib/parcel-store",()=>({useParcels:()=>[{id:"P_TEST1",type:"pommier",name:"FICTIVE P1"},{id:"P_TEST2",type:"pommier",name:"FICTIVE P2"}]}));
vi.mock("@/lib/role",()=>({useRole:()=>({role:"admin"})}));
vi.mock("@/lib/i18n",()=>({useTranslation:()=>({lang:"fr",t:(k:string,f?:string)=>f??k})}));
vi.mock("@tanstack/react-query",()=>({useQuery:()=>({data:[]}),useQueryClient:()=>({invalidateQueries:h.invalidateQueries})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:h.from}}));
vi.mock("sonner",()=>({toast:{success:vi.fn(),error:vi.fn(),info:vi.fn()}}));
import { PhytoHistoryModal } from "@/components/ingenieur/PhytoHistoryModal";

const key="doula-modules", dismissed="doula_dismissed_phyto_history";
const fixture={
  P_TEST1:{phytosanitaire:[
    {id:"FICTIVE-1",date:"2026-01-01",status:"execute",products:[{name:"Luna"}]},
    {id:"FICTIVE-2",date:"2026-01-02",status:"execute",products:[{name:"Fluopyram"}]},
    {id:"FICTIVE-3",date:"2026-01-03",status:"execute",products:[{name:"OTHER FICTIVE"}]},
  ],irrigation:[{id:"FICTIVE-OTHER",note:"Luna mention unrelated"}]},
  P_TEST2:{phytosanitaire:[{id:"FICTIVE-4",date:"2026-01-04",status:"execute",note:"fluopyram mentioned",products:[{name:"FICTIVE unaffected"}]}]},
};
const raw=JSON.stringify(fixture,null,2);
const rows=Object.entries(fixture).flatMap(([parcelId,m])=>m.phytosanitaire.map(r=>({...r,parcelId})));
const modal=(open:boolean)=><PhytoHistoryModal open={open} onOpenChange={()=>{}}/>;
function noDML(){
  for(const fn of [h.remove,h.removeReco,h.cascade,h.refresh,h.from])expect(fn).not.toHaveBeenCalled();
}
beforeEach(()=>{
  vi.clearAllMocks();localStorage.clear();
  localStorage.setItem(key,raw);localStorage.setItem(dismissed,"[]");h.rows=rows;
});
afterEach(()=>{cleanup();vi.restoreAllMocks();localStorage.clear()});
describe("legacy PhytoHistoryModal: opening is non-destructive",()=>{
  it("closed mount, open, reopen preserve raw records, no invented marker and no DML",()=>{
    const write=vi.spyOn(Storage.prototype,"setItem");const remove=vi.spyOn(Storage.prototype,"removeItem");
    const view=render(modal(false));
    expect(localStorage.getItem(key)).toBe(raw);
    view.rerender(modal(true));
    expect(screen.getByText("Luna",{exact:true})).toBeTruthy();
    expect(screen.getByText("Fluopyram",{exact:true,selector:"div.text-primary > span"})).toBeTruthy();
    view.rerender(modal(false));view.rerender(modal(true));
    expect(localStorage.getItem(key)).toBe(raw);
    expect(localStorage.getItem(dismissed)).toBe("[]");
    expect(write).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();noDML();
  });
  it("declared historic dismissal keys remain exact; no resurrection of stored dismissal",()=>{
    const previous='["luna-orphan-deleted","FICTIVE-existing"]';localStorage.setItem(dismissed,previous);
    const write=vi.spyOn(Storage.prototype,"setItem");
    render(modal(true));expect(localStorage.getItem(key)).toBe(raw);
    expect(localStorage.getItem(dismissed)).toBe(previous);
    expect(screen.queryByText("Luna",{exact:true})).toBeNull();
    expect(write).not.toHaveBeenCalled();noDML();
  });
  it.each([null,"invalid raw { Luna"])("preserves absent/corrupt raw module cache: %s",(value)=>{
    if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);
    const write=vi.spyOn(Storage.prototype,"setItem");
    render(modal(true));expect(localStorage.getItem(key)).toBe(value);expect(write).not.toHaveBeenCalled();noDML();
  });
  it.each([null,"corrupt {","{}"])("does not invent a marker when dismissals absent or invalid: %s",(value)=>{
    if(value===null)localStorage.removeItem(dismissed);else localStorage.setItem(dismissed,value);
    const write=vi.spyOn(Storage.prototype,"setItem");
    render(modal(true));expect(localStorage.getItem(key)).toBe(raw);
    expect(localStorage.getItem(dismissed)).toBe(value);
    expect(screen.getByText("Luna",{exact:true})).toBeTruthy();
    expect(write).not.toHaveBeenCalled();noDML();
  });
});
