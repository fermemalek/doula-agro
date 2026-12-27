/** Registre de lecture, reproduit des deux rapports VA. Aucun enregistrement n'alimente le besoin local. */
import type { Element } from "./needs-view";
type Values=Partial<Record<"N"|"P"|"P2O5"|"K"|"K2O"|"Ca"|"CaO"|"Mg"|"MgO"|"S",number>>;
type Entry={id:string,crop:"olivier"|"pommier"|"nectarine",cultivar:string,context:string,flow:string,nature:string,unit:string,values:Values,sourceId:string,url:string,status:"AFFICHAGE_REFERENCE"|"EXCLU_CALCUL"|"BLOQUE",note:string};
const OL="https://www.haifa-group.com/olives-fertilizer/crop-guide-olive-tree-fertilizer-recommendations";
const OLC="https://www.haifa-group.com/olives-fertilizer/crop-guide-olives-cultivation";
const HPO="https://www.haifa-group.com/success-stories/fertilization-program-apples-spain";
const HNE="https://www.haifa-group.com/fertilization-nectarines-spain";
const pic="https://doi.org/10.21273/HORTSCI.50.3.474";
const gala="https://doi.org/10.21273/JASHS.134.1.3";
const donn="https://agris.fao.org/search/en/providers/124740/records/67053f9eb1dfe472e14689fa";
const ven="https://doi.org/10.3390/agronomy16212181";
const elem=(v:number[]):Values=>({N:v[0],P:v[1],K:v[2],Ca:v[3],Mg:v[4],S:v[5]});
const oxide=(v:number[]):Values=>({N:v[0],P2O5:v[1],K2O:v[2],CaO:v[3],MgO:v[4]});
export const EXTERNAL_NEEDS_LIBRARY:readonly Entry[]=[
 {id:"HL-O1",crop:"olivier",cultivar:"Non précisée",context:"Modèle NutriNet, 5 t/ha",flow:"Absorption arbre modélisée",nature:"Commercial modèle",unit:"kg/ha",values:oxide([78,19,98,53,25]),sourceId:"Haifa H-OL 4.3",url:OL,status:"AFFICHAGE_REFERENCE",note:"Pas mesure Ferme Malek."},
 {id:"HL-O2",crop:"olivier",cultivar:"Non précisée",context:"Modèle NutriNet, 5 t/ha",flow:"Export récolte modélisé",nature:"Commercial modèle",unit:"kg/ha",values:oxide([40,7,60,15,4]),sourceId:"Haifa H-OL 4.3",url:OL,status:"AFFICHAGE_REFERENCE",note:"Export ≠ absorption."},
 {id:"HL-O3",crop:"olivier",cultivar:"Non précisée",context:"Modèle NutriNet, 5 t/ha",flow:"Recyclage disponible modélisé",nature:"Commercial modèle",unit:"kg/ha",values:oxide([8,2,14,3,3]),sourceId:"Haifa H-OL 4.3",url:OL,status:"AFFICHAGE_REFERENCE",note:"Pas une réserve interne mesurée."},
 {id:"HL-O4",crop:"olivier",cultivar:"Non précisée",context:"Modèle NutriNet, 2 t/ha",flow:"Absorption arbre modélisée",nature:"Commercial modèle",unit:"kg/ha",values:oxide([37,10,45,27,14]),sourceId:"Haifa H-OL-Cult 5.12",url:OLC,status:"AFFICHAGE_REFERENCE",note:"Pas de transposition."},
 {id:"HL-O5",crop:"olivier",cultivar:"Non précisée",context:"Modèle NutriNet, 6 t/ha",flow:"Absorption arbre modélisée",nature:"Commercial modèle",unit:"kg/ha",values:oxide([91,23,115,61,29]),sourceId:"Haifa H-OL-Cult 5.16",url:OLC,status:"AFFICHAGE_REFERENCE",note:"Pas de transposition."},
 {id:"HL-O6",crop:"olivier",cultivar:"Non précisée",context:"2 t/ha",flow:"Apport fabricant",nature:"Commercial apport",unit:"kg/ha",values:oxide([36,95,31,11,11]),sourceId:"Haifa H-OL-Cult 5.12",url:OLC,status:"EXCLU_CALCUL",note:"Programme externe, non besoin."},
 {id:"HL-O7",crop:"olivier",cultivar:"Non précisée",context:"6 t/ha",flow:"Apport fabricant",nature:"Commercial apport",unit:"kg/ha",values:oxide([101,110,101,28,26]),sourceId:"Haifa H-OL-Cult 5.16",url:OLC,status:"EXCLU_CALCUL",note:"Programme externe, non besoin."},
 {id:"HL-O-A1",crop:"olivier",cultivar:"Non précisée",context:"PDF tableau 4.2 p.46",flow:"Ligne discordante",nature:"Commercial secondaire",unit:"kg/t fruit",values:{N:9.8,P:11.3,K:10.3},sourceId:"Haifa H-OL 4.2",url:"https://www.haifa-group.com/sites/default/files/2024-03/Olive_Booklet1.pdf",status:"BLOQUE",note:"P discordant avec tableau 4.3 et Picual; aucune correction supposée."},
 {id:"HL-P1",crop:"pommier",cultivar:"Non précisée",context:"Espagne, 400–600 arbres/ha, sol léger/moyen, 45 t/ha, pH 6,5–8",flow:"Apport fabricant",nature:"Commercial apport",unit:"kg/ha",values:{N:140,P2O5:70,K2O:185,MgO:45},sourceId:"Haifa H-PO",url:HPO,status:"BLOQUE",note:"Totaux lignes mensuelles N144 vs 140, MgO43 vs45 ; ventilation K 150 vs 185."},
 {id:"HL-N1",crop:"nectarine",cultivar:"Non précisée",context:"Espagne, 400–600 arbres/ha, 35 t/ha, irrigation 6000 m³/ha",flow:"Apport fabricant",nature:"Commercial apport",unit:"kg/ha",values:{N:133,P2O5:65,K2O:240,MgO:55},sourceId:"Haifa H-NE",url:HNE,status:"EXCLU_CALCUL",note:"Aucune mesure physiologique; mars→septembre non adapté à Nablara/Redix."},
 {id:"OL-R01",crop:"olivier",cultivar:"Picual",context:"Andalousie, non irrigué, fruits frais",flow:"Export fruit mesuré",nature:"Science primaire",unit:"kg/t frais",values:elem([2.87,.49,4.42,.29,.16]),sourceId:"Fernández-Escobar 2015",url:pic,status:"AFFICHAGE_REFERENCE",note:"Fruit seul, non additif OL-R02."},
 {id:"OL-R02",crop:"olivier",cultivar:"Picual",context:"Andalousie, non irrigué, taille exportée",flow:"Export fruit et taille",nature:"Science primaire",unit:"kg/ha/an",values:elem([54.4,6.87,45.5,57.9,3.79]),sourceId:"Fernández-Escobar 2015",url:pic,status:"AFFICHAGE_REFERENCE",note:"Non additif OL-R01."},
 {id:"PO-R01",crop:"pommier",cultivar:"Gala/M26",context:"Culture sable, 6 ans, 52,45 t/ha",flow:"Accumulation nette arbre, débourrement-récolte",nature:"Science primaire",unit:"kg/ha",values:elem([55.26,9.19,100.2,39.68,12.22,4.48]),sourceId:"Cheng/Raba 2009",url:gala,status:"AFFICHAGE_REFERENCE",note:"Ni absorption complète ni Gala One/M9."},
 {id:"PO-R02",crop:"pommier",cultivar:"Gala/M26",context:"Culture sable, 6 ans, 52,45 t/ha",flow:"Export fruit",nature:"Science primaire",unit:"kg/t frais",values:elem([.408,.105,1.316,.083,.066,.032]),sourceId:"Cheng/Raba 2009",url:gala,status:"AFFICHAGE_REFERENCE",note:"Fruit seul."},
 {id:"PO-R03",crop:"pommier",cultivar:"Gala/M26",context:"Culture sable, fin croissance pousses→récolte",flow:"Fraction accumulation fruit",nature:"Science primaire",unit:"% quantité finale du fruit",values:elem([65.4,74.9,77.4,61.7,67.8]),sourceId:"Cheng/Raba 2009",url:gala,status:"AFFICHAGE_REFERENCE",note:"Pas fraction du besoin d'arbre."},
 {id:"PO-M9-CUM",crop:"pommier",cultivar:"Gala/M9 (pas Gala One)",context:"Plaine du Pô, 2632 arbres/ha, bilan six ans",flow:"Accumulation/bilan sur période cumulée",nature:"Science primaire",unit:"kg/ha sur six ans",values:{N:345,K:406,Ca:462},sourceId:"Scandellari 2010",url:"https://doi.org/10.17660/ActaHortic.2010.868.11",status:"AFFICHAGE_REFERENCE",note:"Cumul ≠ annuel, pas transférable."},
 {id:"PO-M9-AN",crop:"pommier",cultivar:"Gala/M9 (pas Gala One)",context:"Arbre 6 ans, 40 t/ha, figure indicative",flow:"Absorption N exemple annuel",nature:"Présentation auteur",unit:"kg/ha/an",values:{N:60},sourceId:"Tagliavini 2018 p.48",url:"https://www.ruena.org/wp-content/uploads/2018/06/ruena-2018-tagliavini.pdf#page=48",status:"AFFICHAGE_REFERENCE",note:"Somme de sorties/accroissement 61, arrondi figure."},
 {id:"NE-R01",crop:"nectarine",cultivar:"Donnarine",context:"Cinquième feuille, goutte-à-goutte pulsé",flow:"Besoin annuel estimé",nature:"Science primaire",unit:"kg/t récolte",values:elem([3.82,.35,4.43,1.53,.52]),sourceId:"Krige 2007",url:donn,status:"AFFICHAGE_REFERENCE",note:"Estimation incluant pertes/fixation; pas besoin Nablara/Redix."},
 {id:"NE-R02",crop:"nectarine",cultivar:"Donnarine",context:"Dormance→durcissement noyau",flow:"Fraction remobilisation nouvelle croissance",nature:"Science primaire",unit:"% quantité nouvelle croissance",values:{N:41.5,P:35},sourceId:"Krige 2007",url:donn,status:"AFFICHAGE_REFERENCE",note:"Transfert interne, pas crédit annuel."},
 ...[
   ["NE-R03","Big Top/GF677",34.82,[1.44,.20,2.59,.15,.12]],
   ["NE-R04","Venus/GF677",31.45,[1.69,.24,3,.18,.14]],
   ["NE-R05","Cora/GF677",29.74,[2.05,.29,3.65,.22,.17]]
 ].map(row=>({id:String(row[0]),crop:"nectarine" as const,cultivar:String(row[1]),context:"Oradea 2025, rendement "+row[2]+" t/ha",flow:"Export peau + chair estimé",nature:"Science primaire",unit:"kg/t récolte",values:elem(row[3] as number[]),sourceId:"Venig/Mihai 2026",url:ven,status:"AFFICHAGE_REFERENCE" as const,note:"Noyau exclu, pas variété locale."})),
 {id:"NE-R06",crop:"nectarine",cultivar:"Multi-sources",context:"Fruit entier, incluant noyau",flow:"Export fruit entier",nature:"Institution",unit:"kg/t frais",values:{N:1.82},sourceId:"CDFA",url:"https://www.cdfa.ca.gov/is/ffldrs/frep/FertilizationGuidelines/N_Peach.html",status:"AFFICHAGE_REFERENCE",note:"N moyen, plage 0,825–2,775."}
];
export function referencesFor(crop:string,element:Element){
 if(!["olivier","pommier","nectarine"].includes(crop))return [];
 return EXTERNAL_NEEDS_LIBRARY.filter(r=>r.crop===crop).map(r=>{
  const candidates=Object.entries(r.values).filter(([form,v])=>(form===element||({P:"P2O5",K:"K2O",Ca:"CaO",Mg:"MgO"} as Record<string,string>)[element]===form)&&typeof v==="number");
  const [form,val]=candidates[0]??[element,null];
  // Neither source numbers nor transform are admitted by the local need engine.
  return {...r,displayForm:form,displayValue:r.status==="BLOQUE"?null:val,localEligible:false};
 });
}
