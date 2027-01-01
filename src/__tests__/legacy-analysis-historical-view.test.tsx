// @vitest-environment jsdom
import React from "react";
import { afterEach,beforeEach,describe,it,expect,vi } from "vitest";
import { cleanup,fireEvent,render,screen,within } from "@testing-library/react";
const m=vi.hoisted(()=>({sol:[] as unknown[],eau:[] as unknown[],add:vi.fn(),remove:vi.fn(),update:vi.fn()}));
vi.mock("@/lib/modules-store",()=>({useModuleRecords:(_parcel:string,mod:string)=>mod==="analyse-sol"?m.sol:m.eau,useModuleActions:()=>({add:m.add,remove:m.remove,update:m.update})}));
vi.mock("@/data/analyses",()=>({
 SOL_PAR_PARCELLE:{qa:{date:"02/03/2024",ph:"REFERENCE_FICTIVE",ce:"222"}},
 EAU_DEFAULT:{date:"03/04/2024",source:"REFERENCE_WATER_FICTIVE",ce:"333"},
 SOL_LABELS:{date:"Date d'analyse",ph:"pH (1/5)",ce:"CE (μS/cm)",tds:"TDS (g/l)",potassium:"Potassium (méq/100g)",notes:"Notes"},
 EAU_LABELS:{date:"Date d'analyse",source:"Source",ph:"pH (1/5) ISO-10390",ce:"CE (μS/cm) ISO-11265",tds:"TDS (ppm / mg/L)",sodium:"Sodium (mg/L)"}
}));
import {AnalyseModule} from "@/components/modules/AnalyseModule";
beforeEach(()=>{m.sol=[];m.eau=[];m.add.mockClear();m.remove.mockClear();m.update.mockClear()});
afterEach(()=>cleanup());
const archive=()=>screen.getByText(/Archive disponible/).parentElement!;
describe("Historical AnalyseModule display qualification, no business writes",()=>{
 it("explicit zero retained, absent remains unknown, invalid numeric raw preserved, invalid date not accepted",()=>{
  const r={id:"fict-1",date:"31/02/2024",ph:0,ce:"garbled",tds:"",extras:[{name:"raw_extra",value:0}],createdAt:123};
  m.sol=[r];const raw=JSON.stringify(m.sol);
  render(<AnalyseModule parcelId="qa" canEdit={false}/>);
  const a=within(archive());
  expect(a.getByText("Date non qualifiée : 31/02/2024")).toBeTruthy();
  expect(a.getAllByText("0")).toHaveLength(2);
  expect(a.getByText("garbled")).toBeTruthy();
  expect(a.getAllByText("Non renseigné").length).toBeGreaterThan(2);
  expect(a.getByText(/identité échantillon\/parcelle non vérifiée/)).toBeTruthy();
  expect(a.queryByText("CE (μS/cm)")).toBeNull();
  expect(JSON.stringify(m.sol)).toBe(raw);expect(m.add).not.toHaveBeenCalled();expect(m.remove).not.toHaveBeenCalled();
 });
 it("date is exact raw and no substitution from createdAt; ISO suffix not silently accepted",()=>{
  m.sol=[{id:"a",date:"2024-02-29",ph:"8,5"},{id:"b",date:"2024-02-29junk"},{id:"c",createdAt:1709251200000},{id:"d",date:123}];
  render(<AnalyseModule parcelId="qa" canEdit={false}/>);
  const a=within(archive());expect(a.getByText("Date saisie (nature à confirmer) : 2024-02-29")).toBeTruthy();
  expect(a.getByText("Date non qualifiée : 2024-02-29junk")).toBeTruthy();expect(a.getByText("Date non renseignée")).toBeTruthy();expect(a.getByText("Date non qualifiée : 123")).toBeTruthy();
 });
 it("water source text, units, linkage markers only declared, no well or parcel binding implied",()=>{
  m.eau=[{id:"fict",date:"29/02/2024",source:"SOURCE_FICTIVE",ce:0,ceUnit:"UNIT_FICTIVE",unitsConfirmed:true,linkedToParcel:true,method:"METHOD_FICTIVE",proofId:"FICTIVE_PRIVATE_REF",agroQualification:"VALIDE"}];
  render(<AnalyseModule parcelId="qa" canEdit={false}/>);
  fireEvent.click(screen.getByRole("button",{name:"Eau"}));
  const a=within(archive());expect(a.getByText("SOURCE_FICTIVE")).toBeTruthy();expect(a.getByText("UNIT_FICTIVE")).toBeTruthy();expect(a.getByText("METHOD_FICTIVE")).toBeTruthy();
  expect(a.getByText("Qualification déclarée (non vérifiée)")).toBeTruthy();expect(a.getByText("VALIDE")).toBeTruthy();expect(a.getByText("Référence présente, non vérifiée")).toBeTruthy();expect(a.queryByText("FICTIVE_PRIVATE_REF")).toBeNull();
  expect(a.getByText(/pas de liaison vérifiée à un puits ou parcelle/)).toBeTruthy();
  expect(a.queryByText("REFERENCE_WATER_FICTIVE")).toBeNull();expect(screen.getByText("REFERENCE_WATER_FICTIVE")).toBeTruthy();
  expect(m.add).not.toHaveBeenCalled();expect(m.remove).not.toHaveBeenCalled();
 });
 it("empty archive is not a certified absence; indicative references outside archives",()=>{
  render(<AnalyseModule parcelId="qa" canEdit={false}/>);
  expect(within(archive()).getByText(/absence d’analyse non attestée/)).toBeTruthy();
  expect(within(archive()).queryByText("REFERENCE_FICTIVE")).toBeNull();
  expect(screen.getByText("REFERENCE_FICTIVE")).toBeTruthy();
  expect(m.add).not.toHaveBeenCalled();expect(m.remove).not.toHaveBeenCalled();
 });
 it("malformed record or extras show raw without crashing or rewriting",()=>{
  m.sol=[null,42,{id:"a",extras:"legacy malformed"},{id:"b",extras:[null,{name:"",value:12},"other"]}];
  const raw=JSON.stringify(m.sol);render(<AnalyseModule parcelId="qa" canEdit={false}/>);
  expect(screen.getByText("Ligne brute non qualifiée : 42")).toBeTruthy();
  expect(screen.getByText("legacy malformed")).toBeTruthy();expect(screen.getByText("other")).toBeTruthy();
  expect(JSON.stringify(m.sol)).toBe(raw);expect(m.add).not.toHaveBeenCalled();expect(m.remove).not.toHaveBeenCalled();
 });
 it("existing editable form qualification warning, no automatic writes, explicit legacy add route untouched",()=>{
  render(<AnalyseModule parcelId="qa" canEdit/>);
  expect(screen.getByText(/Copie indicative préremplie/)).toBeTruthy();
  expect(screen.getByText(/enregistrement cloud non confirmé/)).toBeTruthy();
  expect(m.add).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Enregistrer"}));
  expect(m.add).toHaveBeenCalledTimes(1);expect(m.add.mock.calls[0][0]).toBe("qa");expect(m.add.mock.calls[0][1]).toBe("analyse-sol");
  expect(m.add.mock.calls[0][2]).toMatchObject({agroQualification:"INDICATIF",ph:"REFERENCE_FICTIVE"});
 });
});
