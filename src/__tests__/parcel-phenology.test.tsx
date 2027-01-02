import { describe, it, expect } from "vitest";
import { PARCELS, type Parcel } from "@/data/parcels";
import { declaredPhaseVarieties, phaseReference } from "@/components/ParcelPhenology";

const parcel = (id: string) => PARCELS.find(p => p.id === id)!;
const names = (id: string) => declaredPhaseVarieties(parcel(id)).filter(v=>v.qualified).map(v=>v.label);

describe("Référence phénologique vraie fiche et garde-fous variétaux", () => {
  it("conserve 7 stades olivier sans chute", () => {
    expect(phaseReference(parcel("p1")).map(p=>p.id)).toEqual(["dormance","gonflement_bourgeons","floraison","chute_petales_nouaison","grossissement_fruit","maturation","post_recolte"]);
  });
  it("conserve 8 stades pommier/nectarinier avec chute", () => {
    for (const id of ["pommier1","nablara","redix25"]) {
      expect(phaseReference(parcel(id))).toHaveLength(8);
      expect(phaseReference(parcel(id))[7]?.id).toBe("chute_feuilles");
    }
  });
  it("olive un nombre Chemlal, deux nombres deux variétés", () => {
    expect(names("p1")).toEqual(["Chamlal"]);
    expect(names("p3")).toEqual(["Chamlal"]);
    expect(names("p2")).toEqual(["Chamlal","Ferkani"]);
    expect(names("p4")).toEqual(["Chamlal","Ferkani"]);
  });
  it("olive comptage ambigu pas de variété inventée, zéro exclu", () => {
    const p=parcel("p2");
    expect(declaredPhaseVarieties({...p,info:{...p.info,nbArbres:"692/?"}}).every(v=>!v.qualified)).toBe(true);
    expect(declaredPhaseVarieties({...p,info:{...p.info,nbArbres:"692 / 0"}}).map(v=>v.label)).toEqual(["Chamlal"]);
  });
  it("pommier pollinisateurs déclarés, zéro ne confirme pas présence", () => {
    const p=parcel("pommier1");
    expect(names("pommier1")).toEqual(["Gala One®","Golden Delicious","Granny Smith"]);
    const rows=declaredPhaseVarieties({...p,info:{...p.info,pollin1Nb:"0",pollin2Nb:""}});
    expect(rows.filter(r=>r.role==="pollinator").every(r=>!r.qualified)).toBe(true);
  });
  it("identifie variété nectarines par nom déclaré sans transformer conflit en fait", () => {
    expect(names("nablara")).toEqual(["Nablara"]);
    expect(names("redix25")).toEqual(["Redix® 25"]);
    const p=parcel("redix25");
    expect(declaredPhaseVarieties({...p,info:{...p.info,espece:"Nablara"}}).every(v=>!v.qualified)).toBe(true);
  });
  it("parcelles réserve et brise-vent aucun référentiel", () => {
    expect(phaseReference(parcel("p9"))).toEqual([]);
    expect(phaseReference(parcel("brisevent"))).toEqual([]);
  });
  it("champs cloud invalides restent non qualifiés, sans crash", () => {
    const bad = {...parcel("p2"),info:{...parcel("p2").info,espece:{bad:true},nbArbres:282}} as unknown as Parcel;
    expect(declaredPhaseVarieties(bad)).toEqual([]);
    expect(phaseReference(bad)).toHaveLength(7);
    const apple = {...parcel("pommier1"),info:{...parcel("pommier1").info,espece:42,pollin1Espece:{bad:true},pollin2Espece:"Granny Smith",pollin2Nb:{bad:true}}} as unknown as Parcel;
    expect(declaredPhaseVarieties(apple)).toEqual([{label:"Granny Smith",role:"pollinator",qualified:false}]);
    const nectarine = {...parcel("redix25"),info:{...parcel("redix25").info,espece:{bad:true}}} as unknown as Parcel;
    expect(declaredPhaseVarieties(nectarine)).toEqual([{label:"Redix® 25",role:"main",qualified:false}]);
    const olive = parcel("p2");
    for(const qty of ["0","?"]) expect(declaredPhaseVarieties({...olive,info:{...olive.info,espece:"Ferkani",nbArbres:qty}})).toEqual([{label:"Ferkani",role:"main",qualified:false}]);
  });
  it("ne modifie ni données ni catalogue ni phase actuelle", () => {
    const p=parcel("p2"); const before=JSON.stringify(p);
    declaredPhaseVarieties(p); phaseReference(p);
    expect(JSON.stringify(p)).toBe(before);
  });
});
