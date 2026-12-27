import { useEffect, useMemo, useState } from "react";
import { useModuleRecords } from "@/lib/modules-store";
import type { Parcel } from "@/data/parcels";
import { buildNeedsView, archiveCount, ELEMENTS, type Element, type Bounds } from "@/lib/needs-view";
import { useTranslation } from "@/lib/i18n";
import { Link } from "@/lib/router-compat";
import { referencesFor } from "@/lib/needs-references";
import {
  buildNeedsOfflineExport,
  draftToQualifiedNeedsData,
  loadNeedsDraft,
  saveNeedsDraft,
  type ParcelNeedsDraft,
} from "@/lib/needs-draft-store";
import { listMissingProofs } from "@/lib/va-strategy-engine";

type TargetTab = "info" | "plan" | "prevision" | "analyses" | "amendement" | "fertilisation" | "irrigation" | "pulverisation";
type Props = { parcel: Parcel; canEdit: boolean; onNavigate: (tab:TargetTab)=>void };
const labels = {FERTILISANT:"Réalisé qualifié",EAU:"Eau effective",SOL:"Sol accessible",ORGANIQUE:"Organique effectif",RESERVE:"Réserve remobilisée"};
function text(v:unknown){return typeof v==="number"?v.toLocaleString("fr-FR",{maximumFractionDigits:3}):"À compléter";}
function interval(v:Bounds|null){return v===null?"À compléter":v.low===v.high?text(v.low):text(v.low)+" – "+text(v.high);}
function parseNullableNumber(raw:string):number|null{
  const trimmed=raw.trim().replace(",",".");
  if(!trimmed)return null;
  const n=Number(trimmed);
  return Number.isFinite(n)&&n>=0?n:null;
}

