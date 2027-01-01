// @vitest-environment jsdom
import React from "react";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {act,cleanup,fireEvent,render,renderHook,screen} from "@testing-library/react";
const key="doula_frigo_negoce_state_v1",flag="doula_seed_frigo_achats_2026";
const entry={id:"qa-existing",campaign:"2026",date:"2026-03-01",fermierFournisseur:"FICTIVE",chambre:"grande" as const,roomCode:"G1" as const,nbCajous:2,poidsNetKg:10,poidsNetArrondiKg:10,prixAchatKg:5,totalPayementDA:50};
const empty={entries:[],chargesByCampaign:{},exits:[],roomMeta:{},roomGrids:{}};
beforeEach(()=>{vi.restoreAllMocks();vi.resetModules();localStorage.clear()});
afterEach(()=>{cleanup();vi.restoreAllMocks()});
describe("Lot 5 chambre froide : consultation sans seed ni charge inventée",()=>{
 it("fresh import and mount do not write any storage or resurrect historical entries",async()=>{
   const spy=vi.spyOn(Storage.prototype,"setItem"),remove=vi.spyOn(Storage.prototype,"removeItem");
   const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());
   expect(result.current.entries).toEqual([]);expect(result.current.chargesByCampaign).toEqual({});expect(localStorage.getItem(key)).toBeNull();expect(localStorage.getItem(flag)).toBeNull();expect(spy).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();
   expect(s.getChargesForCampaign({}, "2026")).toEqual({});expect(s.hasCompleteInstallationCharges({},"2026",["2026"])).toBe(false);
 });
 it("existing raw state/modified explicit amounts unchanged even without seed flag",async()=>{
   const raw=JSON.stringify({...empty,entries:[entry],chargesByCampaign:{"2026":{cajousDA:17}},roomMeta:{G1:{temperatureC:4}}});
   localStorage.setItem(key,raw);const spy=vi.spyOn(Storage.prototype,"setItem");
   const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());
   expect(result.current.entries).toEqual([entry]);expect(result.current.chargesByCampaign["2026"]).toEqual({cajousDA:17});expect(localStorage.getItem(key)).toBe(raw);expect(localStorage.getItem(flag)).toBeNull();expect(spy).not.toHaveBeenCalled();
 });
 it("empty persisted store with old seed flag remains empty, no flag write or deletion",async()=>{
   const raw=JSON.stringify(empty);localStorage.setItem(key,raw);localStorage.setItem(flag,"1");const spy=vi.spyOn(Storage.prototype,"setItem");
   const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());
   expect(result.current.entries).toEqual([]);expect(localStorage.getItem(key)).toBe(raw);expect(localStorage.getItem(flag)).toBe("1");expect(spy).not.toHaveBeenCalled();
 });
 it("explicit update saves only typed field, no 2026 fallback or other synthetic zeros; explicit zero accepted",async()=>{
   const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());const spy=vi.spyOn(Storage.prototype,"setItem");
   act(()=>result.current.updateCharges("2026",{cajousDA:11}));expect(result.current.chargesByCampaign).toEqual({"2026":{cajousDA:11}});
   act(()=>result.current.updateCharges("2026",{transportFermeDA:0}));expect(result.current.chargesByCampaign).toEqual({"2026":{cajousDA:11,transportFermeDA:0}});
   const count=spy.mock.calls.length;act(()=>result.current.updateCharges("all",{autresDA:99}));act(()=>result.current.updateCharges("2026",{autresDA:NaN}));
   expect(spy.mock.calls.length).toBe(count);expect(JSON.parse(localStorage.getItem(key)!).chargesByCampaign).toEqual({"2026":{cajousDA:11,transportFermeDA:0}});
 });
 it("explicit add is still persisted once, only the new fictive record",async()=>{
   const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());const spy=vi.spyOn(Storage.prototype,"setItem");
   const {id,...r}=entry;act(()=>result.current.addEntry(r));expect(result.current.entries).toHaveLength(1);expect(result.current.entries[0]).toMatchObject(r);
   expect(spy).toHaveBeenCalledTimes(1);expect(localStorage.getItem(flag)).toBeNull();
 });
 it("partial charges no total qualification; completed explicit zero fields remain valid; all requires each observed campaign",async()=>{
   const s=await import("@/lib/frigo-negoce-store");const full={cajousDA:2,mainOeuvreTracteurEmballageDA:0,transportFermeDA:3,autresDA:0,fraisFrigoElectriciteGardiennageDA:0};
   expect(s.getChargesForCampaign({"2026":{cajousDA:2}},"2026")).toEqual({cajousDA:2});
   expect(s.hasCompleteInstallationCharges({"2026":full},"2026",["2026"])).toBe(true);
   expect(s.hasCompleteInstallationCharges({"2026":full},"all",["2026","2027"])).toBe(false);
   expect(s.getChargesForCampaign({"2026":{cajousDA:2},"2027":{transportFermeDA:3}},"all")).toEqual({cajousDA:2,transportFermeDA:3});
 });
 it("Froid UI on fresh profile clearly has no recorded charges and no writes",async()=>{
   const spy=vi.spyOn(Storage.prototype,"setItem");const {ChambreFroideNegoceSection}=await import("@/components/rendement/ChambreFroideNegoceSection");
   render(<ChambreFroideNegoceSection selectedCampaign="2026" isAr={false}/>);
   expect(screen.getAllByText(/Charges non renseignées \/ incomplètes/).length).toBeGreaterThan(0);
   expect(screen.queryByText(/Seuil min\s*:\s*0,00/i)).toBeNull();expect(spy).not.toHaveBeenCalled();expect(localStorage.getItem(flag)).toBeNull();
 });
 it("complete recorded fixture keeps exact threshold, no rewrite on Froid UI mount",async()=>{
   const full={cajousDA:20,mainOeuvreTracteurEmballageDA:10,transportFermeDA:10,autresDA:5,fraisFrigoElectriciteGardiennageDA:5};
   const raw=JSON.stringify({...empty,entries:[entry],chargesByCampaign:{"2026":full}});
   localStorage.setItem(key,raw);const spy=vi.spyOn(Storage.prototype,"setItem");
   const {ChambreFroideNegoceSection}=await import("@/components/rendement/ChambreFroideNegoceSection");
   render(<ChambreFroideNegoceSection selectedCampaign="2026" isAr={false}/>);
   expect(screen.getByText(/Seuil min\s*:\s*10,00/i)).toBeDefined();expect(screen.queryByText(/Charges non renseignées \/ incomplètes/)).toBeNull();
   expect(localStorage.getItem(key)).toBe(raw);expect(spy).not.toHaveBeenCalled();
 });
 it("corrupt storage not overwritten by read/import (repair requires separate assistance)",async()=>{
   const raw="{damaged:";localStorage.setItem(key,raw);const spy=vi.spyOn(Storage.prototype,"setItem");
   const s=await import("@/lib/frigo-negoce-store");renderHook(()=>s.useFrigoNegoceStore());
   expect(localStorage.getItem(key)).toBe(raw);expect(spy).not.toHaveBeenCalled();
 });

});

