// @vitest-environment jsdom
import React from "react";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {cleanup,render,screen,within} from "@testing-library/react";
const h=vi.hoisted(()=>({records:[] as any[],lang:"fr",parcels:[] as any[],add:vi.fn()}));
vi.mock("@/lib/display-role",()=>({useDisplayRole:()=> "admin"}));
vi.mock("@/lib/modules-store",()=>({useAllModuleRecords:(m:string)=>m==="recolte"?h.records:[],useModuleActions:()=>({add:h.add})}));
vi.mock("@/lib/parcel-store",()=>({useParcels:()=>h.parcels}));
vi.mock("@/lib/suppliers-store",()=>({useSuppliers:()=>[]}));
vi.mock("@/lib/products-store",()=>({useProducts:()=>[]}));
vi.mock("@/lib/i18n",()=>({useTranslation:()=>({lang:h.lang})}));
vi.mock("@/components/rendement/ChambreFroideNegoceSection",()=>({ChambreFroideNegoceSection:()=>null}));
vi.mock("sonner",()=>({toast:{error:vi.fn(),success:vi.fn()}}));
import RendementPage from "@/pages/Rendement";
const record={id:"qa-h",parcelId:"p1",createdAt:1,date:"2026-11-20",triturationDate:"2026-11-20",recordType:"olive_harvest",recordMode:"olivier",destination:"mixte",weightKg:100,rawOliveSoldKg:20,rawOlivePricePerKg:2,rawOliveRevenue:40,totalVente:40,olivesTrituredKg:80,oilObtainedL:15,millFeeLiters:1,millFeeType:"nature_liters",millFeeValue:1,netOilRecoveredL:14,cuveInoxL:8,bidons5LCount:1,bouteilles1LCount:1,totalCharges:12};
const sale={id:"qa-s",parcelId:"p1",createdAt:3,date:"2026-11-22",recordType:"olive_sale",oilFormat:"bidon_5l",saleQty:1,saleLiters:5,unitPriceDA:25,totalVente:25,paymentStatus:"paye"};
const olive=()=>screen.getByRole("heading",{name:h.lang==="ar"?/الزيتون \(P1/:/Oliviers/}).closest("div.rounded-2xl") as HTMLElement;
beforeEach(()=>{h.records=[];h.lang="fr";h.parcels=[];h.add.mockReset();localStorage.clear()});afterEach(cleanup);
describe("Rendement olive independent measured read-only block",()=>{
 it("valid mixed harvest sales and remaining cuve 8 soft package 1L shown separately, no complete profit",()=>{
  h.records=[record,sale];h.parcels=["p1","p2","p3","p4"].map(id=>({id,type:"olivier",info:{surface:"2",nbArbres:"10"}}));render(<RendementPage/>);
  const b=olive();
  expect(within(b).getByText(/100 kg olives → 14[,.]0 L/)).toBeDefined();
  expect(within(b).getByText("Cuve enregistrée").parentElement!.textContent).toMatch(/8[,.]0 L/);
  expect(within(b).getByText("Conditionné enregistré").parentElement!.textContent).toMatch(/1[,.]0 L/);
  expect(within(b).getByText(/Vente olives brutes documentée/).parentElement!.textContent).toMatch(/40/);
  expect(within(b).getByText(/Vente huile documentée/).parentElement!.textContent).toMatch(/25/);
  expect(within(b).getByText("Non calculable")).toBeDefined();expect(within(b).getByText(/Net : Incomplet/)).toBeDefined();
  expect(within(b).getByText(/Rendement olives enregistré/)).toBeDefined();
 });
 it.each(["fr","ar"])("unknown history/land not silently displayed as zero or default and no write (%s)",lang=>{
  h.lang=lang;h.records=[{...record,netOilRecoveredL:undefined}];const raw=JSON.stringify(h.records);const spy=vi.spyOn(Storage.prototype,"setItem");render(<RendementPage/>);
  const b=olive();expect(within(b).getAllByText(lang==="fr"?/Huile et stock non qualifiés/:/زيت ومخزون غير مؤكد/).length).toBeGreaterThan(1);
  expect(within(b).getByText(lang==="fr"?"Surface non qualifiée":"مساحة غير مؤكدة")).toBeDefined();expect(within(b).queryByText(/8[,.]0 ha/)).toBeNull();
  expect(h.add).not.toHaveBeenCalled();expect(spy).not.toHaveBeenCalled();expect(JSON.stringify(h.records)).toBe(raw);spy.mockRestore();
 });
});
