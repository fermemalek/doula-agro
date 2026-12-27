import { useMemo, useState } from "react";
import { useModuleRecords } from "@/lib/modules-store";
import type { Parcel } from "@/data/parcels";
import { buildNeedsView, archiveCount, ELEMENTS, type Element, type Bounds } from "@/lib/needs-view";
import { useTranslation } from "@/lib/i18n";
import { Link } from "@/lib/router-compat";
import { referencesFor } from "@/lib/needs-references";

type TargetTab = "info" | "plan" | "prevision" | "analyses" | "amendement" | "fertilisation" | "irrigation" | "pulverisation";
type Props = { parcel: Parcel; canEdit: boolean; onNavigate: (tab:TargetTab)=>void };
const labels = {FERTILISANT:"Réalisé qualifié",EAU:"Eau effective",SOL:"Sol accessible",ORGANIQUE:"Organique effectif",RESERVE:"Réserve remobilisée"};
function text(v:unknown){return typeof v==="number"?v.toLocaleString("fr-FR",{maximumFractionDigits:3}):"À compléter";}
function interval(v:Bounds|null){return v===null?"À compléter":v.low===v.high?text(v.low):text(v.low)+" – "+text(v.high);}
export function BesoinsModule({parcel,canEdit,onNavigate}:Props) {
  const {lang}=useTranslation();
  const isAr=lang==="ar";
  // Réutiliser les sources canoniques du module existant. Aucune nouvelle table opérationnelle ici.
  const fert=useModuleRecords<Record<string,unknown>>(parcel.id,"fertilisation");
  const pulv=useModuleRecords<Record<string,unknown>>(parcel.id,"pulverisation");
  const water=useModuleRecords<Record<string,unknown>>(parcel.id,"irrigation");
  const soil=useModuleRecords<Record<string,unknown>>(parcel.id,"analyse-sol");
  const waterLab=useModuleRecords<Record<string,unknown>>(parcel.id,"analyse-eau");
  const organic=useModuleRecords<Record<string,unknown>>(parcel.id,"amendement");
  const [year,setYear]=useState(new Date().getFullYear());
  const [element,setElement]=useState<Element>("K");
  // P0 : aucun provider de qualifications agronomiques validé en production. Ne jamais convertir automatiquement
  // l'archive, les infos par défaut, une facture, un préremplissage ou une recette en données qualifiées.
  const view=useMemo(()=>buildNeedsView({...parcel,info:{...parcel.info}},year,element),[parcel,year,element]);
  const refs=useMemo(()=>referencesFor(parcel.type,element),[parcel.type,element]);
  const archives=[
    ["Fertilisation","fertilisation",fert],["Pulvérisation","pulverisation",pulv],["Irrigation","irrigation",water],
    ["Analyses sol","analyses",soil],["Analyses eau","analyses",waterLab],["Amendement","amendement",organic]
  ] as const;
  return <div className="space-y-4" dir={isAr?"rtl":"ltr"}>
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-base font-semibold">{isAr?"الاحتياجات الغذائية":"Besoins et bilan agronomique"}</h2>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          {view.eligible ? (isAr?"مؤقت - بيانات ناقصة":"Provisoire • à compléter") : (isAr?"غير قابل للتطبيق":"Non applicable")}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Les quantités d’engrais ne sont pas calculées ici. Les données de la parcelle restent inchangées.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-xs">Campagne <select aria-label="Campagne" value={year} onChange={e=>setYear(Number(e.target.value))} className="mt-1 w-full rounded border bg-background p-2 text-sm">{Array.from({length:7},(_,i)=>new Date().getFullYear()-3+i).map(y=><option key={y} value={y}>{y}</option>)}</select></label>
        <label className="text-xs">Élément <select aria-label="Élément" value={element} onChange={e=>setElement(e.target.value as Element)} className="mt-1 w-full rounded border bg-background p-2 text-sm">{ELEMENTS.map(e=><option key={e} value={e}>{e}</option>)}</select></label>
      </div>
      {view.bounds ? <p className="mt-2 text-xs text-muted-foreground">Campagne métier : {view.bounds.start} → {view.bounds.end}</p> : <p className="mt-2 text-sm font-medium">Parcelle sans culture confirmée : aucun stade ni besoin imputé.</p>}
    </div>
    {view.eligible && <>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Rendement cible VALIDÉ (t/ha)</p><p className="font-semibold">{text(view.targetYield)}</p><button onClick={()=>onNavigate("prevision")} className="mt-2 text-xs underline">Ouvrir Prévision</button></div>
        <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Besoin annuel {element} (kg élément/ha)</p><p className="font-semibold">{text(view.annualNeed)}</p><p className="text-xs text-muted-foreground">Absorption, pas export ni achat.</p></div>
      </div>
      <div className="rounded-xl border bg-card p-4">
        <h3 className="font-semibold text-sm">Terrain et qualification</h3>
        <p className="text-xs mt-2">Surface déclarée : {text(view.geometry.declaredArea)} ha ; rectangle théorique : {text(view.geometry.rectangleArea)} ha.</p>
        <p className="text-xs">Arbres déclarés : {text(view.geometry.declaredTrees)} ; positions théoriques : {text(view.geometry.theoreticalPositions)}.</p>
        {parcel.type==="olivier"&&<p className="text-xs text-muted-foreground mt-1">Plantation irrégulière : les grilles ne représentent pas le comptage réel. Relever sur le terrain.</p>}
        <p className="text-xs text-amber-700 mt-1">Aucune surface ni quantité n’est qualifiée par un calcul géométrique seul.</p>
        <button onClick={()=>onNavigate("info")} className="mt-2 text-xs underline">Fiche Infos</button>
      </div>
      <div className="rounded-xl border bg-card p-3">
        <h3 className="font-semibold text-sm">Phases et contributions · {element}</h3>
        <p className="text-xs text-muted-foreground mt-1">Unités : kg élément/ha par phase. Modèles de phases sans dates de terrain. Aucune déduction des stocks non accessibles, aucune réserve fixe.</p>
        <div className="overflow-x-auto mt-3"><table className="w-full text-xs min-w-[800px]"><thead><tr className="border-b text-left">
           <th className="p-2">Phase</th><th className="p-2">Besoin</th>{Object.values(labels).map(label=><th key={label} className="p-2">{label}</th>)}<th className="p-2">Reste conditionnel</th>
        </tr></thead><tbody>{view.rows.map(row=><tr className="border-b" key={row.code}>
          <td className="p-2"><b>{row.label}</b><br/><span className="text-muted-foreground">{row.observedDates?row.observedDates.start+" → "+row.observedDates.end:"Stade à observer"}</span></td><td className="p-2">{text(row.phaseNeed)}</td>
          {Object.keys(labels).map(cat=><td className="p-2" key={cat}>{interval(row.contrib[cat as keyof typeof labels])}</td>)}
          <td className="p-2 font-medium">{row.remaining===null?"Bloqué":interval(row.remaining)}</td>
        </tr>)}</tbody></table></div>
      </div>
      <div className="rounded-xl border bg-card p-3">
        <h3 className="font-semibold text-sm">Bibliothèque de références · {element}</h3>
        <p className="mt-1 text-xs text-muted-foreground">Unités d’origine (élément ou oxyde), cultivars et contextes sources distincts. Ces lignes n’alimentent jamais le calcul local et les programmes fabricant sont exclus.</p>
        <div className="overflow-x-auto mt-2"><table className="min-w-[900px] w-full text-xs"><thead><tr className="border-b text-left">
          {["Type de flux","Variété / contexte","Valeur d’origine","Source / nature","État / limite"].map(x=><th key={x} className="p-2">{x}</th>)}
        </tr></thead><tbody>{refs.map(r=><tr className="border-b" key={r.id}>
          <td className="p-2"><b>{r.id}</b><br/>{r.flow}</td>
          <td className="p-2">{r.cultivar}<br/>{r.context}</td>
          <td className="p-2">{r.status==="BLOQUE"?"Bloqué":r.displayValue===null?"Non renseigné":text(r.displayValue)+" "+r.displayForm+" • "+r.unit}</td>
          <td className="p-2"><a className="underline" href={r.url} target="_blank" rel="noreferrer">{r.sourceId}</a><br/>{r.nature}</td>
          <td className="p-2"><b>{r.status}</b><br/>{r.note}</td>
        </tr>)}</tbody></table></div>
      </div>
    </>}
    <div className="rounded-xl border bg-card p-3">
      <h3 className="font-semibold text-sm">Dossiers actuels de cette parcelle</h3>
      <Link to="/programmes" className="mt-1 text-xs underline">Programme &amp; Agronomie — planning et archives</Link>
      <p className="text-xs text-muted-foreground mt-1">Décompte documentaire seulement. Zéro archive visible ne signifie pas zéro apport. Un statut « exécuté » rétrospectif ne qualifie pas une quantité.</p>
      <ul className="mt-2 divide-y">{archives.map(([label,tab,records])=>{const a=archiveCount(records,view.bounds);return <li key={label} className="flex items-center justify-between gap-2 py-2 text-xs"><span>{label} : {a.count===null?"Non applicable":a.count+" archive(s)"}{a.undated>0?(" • "+a.undated+" non datée(s)"):""}</span><button onClick={()=>onNavigate(tab)} className="underline">Ouvrir</button></li>;})}</ul>
    </div>
    <div className="rounded-xl border bg-card p-4 text-xs">
      <h3 className="font-semibold text-sm">Sources et limites</h3>
      <p className="mt-1">Cours Zeinab 8–9, référentiels externes à qualifier localement. Analyses préremplies indicatives, mesures d’irrigation à confirmer, inventaire des contributions et réserve effective à documenter.</p>
      <p className="mt-2">{canEdit?"La saisie validée des besoins et contributions nécessite l'extension additive du stockage actuel et la recette d’intégration.":"Consultation uniquement."} Aucun apport n’est déclenché par cet écran.</p>
    </div>
  </div>;
}