const exit={id:"qa-exit",sourceEntryId:entry.id,campaign:"2026",date:"2026-03-02",chambre:"grande" as const,roomCode:"G1" as const,destination:"direct" as const,clientOuMandataire:"FICTIVE",nbCajousSortis:1,poidsSortiKg:5,prixVenteKg:7,montantBrutDA:35,deductionsDA:0,montantNetDA:35,paymentStatus:"paye" as const};
describe("Lot 5 V2 recovery barrier",()=>{
  it.each(["{damaged:", "", JSON.stringify({...empty,entries:"legacy..."}), JSON.stringify({...empty,entries:[null]}), JSON.stringify({...empty,exits:[{}]}), JSON.stringify({...empty,chargesByCampaign:[]}), JSON.stringify({...empty,roomMeta:"unknown"}), JSON.stringify({...empty,roomGrids:{G1:{bad:null}}})])("blocks every mutation for an unreadable or malformed snapshot %s",async raw=>{
    localStorage.setItem(key,raw);const spy=vi.spyOn(Storage.prototype,"setItem"),remove=vi.spyOn(Storage.prototype,"removeItem");
    const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());
    expect(result.current.needsRecovery).toBe(true);
    act(()=>{
      const m=result.current;
      m.addEntry(entry);m.updateEntry(entry.id,{poidsNetKg:11});m.removeEntry(entry.id);
      m.updateCharges("2026",{cajousDA:9});m.updateCharges("all",{cajousDA:10});
      m.addExit(exit);m.removeExit(exit.id);m.updateRoomMeta("G1",{temperatureC:3});
      m.updateRoomStackCells("G1",{"0_0":{height:1,color:"rouge"}});m.resetRoomGrid("G1");
    });
    expect(result.current.needsRecovery).toBe(true);
    expect(spy).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe(raw);
  });
  it.each([false,true])("recovery UI shows only unqualified data, not empty totals or edit controls (Arabic=%s)",async isAr=>{
    localStorage.setItem(key,"{damaged:");const spy=vi.spyOn(Storage.prototype,"setItem");
    const {ChambreFroideNegoceSection}=await import("@/components/rendement/ChambreFroideNegoceSection");
    render(<ChambreFroideNegoceSection selectedCampaign="2026" isAr={isAr}/>);
    expect(screen.getByRole("alert").textContent).toContain(isAr?"المخزون والتكاليف غير مؤكدة":"Stock et coûts non qualifiés");
    expect(screen.queryAllByRole("button")).toHaveLength(0);expect(screen.queryAllByRole("spinbutton")).toHaveLength(0);expect(spy).not.toHaveBeenCalled();
  });
  it("valid existing fields and unknown extensions survive explicit edits, removals and additions",async()=>{
    const raw=JSON.stringify({...empty,extensions:{origin:"fixture"},entries:[{...entry,extension:"retained"}],exits:[{...exit,extension:"retained"}],chargesByCampaign:{"2026":{cajousDA:0,extension:"retained"}},roomMeta:{G1:{temperatureC:2,humidityPct:90,extension:"retained"}},roomGrids:{G1:{"0_0":{height:2,color:"rouge",extension:"retained"}}}});
    localStorage.setItem(key,raw);const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());const spy=vi.spyOn(Storage.prototype,"setItem");
    expect(result.current.needsRecovery).toBe(false);
    act(()=>{const m=result.current;expect(m.updateEntry(entry.id,{poidsNetKg:11})).toBe(false);expect(m.updateEntry(entry.id,{notes:"FICTIVE note"})).toBe(true);m.updateCharges("2026",{transportFermeDA:0});m.updateRoomMeta("G1",{temperatureC:3});m.updateRoomStackCells("G1",{"0_0":{height:1,color:"rouge"}});m.addEntry(entry);expect(m.addExit(exit)).toBe(true)});
    expect(spy).toHaveBeenCalledTimes(6);
    const p=JSON.parse(localStorage.getItem(key)!);
    expect(p.extensions).toEqual({origin:"fixture"});expect(p.entries[0]).toMatchObject({poidsNetKg:10,notes:"FICTIVE note",extension:"retained"});
    expect(p.exits.find((x:any)=>x.id===exit.id)).toMatchObject({extension:"retained"});
    expect(p.chargesByCampaign["2026"]).toEqual({cajousDA:0,extension:"retained",transportFermeDA:0});
    expect(p.roomMeta.G1).toMatchObject({temperatureC:3,extension:"retained",humidityPct:90});
    expect(p.roomGrids.G1["0_0"]).toMatchObject({height:1,extension:"retained"});
    act(()=>{expect(result.current.removeEntry(result.current.entries[1].id)).toBe(true);expect(result.current.removeExit(result.current.exits[0].id)).toBe(false);result.current.resetRoomGrid("G1")});
    expect(result.current.needsRecovery).toBe(false);expect(result.current.entries).toHaveLength(1);expect(result.current.exits).toHaveLength(2);
    expect(JSON.parse(localStorage.getItem(key)!).extensions).toEqual({origin:"fixture"});
  });
  it("refuses stale snapshot overwrite when another writer changed raw before action",async()=>{
    localStorage.setItem(key,JSON.stringify(empty));const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());
    const raw=JSON.stringify({...empty,entries:[entry],extension:"other writer"});
    localStorage.setItem(key,raw);const spy=vi.spyOn(Storage.prototype,"setItem");
    act(()=>result.current.updateCharges("2026",{cajousDA:99}));
    expect(result.current.needsRecovery).toBe(true);expect(spy).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBe(raw);
  });
});

