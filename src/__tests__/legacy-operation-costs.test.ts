import {describe,it,expect} from "vitest";
import {archivedAmendmentCharge,archivedTailleCharge,amendmentDraft,declaredAmount,historicalChargeSummary,historicalAliasText,historicalCostYear,tailleDraft,validCompletedCostDate} from "@/lib/legacy-operation-costs";
const today="2026-12-31",date="2026-04-12";
const taille={date,mainOeuvre:"12,50",equipements:"2.75",total:15.25};
const item={typeCompost:"FICTIVE",qty:"2,5",price:"12,5"};
const amend={date,unit:"Tonnes",compostItems:[item],qty:"2.5",price:"12.5",totalCost:"31.25"};
describe("strict declared costs for taille/amendement",()=>{
  it.each([""," ","abc","10kg","-1","1e3","1.234",null,undefined,Infinity,NaN])("invalid money %s never becomes zero",v=>expect(declaredAmount(v)).toBeNull());
  it("decimal comma exact, explicit zero only",()=>{
    expect(tailleDraft("12,50","2.75")).toBe(15.25);
    expect(tailleDraft("0","0")).toBe(0);
    expect(tailleDraft("12","")).toBeNull();
    expect(declaredAmount("1 234,50")).toBe(1234.5);
  });
  it("date civil strict plus future refused",()=>{
    expect(validCompletedCostDate(date,today)).toBe(true);
    expect(validCompletedCostDate("2027-01-01",today)).toBe(false);
    expect(validCompletedCostDate("2026-02-30",today)).toBe(false);
    expect(validCompletedCostDate("",today)).toBe(false);
  });
  it("unit must be exact, explicit price and positive measurement on every compost line",()=>{
    expect(amendmentDraft([item],"Tonnes")).toEqual({quantity:2.5,total:31.25});
    expect(amendmentDraft([item],"Kg")).toEqual({quantity:2.5,total:31.25});
    expect(amendmentDraft([item],"Camion / شاحنة")).toBeNull();
    expect(amendmentDraft([item],"L")).toBeNull();
    expect(amendmentDraft([item,{...item,price:""}],"Tonnes")).toBeNull();
    expect(amendmentDraft([{...item,qty:"0"}],"Tonnes")).toBeNull();
    expect(amendmentDraft([{...item,price:"0"}],"Tonnes")).toEqual({quantity:2.5,total:0});
  });
  it("archived declared values preserved and inconsistent/zero/missing totals not recomputed",()=>{
    expect(archivedTailleCharge(taille,today)).toMatchObject({amount:15.25,incomplete:false});
    expect(archivedTailleCharge({...taille,total:0},today)).toMatchObject({amount:0,incomplete:true});
    expect(archivedTailleCharge({...taille,total:undefined},today)).toMatchObject({amount:null,incomplete:true});
    expect(archivedTailleCharge({...taille,total:99},today)).toMatchObject({amount:99,incomplete:true});
    expect(archivedAmendmentCharge(amend,today)).toMatchObject({amount:31.25,incomplete:false});
    expect(archivedAmendmentCharge({...amend,totalCost:"0"},today)).toMatchObject({amount:0,incomplete:true});
    expect(archivedAmendmentCharge({...amend,totalCost:"invalid"},today)).toMatchObject({amount:null,incomplete:true});
    expect(archivedAmendmentCharge({...amend,total_cost:0},today)).toMatchObject({amount:null,incomplete:true});
    expect(archivedAmendmentCharge({...amend,date:"2027-01-01"},today)).toMatchObject({amount:31.25,incomplete:true});
    expect(historicalChargeSummary([archivedTailleCharge({...taille,total:0},today),archivedTailleCharge({...taille,total:undefined},today)])).toEqual({total:0,incomplete:true});
    expect(historicalChargeSummary([])).toEqual({total:null,incomplete:true});
  });
  it("alias-only and agreeing amounts count once; contradictions are visible but never added",()=>{
    const {total,...t}=taille;
    const {totalCost,...a}=amend;
    for(const k of ["total","totalCost","total_cost"]){
      expect(archivedTailleCharge({...t,[k]:15.25},today)).toMatchObject({amount:15.25,incomplete:false});
      expect(archivedAmendmentCharge({...a,[k]:"31,25"},today)).toMatchObject({amount:31.25,incomplete:false});
    }
    const agreeing=archivedAmendmentCharge({...amend,total:31.25,total_cost:"31,25"},today);
    expect(historicalChargeSummary([agreeing])).toEqual({total:31.25,incomplete:false});
    const conflict=archivedTailleCharge({...taille,totalCost:"33",total_cost:"broken"},today);
    expect(conflict).toMatchObject({amount:null,incomplete:true});
    expect(historicalAliasText(conflict)).toContain('total = 15.25');
    expect(historicalAliasText(conflict)).toContain('totalCost = "33"');
    expect(historicalAliasText(conflict)).toContain('total_cost = "broken"');
    expect(historicalChargeSummary([conflict])).toEqual({total:null,incomplete:true});
    expect(archivedAmendmentCharge({...a,total:"0"},today)).toMatchObject({amount:0,incomplete:true});
    expect(archivedTailleCharge({...taille,total_cost:null},today)).toMatchObject({amount:null,incomplete:true});
  });
  it("undated/future/invalid records never gain annual allocation, but retain their raw amount",()=>{
    const good=archivedTailleCharge(taille,today);
    for(const date of [undefined,"","???","2026-02-30","2027-01-01"]){
      const unknown=archivedTailleCharge({...taille,date},today);
      expect(unknown).toMatchObject({amount:15.25,incomplete:true,scopeQualified:false});
      expect(historicalChargeSummary([unknown])).toEqual({total:null,incomplete:true});
      expect(historicalChargeSummary([good,unknown])).toEqual({total:15.25,incomplete:true});
      expect(historicalCostYear(date,today)).toBe("Date non qualifiée");
    }
    expect(historicalCostYear(taille.date,today)).toBe("2026");
  });
});
