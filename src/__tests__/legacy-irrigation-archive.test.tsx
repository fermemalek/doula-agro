// @vitest-environment jsdom
import React from "react";
import {afterEach,describe,it,expect,vi} from "vitest";
import {cleanup,render,screen} from "@testing-library/react";
import {irrigationArchive,irrigationClock,irrigationHours,irrigationMonthDays,exactIrrigationDays,todayIrrigationArchive} from "@/lib/legacy-irrigation-archive";
const fixture=vi.hoisted(()=>({records:[] as any[],add:vi.fn(),remove:vi.fn(),update:vi.fn()}));
vi.mock("@/lib/modules-store",()=>({useAllModuleRecords:()=>fixture.records,useModuleRecords:()=>fixture.records,useModuleActions:()=>({add:fixture.add,remove:fixture.remove,update:fixture.update})}));
vi.mock("@/lib/parcel-store",()=>({useParcels:()=>[{id:"FICTIVE-A",name:"Parcelle fictive A"},{id:"FICTIVE-B",name:"Parcelle fictive B"}]}));
vi.mock("@/lib/i18n",()=>({useTranslation:()=>({lang:"fr"})}));
import {IrrigationModule} from "@/components/modules/IrrigationModule";
import {NextIrrigationBlock} from "@/components/home/NextIrrigationBlock";
const valid={id:"FICTIVE-1",parcelId:"FICTIVE-A",mode:"date",date:"2026-12-31",dateStartHour:"07:30",duration:"1,5"};
afterEach(()=>{cleanup();vi.useRealTimers();fixture.records=[];vi.clearAllMocks()});
describe("irrigation archive: plans only",()=>{
 it.each(["",null,undefined,"1h","2min","-1","0","25","1e2","1.2.3","5abc",Infinity,NaN])("invalid hour duration %s",x=>expect(irrigationHours(x)).toBeNull());
 it("explicit decimal hours and exact civil time",()=>{
   expect(irrigationHours("1,5")).toBe(1.5);
   expect(irrigationClock("06:00")).toBe(true);
   expect(irrigationClock("24:00")).toBe(false);
   expect(irrigationClock("6:00")).toBe(false);
   expect(irrigationClock(undefined)).toBe(false);
 });
 it("monthly exact year/day, leap day, no current-month or weekday fallback",()=>{
   expect(irrigationMonthDays("Février","2028")).toBe(29);
   expect(irrigationMonthDays("Février","2026")).toBe(28);
   expect(irrigationMonthDays("Février","2026junk")).toBeNull();
   expect(irrigationMonthDays("","2026")).toBeNull();
   expect(exactIrrigationDays(["29"],28)).toBeNull();
   expect(exactIrrigationDays(["1","1"],28)).toBeNull();
   expect(exactIrrigationDays(["Lun"],28)).toBeNull();
   expect(exactIrrigationDays(["01"],28)).toBeNull();
   expect(exactIrrigationDays(["1","28"],28)).toEqual(["1","28"]);
 });
 it("missing clock/date and invalid quantities retained, never normalized",()=>{
   const old={...valid,date:"2026-02-30",dateStartHour:undefined,duration:"1abc"};
   const snapshot=JSON.stringify(old),s=irrigationArchive(old);
   expect(s.qualified).toBe(false);expect(s.reasons).toEqual(["date","heure","durée"]);
   expect(s.schedule).toContain("Non renseigné");expect(s.schedule).toContain("1abc");expect(s.title).toContain("2026-02-30");
   expect(JSON.stringify(old)).toBe(snapshot);
   expect(irrigationArchive(valid)).toMatchObject({qualified:true,declaredHours:1.5});
   expect(irrigationArchive({mode:"mensuel",month:"Février",year:"2026",days:["30"],startHour:"",durationPerSession:""}).qualified).toBe(false);
 });
 it("Algeria midnight, all valid dated records, unknown scope separate, no default time",()=>{
   const now=new Date("2026-12-30T23:05:00Z"); // 31 December 00:05 Algeria
   const rows=[valid,{...valid,id:"FICTIVE-2",parcelId:"FICTIVE-B",dateStartHour:""},
     {mode:"mensuel",parcelId:"FICTIVE-B",month:"Décembre",year:"2026",days:["31"],startHour:"00:00",durationPerSession:"2"},
     {mode:"mensuel",month:"Décembre",year:"2026",days:["Jeu"]},
     {mode:"date",date:""}, {...valid,date:"2026-12-30"}];
   const r=todayIrrigationArchive(rows,now);
   expect(r.unresolved).toBe(2);expect(r.today).toHaveLength(3);
   expect(r.today[0]).toMatchObject({hour:"00:00",duration:2,remainingSeconds:-300});
   expect(r.today[1]).toMatchObject({hour:"07:30",duration:1.5,remainingSeconds:26700});
   expect(r.today[2]).toMatchObject({hour:null,duration:1.5,remainingSeconds:null,qualified:false});
 });
 it("archive read-only mount preserves malformed old field display, no storage or module action",()=>{
   fixture.records=[{...valid,date:"2026-02-30",dateStartHour:undefined,duration:"1abc"}];
   const before=JSON.stringify(fixture.records),spy=vi.spyOn(Storage.prototype,"setItem");
   render(<IrrigationModule parcelId="FICTIVE-A" canEdit={false}/>);
   expect(screen.getByText(/2026-02-30/)).toBeTruthy();
   expect(screen.getByText(/Programme non qualifié/)).toBeTruthy();
   expect(screen.getByText(/Démarrage : Non renseigné/)).toBeTruthy();
   expect(screen.queryByText(/06:00/)).toBeNull();
   expect(JSON.stringify(fixture.records)).toBe(before);expect(spy).not.toHaveBeenCalled();
   expect(fixture.add).not.toHaveBeenCalled();expect(fixture.update).not.toHaveBeenCalled();expect(fixture.remove).not.toHaveBeenCalled();spy.mockRestore();
 });
 it("home shows real declared hour/hours and no false ongoing execution",()=>{
   vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-31T10:00:00Z"));
   fixture.records=[valid,{...valid,id:"FICTIVE-2",parcelId:"FICTIVE-B",dateStartHour:undefined,duration:""}];
   render(<NextIrrigationBlock/>);
   expect(screen.getByText("07:30")).toBeTruthy();expect(screen.getByText("1.5 h")).toBeTruthy();
   expect(screen.getByText(/Horaire prévu atteint/)).toBeTruthy();
   expect(screen.getByText(/non renseigné \/ invalide/)).toBeTruthy();
   expect(screen.queryByText(/Arrosage en cours|06:00/)).toBeNull();
   expect(fixture.add).not.toHaveBeenCalled();expect(fixture.update).not.toHaveBeenCalled();
 });
});