describe("Lot 5 V3 confirmed local write and unsaved draft",()=>{
  const inputFor = (label:RegExp) => screen.getByText(label).parentElement!.querySelector("input")!;
  async function ui(){
    const {toast}=await import("sonner");
    const success=vi.spyOn(toast,"success"),error=vi.spyOn(toast,"error");
    const {ChambreFroideNegoceSection}=await import("@/components/rendement/ChambreFroideNegoceSection");
    render(<ChambreFroideNegoceSection selectedCampaign="2026" isAr={false}/>);
    return {success,error};
  }
  it("failed quota write returns false and preserves existing data, no further writes",async()=>{
    const raw=JSON.stringify({...empty,entries:[entry]});localStorage.setItem(key,raw);
    const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());
    const spy=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("quota","QuotaExceededError")});
    act(()=>{expect(result.current.addExit(exit)).toBe(false);expect(result.current.updateCharges("2026",{cajousDA:9})).toBe(false)});
    expect(result.current.needsRecovery).toBe(true);expect(result.current.exits).toEqual([]);expect(result.current.entries).toEqual([entry]);expect(localStorage.getItem(key)).toBe(raw);expect(spy).toHaveBeenCalledTimes(1);
  });
  it("new purchase quota error shows copyable unsaved original draft with no success toast",async()=>{
    const raw=JSON.stringify(empty);localStorage.setItem(key,raw);
    const {success,error}=await ui();
    fireEvent.click(screen.getByRole("button",{name:/Nouvel achat frigo/}));
    fireEvent.change(inputFor(/^Fermier \/ Fournisseur$/),{target:{value:"QA-DRAFT"}});
    fireEvent.change(inputFor(/^Poids Net pesé/),{target:{value:"10"}});
    fireEvent.change(inputFor(/^Prix d'achat/),{target:{value:"4"}});
    fireEvent.change(screen.getByText(/^Chambre froide$/).parentElement!.querySelector("select")!,{target:{value:"G1"}});
    fireEvent.change(inputFor(/^Date$/),{target:{value:"2026-03-02"}});
    fireEvent.change(inputFor(/^Nb Cajous \(caisses\)$/),{target:{value:"2"}});
    fireEvent.change(inputFor(/^Poids Net Arrondi/),{target:{value:"10"}});
    fireEvent.change(inputFor(/^Total payé déclaré/),{target:{value:"40"}});
    const spy=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("quota","QuotaExceededError")});
    fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));
    expect(success).not.toHaveBeenCalled();expect(error).toHaveBeenCalled();expect(spy).toHaveBeenCalledTimes(1);
    const draft=JSON.parse((screen.getByLabelText(/Brouillon non enregistré/) as HTMLTextAreaElement).value);
    expect(draft).toMatchObject({action:"addEntry",draft:{fermierFournisseur:"QA-DRAFT",poidsNetKg:"10",prixAchatKg:"4"}});
    expect(localStorage.getItem(key)).toBe(raw);
  });
  it("stale sale cannot claim success or remove stock and exposes original draft",async()=>{
    const raw=JSON.stringify({...empty,entries:[entry]});localStorage.setItem(key,raw);
    const {success,error}=await ui();
    fireEvent.click(screen.getByRole("button",{name:"Sortie / Vente depuis Chambre Froide"}));
    fireEvent.change(screen.getByLabelText(/Lot source/),{target:{value:entry.id}});
    fireEvent.change(inputFor(/^Date de sortie$/),{target:{value:"2026-03-02"}});
    fireEvent.change(inputFor(/^Commission \/ Frais/),{target:{value:"0"}});
    fireEvent.change(inputFor(/^Nb Cajous sortis$/),{target:{value:"1"}});
    fireEvent.change(inputFor(/^Poids sorti \(kg\)$/),{target:{value:"5"}});
    fireEvent.change(inputFor(/^Prix de vente/),{target:{value:"7"}});
    const other=JSON.stringify({...empty,entries:[{...entry,extension:"changed externally"}]});localStorage.setItem(key,other);
    const spy=vi.spyOn(Storage.prototype,"setItem");
    fireEvent.click(screen.getByRole("button",{name:"Valider la sortie"}));
    expect(success).not.toHaveBeenCalled();expect(error).toHaveBeenCalled();expect(spy).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBe(other);
    const draft=JSON.parse((screen.getByLabelText(/Brouillon non enregistré/) as HTMLTextAreaElement).value);
    expect(draft).toMatchObject({action:"addExit",draft:{poidsSortiKg:"5",prixVenteKg:"7"}});
  });
  it("successful sale persists once; stock projection decrements from same row, no secondary write",async()=>{
    localStorage.setItem(key,JSON.stringify({...empty,entries:[entry]}));const {success,error}=await ui();
    fireEvent.click(screen.getByRole("button",{name:"Sortie / Vente depuis Chambre Froide"}));
    fireEvent.change(screen.getByLabelText(/Lot source/),{target:{value:entry.id}});
    fireEvent.change(inputFor(/^Date de sortie$/),{target:{value:"2026-03-02"}});
    fireEvent.change(inputFor(/^Commission \/ Frais/),{target:{value:"0"}});
    fireEvent.change(inputFor(/^Nb Cajous sortis$/),{target:{value:"1"}});
    fireEvent.change(inputFor(/^Poids sorti \(kg\)$/),{target:{value:"5"}});
    fireEvent.change(inputFor(/^Prix de vente/),{target:{value:"7"}});
    const spy=vi.spyOn(Storage.prototype,"setItem");
    fireEvent.click(screen.getByRole("button",{name:"Valider la sortie"}));
    expect(success).toHaveBeenCalledTimes(1);expect(error).not.toHaveBeenCalled();expect(spy).toHaveBeenCalledTimes(1);
    const persisted=JSON.parse(localStorage.getItem(key)!);expect(persisted.entries).toEqual([entry]);expect(persisted.exits).toHaveLength(1);expect(persisted.exits[0]).toMatchObject({poidsSortiKg:5,nbCajousSortis:1,montantNetDA:35});
    expect(screen.queryByRole("button",{name:"Valider la sortie"})).toBeNull();
    expect(screen.getAllByText(/Restant : 1 c\. · 5 kg/).length).toBeGreaterThan(0);
  });
  it("failed charge edit preserves entered value and raw, never invents other charges",async()=>{
    const raw=JSON.stringify({...empty,chargesByCampaign:{"2026":{cajousDA:1}}});localStorage.setItem(key,raw);const {success,error}=await ui();
    const field=inputFor(/^Cajous \(caisses\) \(DA\)$/);
    const spy=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("quota","QuotaExceededError")});
    fireEvent.change(field,{target:{value:"0"}});
    expect(spy).toHaveBeenCalledTimes(1);expect(error).toHaveBeenCalled();expect(success).not.toHaveBeenCalled();expect(localStorage.getItem(key)).toBe(raw);
    expect(JSON.parse((screen.getByLabelText(/Brouillon non enregistré/) as HTMLTextAreaElement).value)).toMatchObject({action:"updateCharges",field:"cajousDA",value:"0"});
  });
});

