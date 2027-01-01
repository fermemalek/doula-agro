// @vitest-environment jsdom
import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
const h=vi.hoisted(()=>({records:[] as any[],add:vi.fn(),update:vi.fn(),remove:vi.fn(),error:vi.fn(),success:vi.fn(),lang:'fr'}));
vi.mock('@/lib/modules-store',()=>({useModuleRecords:(id:string,mod:string)=>mod==='recolte'?h.records.filter(r=>r.parcelId===id):[],useAllModuleRecords:(mod:string)=>mod==='recolte'?h.records:[],useModuleActions:()=>({add:h.add,update:h.update,remove:h.remove})}));
vi.mock('@/lib/i18n',()=>({useTranslation:()=>({lang:h.lang})}));
vi.mock('sonner',()=>({toast:{error:h.error,success:h.success}}));
import {oliveAlgeriaToday} from "@/lib/olive-stock-qualification";
import {RecolteOlivier} from '@/components/modules/RecolteOlivier';
const today=oliveAlgeriaToday();
const harvest={id:"qa-h",createdAt:1,parcelId:"p1",date:today,triturationDate:today,recordType:"olive_harvest",recordMode:"olivier",destination:"mixte",weightKg:100,rawOliveSoldKg:20,olivesTrituredKg:80,oilObtainedL:15,millFeeLiters:1,millFeeType:"nature_liters",millFeeValue:1,netOilRecoveredL:14,cuveInoxL:8,bidons5LCount:1,bouteilles1LCount:1,qty:"100",unit:"Kg",price:"1",totalVente:20,totalCharges:1,rawOliveRevenue:20};
const sale={id:"qa-s",createdAt:2,parcelId:"p1",date:today,recordType:"olive_sale",recordMode:"olivier",oilFormat:"bidon_5l",saleQty:1,saleLiters:5,totalVente:20,unitPriceDA:20,paymentStatus:"paye",qty:"5",unit:"L",price:"4"};
const mount=(showForm=false)=>render(<RecolteOlivier parcelId="p1" canEdit showForm={showForm}/>);
beforeEach(()=>{h.records=[];h.lang='fr';h.add.mockReset();h.update.mockReset();h.remove.mockReset();h.error.mockReset();h.success.mockReset();localStorage.clear()});afterEach(cleanup);
function labelInput(label:RegExp){return screen.getByText(label,{selector:"label"}).parentElement!.querySelector("input")!;}
function labelSelect(label:RegExp){return screen.getByText(label,{selector:"label"}).parentElement!.querySelector("select")!;}
describe("UI olive stock: no unsafe output, no rewrite",()=>{
 it.each(["fr","ar"])("unknown historical row disables sales and packaging, no fake stock (%s)",lang=>{
  h.lang=lang;h.records=[{...harvest,netOilRecoveredL:undefined}];const raw=JSON.stringify(h.records);mount();
  expect(screen.getAllByText(lang==="fr"?/Stock non qualifié/:/مخزون غير مؤكد/).length).toBeGreaterThan(0);
  const pack=screen.getByRole("button",{name:lang==="fr"?/Soutirer \/ Conditionner/:/تعبئة من الخزان/}) as HTMLButtonElement;
  expect(pack.disabled).toBe(true);expect(h.add).not.toHaveBeenCalled();expect(h.update).not.toHaveBeenCalled();expect(JSON.stringify(h.records)).toBe(raw);
  fireEvent.click(screen.getByTitle(lang==="fr"?"Modifier":"تعديل"));expect(h.error).toHaveBeenCalled();expect(h.update).not.toHaveBeenCalled();
 });
 it("fractional packaged sale rejected; valid integer exact persists one operation",()=>{
  h.records=[harvest];mount();
  fireEvent.click(screen.getByRole("button",{name:/Nouvelle vente d'huile/}));
  fireEvent.change(screen.getByPlaceholderText("Quantité"),{target:{value:"0.5"}});
  fireEvent.change(screen.getByPlaceholderText("Prix / bidon 5L (DA)"),{target:{value:"20"}});
  fireEvent.click(screen.getByRole("button",{name:/Enregistrer la vente/}));
  expect(h.add).not.toHaveBeenCalled();expect(h.error).toHaveBeenCalled();
  fireEvent.change(screen.getByPlaceholderText("Quantité"),{target:{value:"1"}});
  fireEvent.click(screen.getByRole("button",{name:/Enregistrer la vente/}));
  expect(h.add).toHaveBeenCalledTimes(1);expect(h.add.mock.calls[0][2]).toMatchObject({oilFormat:"bidon_5l",saleQty:1,saleLiters:5});
 });
 it("packaging fraction and capacity overdraw refused; exact two-step explicit correct form succeeds",()=>{
  h.records=[harvest];mount();fireEvent.click(screen.getByRole("button",{name:/Soutirer \/ Conditionner/}));
  const b=screen.getByPlaceholderText("Nb Bidons 5 L");
  fireEvent.change(b,{target:{value:"1.5"}});fireEvent.click(screen.getByRole("button",{name:"Valider le soutirage"}));expect(h.add).not.toHaveBeenCalled();
  fireEvent.change(b,{target:{value:"2"}});fireEvent.click(screen.getByRole("button",{name:"Valider le soutirage"}));expect(h.add).not.toHaveBeenCalled();
  fireEvent.change(b,{target:{value:"1"}});fireEvent.click(screen.getByRole("button",{name:"Valider le soutirage"}));expect(h.add).toHaveBeenCalledTimes(1);expect(h.add.mock.calls[0][2]).toMatchObject({transferFromCuveL:5,addedBidons5L:1,addedBouteilles1L:0});
 });
 it("same sale edit permitted even with remaining count zero; removing source denied",()=>{
  h.records=[harvest,sale];mount();fireEvent.click(screen.getAllByTitle("Modifier")[1]);fireEvent.click(screen.getByRole("button",{name:/Enregistrer la vente/}));expect(h.update).toHaveBeenCalledTimes(1);expect(h.update.mock.calls[0][2]).toBe(sale.id);
  fireEvent.click(screen.getAllByTitle("Supprimer")[0]);expect(h.remove).not.toHaveBeenCalled();expect(h.error).toHaveBeenCalled();
 });
 it("harvest raw sale plus mill cannot exceed measured harvest; packaged volume cannot exceed actual net; correct measured values work",()=>{
  mount(true);
  fireEvent.change(labelInput(/^Poids récolté$/),{target:{value:"100"}});
  fireEvent.change(labelSelect(/^Destination$/),{target:{value:"mixte"}});
  fireEvent.change(labelInput(/^Olives vendues brutes/),{target:{value:"30"}});
  fireEvent.change(labelInput(/^Prix olives brutes/),{target:{value:"1"}});
  fireEvent.change(screen.getByPlaceholderText("Olives triturées (Kg)"),{target:{value:"80"}});
  fireEvent.change(labelInput(/^Quantité d'huile obtenue|^Huile obtenue/),{target:{value:"15"}});
  fireEvent.change(screen.getByPlaceholderText("DA"),{target:{value:"0"}});
  const save=screen.getByRole("button",{name:"Enregistrer la cueillette"});
  fireEvent.click(save);expect(h.add).not.toHaveBeenCalled();
  fireEvent.change(labelInput(/^Olives vendues brutes/),{target:{value:"20"}});
  fireEvent.change(labelInput(/^Bidons 5 L$/),{target:{value:"4"}});fireEvent.click(save);expect(h.add).not.toHaveBeenCalled();
  fireEvent.change(labelInput(/^Bidons 5 L$/),{target:{value:"1"}});fireEvent.click(save);
  expect(h.add).toHaveBeenCalledTimes(1);expect(h.add.mock.calls[0][2]).toMatchObject({weightKg:100,rawOliveSoldKg:20,olivesTrituredKg:80,netOilRecoveredL:15,cuveInoxL:10,bidons5LCount:1});expect(h.add.mock.calls[0][2].oilQuality).toBeUndefined();
 });
});
it("future actual mill date is preserved but no longer qualifies stock or opens historical edit",()=>{
 const tomorrow=new Date(today+"T12:00:00Z");tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
 const futureDate=tomorrow.toISOString().slice(0,10);
 h.records=[{...harvest,triturationDate:futureDate}];const raw=JSON.stringify(h.records);
 mount();expect(screen.getAllByText(/Stock non qualifié/).length).toBeGreaterThan(0);
 fireEvent.click(screen.getByTitle("Modifier"));
 expect(h.error).toHaveBeenCalled();expect(h.add).not.toHaveBeenCalled();expect(h.update).not.toHaveBeenCalled();expect(JSON.stringify(h.records)).toBe(raw);
});
describe("Financial provenance UI, separate from recorded stock",()=>{
 it("unscoped old costs are not auto assigned to current year, no writes on open",()=>{
  const raw=JSON.stringify({taille:"123",engrais:"456",engineer:"789"});localStorage.setItem("doula_olive_campaign_charges_v1",raw);
  const spy=vi.spyOn(Storage.prototype,"setItem");mount(true);
  expect(screen.getByText(/Charges historiques non affectées/)).toBeDefined();
  expect(labelInput(/Taille \(DA\)$/).value).toBe("");expect(labelInput(/Engrais & Intrants \(DA\)$/).value).toBe("");
  expect(labelInput(/Frais Ingénieur \(DA\)$/).value).toBe("");expect(spy).not.toHaveBeenCalled();expect(localStorage.getItem("doula_olive_campaign_charges_v1")).toBe(raw);spy.mockRestore();
 });
 it("unknown costs are shown as non-qualified, no fictitious 950 sale or complete cost",()=>{
  h.records=[harvest];mount();
  expect(screen.getAllByText(/Coût non qualifié/).length).toBeGreaterThan(0);
  expect(screen.getByText(/Prix non qualifié/)).toBeDefined();
  expect(h.add).not.toHaveBeenCalled();expect(h.update).not.toHaveBeenCalled();
 });
 it("explicit partial payment above actual sale rejected",()=>{
  h.records=[harvest];mount();fireEvent.click(screen.getByRole("button",{name:/Nouvelle vente d'huile/}));
  fireEvent.change(screen.getByPlaceholderText("Quantité"),{target:{value:"1"}});
  fireEvent.change(screen.getByPlaceholderText("Prix / bidon 5L (DA)"),{target:{value:"20"}});
  const status=screen.getByRole("option",{name:"Partiel"}).parentElement!;
  fireEvent.change(status,{target:{value:"partiel"}});
  fireEvent.change(screen.getByPlaceholderText("Montant encaissé (DA)"),{target:{value:"21"}});
  fireEvent.click(screen.getByRole("button",{name:"Enregistrer la vente"}));expect(h.add).not.toHaveBeenCalled();expect(h.error).toHaveBeenCalled();
  fireEvent.change(screen.getByPlaceholderText("Montant encaissé (DA)"),{target:{value:"12"}});
  fireEvent.click(screen.getByRole("button",{name:"Enregistrer la vente"}));expect(h.add).toHaveBeenCalledTimes(1);expect(h.add.mock.calls[0][2]).toMatchObject({paymentStatus:"partiel",paidAmountDA:12,totalVente:20});
 });
 it("packaging with blank cost persists actual stock movement without fabricated zero charge",()=>{
  h.records=[harvest];mount();fireEvent.click(screen.getByRole("button",{name:/Soutirer \/ Conditionner/}));
  fireEvent.change(screen.getByPlaceholderText("Nb Bidons 5 L"),{target:{value:"1"}});
  fireEvent.click(screen.getByRole("button",{name:"Valider le soutirage"}));expect(h.add).toHaveBeenCalledTimes(1);
  const payload=h.add.mock.calls[0][2];expect(payload.transferFromCuveL).toBe(5);expect(payload.totalCharges).toBeUndefined();expect(payload.packagingCostDA).toBeUndefined();
 });
});
describe("Financial V2 historical alias edits blocked",()=>{
 it.each([{total:1000},{total:1000,totalCharges:10}])("packaging stored legacy alias not replaced by visible 10 %j",saved=>{
  const pack={id:"qa-p",parcelId:"p1",date:today,createdAt:2,recordMode:"olivier",recordType:"olive_packaging",transferFromCuveL:5,addedBidons5L:1,addedBouteilles1L:0,packagingCostDA:10,qty:"5",unit:"L",price:"0",...saved};
  h.records=[harvest,pack];const raw=JSON.stringify(h.records);mount();
  fireEvent.click(screen.getAllByTitle("Modifier")[1]);fireEvent.click(screen.getByRole("button",{name:"Valider le soutirage"}));
  expect(h.update).not.toHaveBeenCalled();expect(h.error).toHaveBeenCalled();expect(JSON.stringify(h.records)).toBe(raw);
 });
 it("raw harvest conflicting sale aliases block rewrite even with individually valid stock fields",()=>{
  h.records=[{...harvest,totalVente:1000,rawOliveRevenue:20,millFeeDA:0,mainOeuvre:"0",transport:"0",sacsCaisses:"0",autres:"0",packagingCostDA:0,totalCharges:0,rawOlivePricePerKg:1}];
  const raw=JSON.stringify(h.records);mount(true);fireEvent.click(screen.getByTitle("Modifier"));
  fireEvent.click(screen.getByRole("button",{name:"Mettre à jour"}));expect(h.update).not.toHaveBeenCalled();expect(h.error).toHaveBeenCalled();expect(JSON.stringify(h.records)).toBe(raw);
  expect(screen.getByText(/Montants historiques de vente brute contradictoires/)).toBeDefined();
 });
});
