// @vitest-environment jsdom
import React from "react";
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import {cleanup,render,screen,fireEvent,waitFor} from "@testing-library/react";
const m=vi.hoisted(()=>({parcelType:"pommier",view:{status:"local-history",rows:[] as any[],editable:true,remoteRows:[] as any[],remoteStatus:"complete"},save:vi.fn(),batch:vi.fn(),refresh:vi.fn(),section:vi.fn(),error:vi.fn(),success:vi.fn()}));
vi.mock("@/lib/predictions-store",()=>({usePredictionSnapshot:()=>m.view,fetchPredictionSnapshot:m.refresh,usePredictionActions:()=>({upsertPrediction:m.save,upsertPredictionsBatch:m.batch})}));
vi.mock("@/lib/parcel-store",()=>({useParcel:()=>({name:"FICTIVE",id:"qa",type:m.parcelType,info:{nbLignes:"1",arbresLigne:"2",nbArbres:"2"}})}));
vi.mock("@/lib/sections-config-store",()=>({useSectionsConfig:()=>[],useSectionsConfigActions:()=>({updateSectionTreeCount:m.section})}));
vi.mock("@/components/modules/FruitScannerModal",()=>({FruitScannerModal:()=>null}));
vi.mock("sonner",()=>({toast:{error:m.error,success:m.success,info:vi.fn()}}));
import {PrevisionModule} from "@/components/modules/PrevisionModule";
const local={id:"qa-1-1",parcelId:"qa",lineNumber:1,treeNumber:1,isFruiting:true,estimatedQty:11,treeType:"golden"};
beforeEach(()=>{m.parcelType="pommier";m.view={status:"local-history",rows:[],editable:true,remoteRows:[],remoteStatus:"complete"};m.save.mockReset().mockResolvedValue(true);m.batch.mockReset().mockResolvedValue(true);m.error.mockClear();m.success.mockClear();localStorage.clear()});afterEach(()=>{cleanup();vi.restoreAllMocks()});
describe("Emergency UI historical legacy editor remains available",()=>{
 it("local history qualification warning, recorded row kept and normal edit allowed, no aggregate false zero",async()=>{
  m.view.rows=[local];m.view.remoteRows=[{...local,estimatedQty:99}];render(<PrevisionModule parcelId="qa" canEdit/>);
  expect(screen.getByRole("status").textContent).toContain("cache local historique non attribué");
  expect(screen.getAllByText("Non qualifié").length).toBeGreaterThanOrEqual(2);expect(screen.getByText(/Lecture serveur distincte/)).toBeTruthy();
  expect(screen.getByText(/quantité brute 99/)).toBeTruthy();
  const tree=screen.getByRole("button",{name:/A-1.*11.*unité/});expect((tree as HTMLButtonElement).disabled).toBe(false);
  fireEvent.pointerUp(tree);fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));
  await waitFor(()=>expect(m.save).toHaveBeenCalledTimes(1));
  expect(m.save.mock.calls[0][0]).toMatchObject({lineNumber:1,treeNumber:1,isFruiting:true,estimatedQty:11,treeType:"golden"});
  await waitFor(()=>expect(m.success).toHaveBeenCalled());
 });
 it("unknown cache never certifies zero and editor disabled to preserve damaged raw",()=>{
  m.view={status:"invalid-cache",rows:[],editable:false,remoteRows:[],remoteStatus:"unavailable"};
  render(<PrevisionModule parcelId="qa" canEdit/>);
  expect(screen.getByText(/cache historique illisible/)).toBeTruthy();expect(screen.getAllByText("Non qualifié").length).toBeGreaterThan(0);
  expect((screen.getByRole("button",{name:/A-1.*Non renseigné/}) as HTMLButtonElement).disabled).toBe(true);expect(m.save).not.toHaveBeenCalled();
 });
 it("explicit PDF exports only recorded historical rows, no remote mixing or fake totals/units",()=>{
  m.view.rows=[local];m.view.remoteRows=[{...local,estimatedQty:99}];const write=vi.fn();vi.spyOn(window,"open").mockReturnValue({document:{write,close:vi.fn()}} as any);
  render(<PrevisionModule parcelId="qa" canEdit/>);fireEvent.click(screen.getByRole("button",{name:/Exporter extrait PDF/}));
  expect(write).toHaveBeenCalledTimes(1);const html=write.mock.calls[0][0];
  expect(html).toContain("Cache local historique non attribué");expect(html).toContain("Total, rendement et répartition complète non calculés");expect(html).toContain("<td>11</td>");expect(html).not.toContain("<td>99</td>");expect(html).not.toContain("kg/arbre");
 });

 it("missing row requires explicit fruiting status and rejects blank, malformed and negative quantity; explicit zero accepted",async()=>{
  render(<PrevisionModule parcelId="qa" canEdit/>);
  fireEvent.pointerUp(screen.getByRole("button",{name:/A-1.*Non renseigné/}));
  const save=screen.getByRole("button",{name:"Enregistrer"});
  fireEvent.click(save);expect(m.save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("combobox",{name:"État fruité"}),{target:{value:"true"}});
  const qty=screen.getByRole("spinbutton");
  for(const value of ["","-1","abc"]){
    fireEvent.change(qty,{target:{value}});fireEvent.click(save);expect(m.save).not.toHaveBeenCalled();
  }
  fireEvent.change(qty,{target:{value:"0"}});fireEvent.click(save);
  await waitFor(()=>expect(m.save).toHaveBeenCalledTimes(1));
  expect(m.save.mock.calls[0][0]).toMatchObject({isFruiting:true,estimatedQty:0});
 });
 it("explicit nonfruiting creation allowed",async()=>{
  render(<PrevisionModule parcelId="qa" canEdit/>);
  fireEvent.pointerUp(screen.getByRole("button",{name:/A-1.*Non renseigné/}));
  fireEvent.change(screen.getByRole("combobox",{name:"État fruité"}),{target:{value:"false"}});
  fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));
  await waitFor(()=>expect(m.save).toHaveBeenCalledTimes(1));
  expect(m.save.mock.calls[0][0]).toMatchObject({isFruiting:false,estimatedQty:0});
 });
 it("long press on unknown tree chooses variety but requires full explicit form, never commits alone",async()=>{
  render(<PrevisionModule parcelId="qa" canEdit/>);
  const tree=screen.getByRole("button",{name:/A-1.*Non renseigné/});
  fireEvent.pointerDown(tree);await waitFor(()=>expect(screen.getByText(/Variété de l'arbre L1/)).toBeTruthy(),{timeout:1500});
  fireEvent.click(screen.getByRole("button",{name:/Golden Delicious/}));
  expect(m.save).not.toHaveBeenCalled();
  expect(screen.getByRole("combobox",{name:"État fruité"})).toHaveProperty("value","");
  fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));expect(m.save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("combobox",{name:"État fruité"}),{target:{value:"true"}});
  fireEvent.change(screen.getByRole("spinbutton"),{target:{value:"12.5"}});
  fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));await waitFor(()=>expect(m.save).toHaveBeenCalledTimes(1));
  expect(m.save.mock.calls[0][0]).toMatchObject({treeType:"golden",estimatedQty:12.5,isFruiting:true});
 });
 it("long press on existing tree changes variety while retaining exact observed status and quantity",async()=>{
  m.view.rows=[local];render(<PrevisionModule parcelId="qa" canEdit/>);
  fireEvent.pointerDown(screen.getByRole("button",{name:/A-1.*11.*unité/}));
  await waitFor(()=>expect(screen.getByText(/Variété de l'arbre L1/)).toBeTruthy(),{timeout:1500});
  fireEvent.click(screen.getByRole("button",{name:/Granny Smith/}));
  await waitFor(()=>expect(m.save).toHaveBeenCalledTimes(1));
  expect(m.save.mock.calls[0][0]).toMatchObject({treeType:"granny",estimatedQty:11,isFruiting:true});
 });

 it("batch newly marked fruiting requires explicit quantity, no default measurement or blank-to-zero",async()=>{
  render(<PrevisionModule parcelId="qa" canEdit/>);
  fireEvent.click(screen.getByRole("button",{name:/Actions rapides/}));
  const input=screen.getByRole("spinbutton");
  expect(input).toHaveProperty("value","");
  fireEvent.click(screen.getByRole("button",{name:/Tout Fruité/}));expect(m.batch).not.toHaveBeenCalled();
  fireEvent.change(input,{target:{value:"-1"}});fireEvent.click(screen.getByRole("button",{name:/Appliquer Qté/}));expect(m.batch).not.toHaveBeenCalled();
  fireEvent.change(input,{target:{value:"12"}});fireEvent.click(screen.getByRole("button",{name:/Tout Fruité/}));
  await waitFor(()=>expect(m.batch).toHaveBeenCalledTimes(1));
  expect(m.batch.mock.calls[0][0]).toHaveLength(2);
  expect(m.batch.mock.calls[0][0].every((p:any)=>p.isFruiting&&p.estimatedQty===12)).toBe(true);
 });

 it.each(["nectarine","olivier"])("missing %s variety stays unknown rather than Gala",async type=>{
  m.parcelType=type;render(<PrevisionModule parcelId="qa" canEdit/>);
  fireEvent.pointerUp(screen.getByRole("button",{name:/A-1.*Non renseigné/}));
  fireEvent.change(screen.getByRole("combobox",{name:"État fruité"}),{target:{value:"true"}});
  fireEvent.change(screen.getByRole("spinbutton"),{target:{value:"5"}});
  fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));await waitFor(()=>expect(m.save).toHaveBeenCalledTimes(1));
  expect(m.save.mock.calls[0][0].treeType).toBeUndefined();
 });
 it("unknown apple variety stays unknown and scanner disabled until explicitly chosen",async()=>{
  render(<PrevisionModule parcelId="qa" canEdit/>);
  fireEvent.pointerUp(screen.getByRole("button",{name:/A-1.*Non renseigné/}));
  expect(screen.getByRole("combobox",{name:"Variété de l’arbre"})).toHaveProperty("value","");
  expect(screen.getByRole("button",{name:/Compteur Intelligent/})).toHaveProperty("disabled",true);
  fireEvent.change(screen.getByRole("combobox",{name:"État fruité"}),{target:{value:"false"}});
  fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));await waitFor(()=>expect(m.save).toHaveBeenCalledTimes(1));
  expect(m.save.mock.calls[0][0].treeType).toBeUndefined();
 });
 it("batch preserves known or unknown variety per tree without inventing Gala",async()=>{
  m.view.rows=[local,{...local,id:"qa-1-2",treeNumber:2,treeType:undefined}];render(<PrevisionModule parcelId="qa" canEdit/>);
  fireEvent.click(screen.getByRole("button",{name:/Actions rapides/}));
  fireEvent.change(screen.getByRole("spinbutton"),{target:{value:"12"}});
  fireEvent.click(screen.getByRole("button",{name:/Tout Fruité/}));
  await waitFor(()=>expect(m.batch).toHaveBeenCalledTimes(1));
  const rows=m.batch.mock.calls[0][0];expect(rows[0].treeType).toBe("golden");expect(rows[1].treeType).toBeUndefined();
 });
 it("unsupported recorded variety remains unchanged and not relabeled Gala",async()=>{
  m.view.rows=[{...local,treeType:"FICTIVE_OTHER"}];render(<PrevisionModule parcelId="qa" canEdit/>);
  const tree=screen.getByRole("button",{name:/A-1.*11.*unité/});expect(tree.textContent).not.toContain("Gala");
  fireEvent.pointerUp(tree);
  expect(screen.getByRole("combobox",{name:"Variété de l’arbre"})).toHaveProperty("value","FICTIVE_OTHER");
  fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));await waitFor(()=>expect(m.save).toHaveBeenCalledTimes(1));
  expect(m.save.mock.calls[0][0].treeType).toBe("FICTIVE_OTHER");
 });
});