describe("V3 explicit edit and delete results",()=>{
  it("quota failure on update keeps typed edit draft; existing purchase remains unchanged",async()=>{
    const raw=JSON.stringify({...empty,entries:[entry]});localStorage.setItem(key,raw);
    const {toast}=await import("sonner");const success=vi.spyOn(toast,"success"),error=vi.spyOn(toast,"error");
    const {ChambreFroideNegoceSection}=await import("@/components/rendement/ChambreFroideNegoceSection");
    render(<ChambreFroideNegoceSection selectedCampaign="2026" isAr={false}/>);
    fireEvent.click(screen.getByTitle("Modifier"));
    fireEvent.change(screen.getByText(/^Poids Net pesé/).parentElement!.querySelector("input")!,{target:{value:"12"}});
    fireEvent.change(screen.getByText(/^Total payé déclaré/).parentElement!.querySelector("input")!,{target:{value:"50"}});
    const spy=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("quota","QuotaExceededError")});
    fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));
    expect(success).not.toHaveBeenCalled();expect(error).toHaveBeenCalled();expect(spy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(key)).toBe(raw);
    expect(JSON.parse((screen.getByLabelText(/Brouillon non enregistré/) as HTMLTextAreaElement).value)).toMatchObject({action:"updateEntry",id:entry.id,draft:{poidsNetKg:"12"}});
  });
  it.each(["removeEntry","removeExit"] as const)("%s refuses deletion on quota or frozen physical exit, preserving persisted and in-memory rows",async action=>{
    const exits=action==="removeExit"?[exit]:[];
    const raw=JSON.stringify({...empty,entries:[entry],exits});localStorage.setItem(key,raw);
    const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());
    const spy=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("quota","QuotaExceededError")});
    act(()=>{expect(result.current[action](action==="removeEntry"?entry.id:exit.id)).toBe(false)});
    expect(spy).toHaveBeenCalledTimes(action==="removeEntry"?1:0);expect(result.current.needsRecovery).toBe(action==="removeEntry");expect(result.current.entries).toEqual([entry]);expect(result.current.exits).toEqual(exits);expect(localStorage.getItem(key)).toBe(raw);
  });
});