export function BesoinsModule({parcel,canEdit,onNavigate}:Props) {
  const {lang}=useTranslation();
  const isAr=lang==="ar";
  const fert=useModuleRecords<Record<string,unknown>>(parcel.id,"fertilisation");
  const pulv=useModuleRecords<Record<string,unknown>>(parcel.id,"pulverisation");
  const water=useModuleRecords<Record<string,unknown>>(parcel.id,"irrigation");
  const soil=useModuleRecords<Record<string,unknown>>(parcel.id,"analyse-sol");
  const waterLab=useModuleRecords<Record<string,unknown>>(parcel.id,"analyse-eau");
  const organic=useModuleRecords<Record<string,unknown>>(parcel.id,"amendement");
  const [year,setYear]=useState(new Date().getFullYear());
  const [element,setElement]=useState<Element>("K");

  const [draft,setDraft]=useState<ParcelNeedsDraft|null>(()=>loadNeedsDraft(parcel.id,new Date().getFullYear()));
  const [areaInput,setAreaInput]=useState<string>("");
  const [treesInput,setTreesInput]=useState<string>("");
  const [yieldInput,setYieldInput]=useState<string>("");
  const [needInput,setNeedInput]=useState<string>("");
  const [sourceInput,setSourceInput]=useState<string>("");
  const [contextValidated,setContextValidated]=useState<boolean>(false);
  const [draftFeedback,setDraftFeedback]=useState<string|null>(null);
  const [exportFeedback,setExportFeedback]=useState<string|null>(null);
  const [showMissingProofs,setShowMissingProofs]=useState<boolean>(false);

  useEffect(()=>{
    const loaded=loadNeedsDraft(parcel.id,year);
    setDraft(loaded);
    setAreaInput(loaded?.validatedAreaHa!=null?String(loaded.validatedAreaHa):"");
    setTreesInput(loaded?.liveTreesCount!=null?String(loaded.liveTreesCount):"");
    setYieldInput(loaded?.targetYieldTHa!=null?String(loaded.targetYieldTHa):"");
    const elVal=loaded?.annualNeedKgElementPerHa?.[element];
    setNeedInput(elVal!=null?String(elVal):"");
    setSourceInput(loaded?.sourceRef??"");
    setContextValidated(Boolean(loaded?.contextValidated));
    setDraftFeedback(null);
  },[parcel.id,year,element]);

  const qualifiedData=useMemo(()=>draftToQualifiedNeedsData(draft,element),[draft,element]);
  const view=useMemo(()=>buildNeedsView({...parcel,info:{...parcel.info}},year,element,qualifiedData),[parcel,year,element,qualifiedData]);
  const refs=useMemo(()=>referencesFor(parcel.type,element),[parcel.type,element]);
  const archives=[
    ["Fertilisation","fertilisation",fert],["Pulvérisation","pulverisation",pulv],["Irrigation","irrigation",water],
    ["Analyses sol","analyses",soil],["Analyses eau","analyses",waterLab],["Amendement","amendement",organic]
  ] as const;

  const localDensity=draft?.validatedAreaHa&&draft.validatedAreaHa>0&&draft.liveTreesCount!=null
    ? draft.liveTreesCount/draft.validatedAreaHa
    : null;
  const totalParcelNeedKg=view.annualNeed!=null&&draft?.validatedAreaHa!=null
    ? view.annualNeed*draft.validatedAreaHa
    : null;

  const onSaveDraft=()=>{
    if(!canEdit)return;
    const next:ParcelNeedsDraft={
      parcelId:parcel.id,
      campaignYear:year,
      updatedAt:new Date().toISOString(),
      validatedAreaHa:parseNullableNumber(areaInput),
      liveTreesCount:parseNullableNumber(treesInput),
      targetYieldTHa:parseNullableNumber(yieldInput),
      annualNeedKgElementPerHa:{
        ...(draft?.annualNeedKgElementPerHa??{}),
        [element]:parseNullableNumber(needInput),
      },
      contextNote:"",
      contextValidated,
      sourceRef:sourceInput.trim(),
    };
    saveNeedsDraft(next);
    setDraft(next);
    setDraftFeedback("Brouillon local enregistré sur cet appareil (aucune écriture Supabase).");
  };

  const onExportOffline=async()=>{
    const exp=await buildNeedsOfflineExport({
      parcelId:parcel.id,
      parcelName:parcel.name,
      cropType:parcel.type,
      campaignYear:year,
      element,
      draft,
      viewSummary:{
        status:view.status,
        annualNeedKgPerHa:view.annualNeed,
        totalParcelNeedKg,
        localDensityTreesPerHa:localDensity,
        reasons:view.reasons,
      },
    });
    const url=URL.createObjectURL(new Blob([exp.json],{type:"application/json"}));
    try{
      const link=document.createElement("a");
      link.href=url;
      link.download=exp.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }finally{
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    setExportFeedback(`Export hors ligne : ${exp.fileName} (SHA-256 : ${exp.checksumSha256.slice(0,12)}…)`);
  };

  return <div className="space-y-4" dir={isAr?"rtl":"ltr"}>
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-base font-semibold">{isAr?"الاحتياجات الغذائية":"Besoins et bilan agronomique"}</h2>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          {view.eligible ? (view.status==="BILAN_CONDITIONNEL_A_VALIDER"?"Bilan conditionnel":"Provisoire • à compléter") : (isAr?"غير قابل للتطبيق":"Non applicable")}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Aucune prescription ni application automatique d’engrais. Les données de la parcelle restent inchangées.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-xs">Campagne <select aria-label="Campagne" value={year} onChange={e=>setYear(Number(e.target.value))} className="mt-1 w-full rounded border bg-background p-2 text-sm">{Array.from({length:7},(_,i)=>new Date().getFullYear()-3+i).map(y=><option key={y} value={y}>{y}</option>)}</select></label>
        <label className="text-xs">Élément <select aria-label="Élément" value={element} onChange={e=>setElement(e.target.value as Element)} className="mt-1 w-full rounded border bg-background p-2 text-sm">{ELEMENTS.map(e=><option key={e} value={e}>{e}</option>)}</select></label>
      </div>
      {view.bounds ? <p className="mt-2 text-xs text-muted-foreground">Campagne métier : {view.bounds.start} → {view.bounds.end}</p> : <p className="mt-2 text-sm font-medium">Parcelle sans culture confirmée : aucun stade ni besoin imputé.</p>}
    </div>

    {view.eligible && <>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">Rendement cible VALIDÉ (t/ha)</p>
          <p className="font-semibold">{text(view.targetYield)}</p>
          <button onClick={()=>onNavigate("prevision")} className="mt-2 text-xs underline">Ouvrir Prévision</button>
        </div>
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">Besoin annuel {element} (kg élément/ha)</p>
          <p className="font-semibold">{text(view.annualNeed)}</p>
          <p className="text-xs text-muted-foreground">Total parcelle : {totalParcelNeedKg!=null?`${text(totalParcelNeedKg)} kg`:"À compléter"}</p>
        </div>
      </div>

      <div className="rounded-xl border bg-card p-4 space-y-2">
        <h3 className="font-semibold text-sm">Profil réel et brouillon local qualifiable</h3>
        <p className="text-xs">Surface déclarée : {text(view.geometry.declaredArea)} ha ; rectangle théorique : {text(view.geometry.rectangleArea)} ha.</p>
        <p className="text-xs">Arbres déclarés : {text(view.geometry.declaredTrees)} ; positions théoriques : {text(view.geometry.theoreticalPositions)} ; densité locale brouillon : {localDensity!=null?`${text(localDensity)} arbres/ha`:"À confirmer"}.</p>
        {parcel.type==="olivier"&&<p className="text-xs text-muted-foreground">Plantation irrégulière : les grilles ne représentent pas le comptage réel. Relever sur le terrain.</p>}
        {canEdit ? (
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <label>Surface validée (ha)<input value={areaInput} onChange={e=>setAreaInput(e.target.value)} placeholder="ex. 2" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Arbres vivants<input value={treesInput} onChange={e=>setTreesInput(e.target.value)} placeholder="ex. 282" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Rendement cible (t/ha)<input value={yieldInput} onChange={e=>setYieldInput(e.target.value)} placeholder="ex. 5" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label>Besoin brut {element} (kg/ha)<input value={needInput} onChange={e=>setNeedInput(e.target.value)} placeholder="ex. 100" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label className="col-span-2">Source / référence locale<input value={sourceInput} onChange={e=>setSourceInput(e.target.value)} placeholder="ex. Relevé ingénieur 2026" className="mt-1 w-full rounded border bg-background p-1.5" /></label>
            <label className="col-span-2 flex items-center gap-2"><input type="checkbox" checked={contextValidated} onChange={e=>setContextValidated(e.target.checked)} />Contexte et densité qualifiés localement</label>
            <button type="button" onClick={onSaveDraft} className="col-span-2 rounded border bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">Enregistrer le brouillon local</button>
            {draftFeedback&&<p className="col-span-2 text-emerald-700">{draftFeedback}</p>}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Consultation en lecture seule (rôle non autorisé à qualifier le brouillon local).</p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button onClick={()=>onNavigate("info")} className="text-xs underline">Fiche Infos</button>
          <button type="button" onClick={()=>setShowMissingProofs(v=>!v)} className="rounded border px-2.5 py-1 text-xs">
            {showMissingProofs?"Masquer les preuves manquantes":"Voir les preuves manquantes"}
          </button>
          <button type="button" onClick={onExportOffline} className="rounded border px-2.5 py-1 text-xs">Exporter le bilan (hors ligne JSON)</button>
        </div>
        {showMissingProofs&&(()=>{
          const missing=listMissingProofs({
            hasValidatedArea:draft?.validatedAreaHa!=null&&Boolean(draft?.contextValidated),
            hasLiveTreeCount:draft?.liveTreesCount!=null&&Boolean(draft?.contextValidated),
            hasObservedStage:view.rows.some(r=>r.observedDates!==null),
            hasValidatedWaterVolume:false,
            hasValidatedSoilLab:false,
            hasValidatedTargetYield:view.targetYield!==null,
          });
          return <div className="rounded border bg-muted/40 p-2 text-xs space-y-1">
            <p className="font-medium">Preuves manquantes avant qualification ({missing.length}) :</p>
            <ul className="list-disc pl-4">{missing.map(item=><li key={item}>{item}</li>)}</ul>
          </div>;
        })()}
        {exportFeedback&&<p className="text-xs text-muted-foreground break-all">{exportFeedback}</p>}
      </div>

      <div className="rounded-xl border bg-card p-3">
        <h3 className="font-semibold text-sm">Phases et contributions · {element}</h3>
        <p className="text-xs text-muted-foreground mt-1">Unités : kg élément/ha par phase. Modèles de phases sans dates de terrain. Aucune déduction des stocks non accessibles, aucune réserve fixe.</p>
        <div className="overflow-x-auto mt-3"><table className="w-full text-xs min-w-[860px]"><thead><tr className="border-b text-left">
           <th className="p-2">Phase</th><th className="p-2">Besoin</th>{Object.values(labels).map(label=><th key={label} className="p-2">{label}</th>)}<th className="p-2">Reste conditionnel</th><th className="p-2">Surplus</th>
        </tr></thead><tbody>{view.rows.map(row=><tr className="border-b" key={row.code}>
          <td className="p-2"><b>{row.label}</b><br/><span className="text-muted-foreground">{row.observedDates?row.observedDates.start+" → "+row.observedDates.end:"Stade à observer"}</span></td><td className="p-2">{text(row.phaseNeed)}</td>
          {Object.keys(labels).map(cat=><td className="p-2" key={cat}>{interval(row.contrib[cat as keyof typeof labels])}</td>)}
          <td className="p-2 font-medium">{row.remaining===null?"Bloqué":interval(row.remaining)}</td>
          <td className="p-2">{row.surplus===null?"—":interval(row.surplus)}</td>
        </tr>)}</tbody></table></div>
      </div>

      <div className="rounded-xl border bg-card p-3">
        <h3 className="font-semibold text-sm">Bibliothèque de références · {element}</h3>
        <p className="mt-1 text-xs text-muted-foreground">Unités d’origine (élément ou oxyde), densités (arbres/ha), cultivars et contextes sources distincts. Ces lignes n’alimentent jamais le calcul local et les programmes fabricant sont exclus.</p>
        <div className="overflow-x-auto mt-2"><table className="min-w-[960px] w-full text-xs"><thead><tr className="border-b text-left">
          {["Type de flux","Variété / contexte","Densité (arbres/ha)","Valeur d’origine","Source / nature","État / limite"].map(x=><th key={x} className="p-2">{x}</th>)}
        </tr></thead><tbody>{refs.map(r=><tr className="border-b" key={r.id}>
          <td className="p-2"><b>{r.id}</b><br/>{r.flow}</td>
          <td className="p-2">{r.cultivar}<br/>{r.context}</td>
          <td className="p-2">{r.densityTreesPerHa??"Non spécifiée"}</td>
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
      <p className="mt-1">Cours Zeinab 8–9, référentiels externes (Haïfa, littérature scientifique) à qualifier localement. Analyses préremplies indicatives, mesures d’irrigation à confirmer, inventaire des contributions et réserve effective à documenter.</p>
      <p className="mt-2">{canEdit?"Brouillon local persistant sur cet appareil ; aucune écriture Supabase ni prescription automatique.":"Consultation uniquement."} Aucun apport n’est déclenché par cet écran.</p>
    </div>
  </div>;
}