it.each([["Auto-remplir depuis lots","resetRoomGrid"],["Îlot Gauche (3 col.)","updateRoomStackCells"]])("no success toast when room action %s fails, preserve raw and attempted action",async (label,action)=>{
  const raw=JSON.stringify({...empty,entries:[entry],roomGrids:{G1:{"0_0":{height:2,color:"rouge"}}}});localStorage.setItem(key,raw);
  const {toast}=await import("sonner");const success=vi.spyOn(toast,"success"),error=vi.spyOn(toast,"error");
  const {ChambreFroideNegoceSection}=await import("@/components/rendement/ChambreFroideNegoceSection");
  render(<ChambreFroideNegoceSection selectedCampaign="2026" isAr={false}/>);
  const room=screen.getAllByRole("button",{name:/G1/}).find(b=>b.tagName==="BUTTON")!;
  fireEvent.click(room);
  const spy=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("quota","QuotaExceededError")});
  fireEvent.click(screen.getByRole("button",{name:label}));
  expect(success).not.toHaveBeenCalled();expect(error).toHaveBeenCalled();expect(spy).toHaveBeenCalledTimes(1);expect(localStorage.getItem(key)).toBe(raw);
  expect(JSON.parse((screen.getByLabelText(/Brouillon non enregistré/) as HTMLTextAreaElement).value)).toMatchObject({action,code:"G1"});
});

describe("Négoce V2 physical stock qualifications",()=>{
  it("rejects excess by either unit, ambiguous lot, missing date or price, and one-sided exhaustion",async()=>{
    const {guardFrigoExit}=await import("@/lib/frigo-negoce-exit-guard");
    const cases=[
      {nbCajousSortis:3}, {poidsSortiKg:11,montantBrutDA:77,montantNetDA:77},
      {sourceEntryId:""}, {date:"2026-02-30"}, {date:"2026-02-28"},
      {prixVenteKg:undefined}, {deductionsDA:undefined}, {nbCajousSortis:2}
    ];
    for(const patch of cases) expect(guardFrigoExit([entry],[],{...exit,...patch},"2026-12-31").ok).toBe(false);
    expect(guardFrigoExit([entry],[],exit,"2026-12-31")).toEqual({ok:true,remainingCrates:1,remainingKg:5});
    expect(guardFrigoExit([entry,entry],[],exit,"2026-12-31").ok).toBe(false);
  });
  it.each([["G2","2026"],["G1","2025"]] as const)("contradictory linked source blocks both actual and declared room/campaign (%s/%s)",async(roomCode,campaign)=>{
    const {guardFrigoExit,frigoEntryHasExitRisk}=await import("@/lib/frigo-negoce-exit-guard");
    const actual={...entry,id:"actual"};
    const declared={...entry,id:"declared",roomCode,campaign};
    const historical={...exit,id:"history",sourceEntryId:actual.id,roomCode,campaign};
    for(const candidate of [entry,declared]){
      const draft={...exit,sourceEntryId:candidate.id,roomCode:candidate.roomCode,campaign:candidate.campaign};
      expect(guardFrigoExit([entry,actual,declared],[historical],draft,"2026-12-31")).toEqual({ok:false,reason:"history"});
      expect(frigoEntryHasExitRisk(candidate,[entry,actual,declared],[historical])).toBe(true);
    }
  });
  it("strict purchase entry refuses missing provenance, invalid date/scope/units/amount and preserves explicit zero",async()=>{
    const {guardFrigoEntry}=await import("@/lib/frigo-negoce-exit-guard");
    for(const patch of [{campaign:"all"},{roomCode:undefined},{date:"2026-02-30"},{fermierFournisseur:""},{nbCajous:1.5},{poidsNetArrondiKg:undefined},{prixAchatKg:undefined},{totalPayementDA:undefined}]){
      expect(guardFrigoEntry({...entry,...patch},"2026-12-31").ok).toBe(false);
    }
    expect(guardFrigoEntry({...entry,prixAchatKg:0,totalPayementDA:0},"2026-12-31")).toEqual({ok:true});
  });
  it("store refuses overdraw even using captured stale callback; notes only on linked lot and frozen exit",async()=>{
    const raw=JSON.stringify({...empty,entries:[entry]});
    localStorage.setItem(key,raw);
    const s=await import("@/lib/frigo-negoce-store");const {result}=renderHook(()=>s.useFrigoNegoceStore());
    const spy=vi.spyOn(Storage.prototype,"setItem"),m=result.current;
    act(()=>{expect(m.addExit(exit)).toBe(true)});
    act(()=>{expect(m.addExit({...exit,poidsSortiKg:6,montantBrutDA:42,montantNetDA:42})).toBe(false);
      expect(m.updateEntry(entry.id,{...entry,poidsNetKg:20})).toBe(false);
      expect(m.removeEntry(entry.id)).toBe(false);
      expect(m.removeExit(result.current.exits[0].id)).toBe(false)});
    expect(spy).toHaveBeenCalledTimes(1);
    expect(result.current.entries).toEqual([entry]);expect(result.current.exits).toHaveLength(1);
    act(()=>{expect(m.updateEntry(entry.id,{notes:"FICTIVE administrative only"})).toBe(true)});
    expect(spy).toHaveBeenCalledTimes(2);
    expect(JSON.parse(localStorage.getItem(key)!).entries).toEqual([{...entry,notes:"FICTIVE administrative only"}]);
  });
});
