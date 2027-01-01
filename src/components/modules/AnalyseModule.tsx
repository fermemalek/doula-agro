import { useState, useMemo } from "react";
import { Save, Trash2, History, Plus, FlaskConical, Droplet } from "lucide-react";
import { useModuleRecords, useModuleActions } from "@/lib/modules-store";
import { isValidCalendarDateIso } from "@/lib/va-strategy-engine";
import {
  SOL_PAR_PARCELLE,
  EAU_DEFAULT,
  SOL_LABELS,
  EAU_LABELS,
  type SolAnalyse,
  type EauAnalyse,
} from "@/data/analyses";

type Extra = { name: string; value: string };
type SolRecord = SolAnalyse & { id: string; createdAt: number; extras?: Extra[] };
type EauRecord = EauAnalyse & { id: string; createdAt: number; extras?: Extra[] };

function recordObject(value:unknown):Record<string,unknown>|null {
  return value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
}

function rawText(value:unknown):string {
  if(value===null||value===undefined||(typeof value==="string"&&!value.trim()))return "Non renseigné";
  if(typeof value==="string")return value;
  if(typeof value==="number"||typeof value==="boolean")return String(value);
  try{return JSON.stringify(value)??"Valeur brute illisible";}catch{return "Valeur brute illisible";}
}

function dateRecorded(value:unknown):string {
  if(value===null||value===undefined||(typeof value==="string"&&!value.trim()))return "Date non renseignée";
  if(typeof value!=="string")return `Date non qualifiée : ${rawText(value)}`;
  const text=value.trim();
  const fr=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  const iso=fr?`${fr[3]}-${fr[2]}-${fr[1]}`:text;
  // Never substitute createdAt, interpret a malformed prefix, or convert timezone.
  return isValidCalendarDateIso(iso)?`Date saisie (nature à confirmer) : ${text}`:`Date non qualifiée : ${value}`;
}

function displayFieldName(label:string):string {
  // Unit/method printed in a form template is not proof of historical units.
  return label.replace(/\s*\(.*$/,"");
}

function RawAnalysisFields({record,labels}:{record:Record<string,unknown>;labels:Record<string,string>}) {
  const metadata=[["source","Source saisie"],["labLabel","Laboratoire déclaré"],["sampleId","Échantillon déclaré"],
    ["receptionDate","Réception (date brute)"],["releaseDate","Libération (date brute)"],["method","Méthode déclarée"],
    ["labMethod","Méthode labo déclarée"],["ceUnit","Unité CE déclarée"],["unitsConfirmed","Marqueur unités confirmé (non vérifié)"],
    ["proofId","Référence de preuve déclarée"],["evidenceId","Référence de document déclarée"],["agroQualification","Qualification déclarée (non vérifiée)"],
    ["identityConfirmed","Marqueur identité confirmé (non vérifié)"],["linkedToParcel","Marqueur liaison parcelle (non vérifié)"],["waterSourceId","Identifiant eau déclaré"],
    ["horizon","Horizon déclaré"],["horizonCm","Horizon déclaré (champ cm)"]] as const;
  const shownMetadata=metadata.filter(([key])=>key==="source"||key==="method"||key==="ceUnit"||Object.prototype.hasOwnProperty.call(record,key));
  const fields=Object.entries(labels).filter(([key])=>key!=="date"&&key!=="source");
  const extra=record.extras;
  return <div>
    <p className="mt-1 text-[11px] text-muted-foreground">Valeurs brutes, unités et méthodes non attestées par cet écran. Aucune conversion, moyenne ou utilisation agronomique validée.</p>
    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
      {shownMetadata.map(([key,label])=><div key={key} className="flex justify-between gap-2"><dt>{label}</dt><dd>{key==="proofId"||key==="evidenceId"?((typeof record[key]==="string"&&record[key].trim())?"Référence présente, non vérifiée":"Non renseigné"):rawText(record[key])}</dd></div>)}
      {fields.map(([key,label])=><div key={key} className="flex justify-between gap-2"><dt>{displayFieldName(label)}</dt><dd>{rawText(record[key])}</dd></div>)}
      {Array.isArray(extra)?extra.map((value,index)=>{
        const e=recordObject(value);
        return <div key={`extra-${index}`} className="flex justify-between gap-2"><dt>{e?rawText(e.name):"Paramètre brut non qualifié"}</dt><dd>{e?rawText(e.value):rawText(value)}</dd></div>;
      }):extra!==undefined&&extra!==null?<div><dt>Paramètres bruts non qualifiés</dt><dd>{rawText(extra)}</dd></div>:null}
    </dl>
  </div>;
}

function IndicativeReference({record,labels,kind}:{record:Record<string,unknown>;labels:Record<string,string>;kind:"sol"|"eau"}) {
  return <details className="rounded-xl border bg-muted/20 p-3">
    <summary className="text-sm font-semibold">Référence indicative séparée — {kind==="sol"?"sol":"eau"}</summary>
    <p className="text-xs">Référence intégrée au code, distincte des archives saisies. {kind==="sol"?"Rattachement échantillon/parcelle non attesté.":"Aucun rattachement vérifié à un puits, un mélange, un volume ou la parcelle."}</p>
    <p className="text-xs">{dateRecorded(record.date)}</p>
    <RawAnalysisFields record={record} labels={labels}/>
  </details>;
}

export function AnalyseModule({ parcelId, canEdit }: { parcelId: string; canEdit: boolean }) {
  const [tab, setTab] = useState<"sol" | "eau">("sol");
  return (
    <div>
      <div className="mb-3 inline-flex rounded-lg border bg-muted p-0.5">
        <button onClick={() => setTab("sol")}
          className={`inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-medium ${tab === "sol" ? "bg-background text-foreground shadow" : "text-muted-foreground"}`}>
          <FlaskConical className="h-3.5 w-3.5" /> Sol
        </button>
        <button onClick={() => setTab("eau")}
          className={`inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-medium ${tab === "eau" ? "bg-background text-foreground shadow" : "text-muted-foreground"}`}>
          <Droplet className="h-3.5 w-3.5" /> Eau
        </button>
      </div>
      {tab === "sol" ? <SolPanel key={parcelId} parcelId={parcelId} canEdit={canEdit} /> : <EauPanel key={parcelId} parcelId={parcelId} canEdit={canEdit} />}
    </div>
  );
}

function SolPanel({ parcelId, canEdit }: { parcelId: string; canEdit: boolean }) {
  const records = useModuleRecords<SolRecord>(parcelId, "analyse-sol");
  const { add, remove } = useModuleActions();
  const initial = useMemo(() => SOL_PAR_PARCELLE[parcelId] ?? null, [parcelId]);
  const [form, setForm] = useState<SolAnalyse>(
    initial ?? ({ date: "" } as SolAnalyse),
  );
  const [extras, setExtras] = useState<Extra[]>([]);

  const fields: (keyof SolAnalyse)[] = [
    "date", "argile", "limon", "sable", "ph", "ce", "tds",
    "calcaireTotal", "calcaireActif", "matiereOrg", "azote",
    "phosphore", "potassium", "calcium", "sodium", "cec",
    "fer", "cuivre", "zinc", "mgo", "notes",
  ];

  function save() {
    if (!form.date.trim()) return;
    add(parcelId, "analyse-sol", { ...form, extras, agroQualification: initial ? "INDICATIF" : "A_VERIFIER" });
    setExtras([]);
  }

  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Analyse de sol</h3>
            {initial && <span className="text-[11px] text-muted-foreground">Copie indicative préremplie, non mesurée et non attestée</span>}
          </div>
          <p className="text-xs text-muted-foreground">Saisie historique non qualifiée. La date, la nature de la date, les unités affichées par le formulaire et la provenance doivent être vérifiées avant toute utilisation; enregistrement cloud non confirmé par cet écran.</p>
          <div className="grid grid-cols-2 gap-2">
            {fields.map((f) => (
              <label key={f} className="text-xs text-muted-foreground">
                {SOL_LABELS[f]}
                <input
                  value={(form[f] as string) ?? ""}
                  onChange={(e) => setForm({ ...form, [f]: e.target.value })}
                  className="mt-0.5 w-full rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
                />
              </label>
            ))}
          </div>
          <div className="space-y-2">
            {extras.map((x, i) => (
              <div key={i} className="grid grid-cols-12 gap-2">
                <input value={x.name} onChange={(e) => setExtras((a) => a.map((it, idx) => idx === i ? { ...it, name: e.target.value } : it))}
                  placeholder="Paramètre" className="col-span-6 rounded border border-input bg-background px-2 py-1 text-sm" />
                <input value={x.value} onChange={(e) => setExtras((a) => a.map((it, idx) => idx === i ? { ...it, value: e.target.value } : it))}
                  placeholder="Valeur" className="col-span-5 rounded border border-input bg-background px-2 py-1 text-sm" />
                <button onClick={() => setExtras((a) => a.filter((_, idx) => idx !== i))} className="col-span-1 text-muted-foreground hover:text-destructive">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <button onClick={() => setExtras((a) => [...a, { name: "", value: "" }])}
              className="inline-flex items-center gap-1 rounded-md border border-dashed border-input px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
              <Plus className="h-3.5 w-3.5" /> Nouveau paramètre
            </button>
          </div>
          <div className="flex justify-end">
            <button onClick={save} disabled={!form.date.trim()} className="inline-flex items-center gap-1 rounded-md bg-primary disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-primary-foreground">
              <Save className="h-3.5 w-3.5" /> Enregistrer
            </button>
          </div>
        </div>
      )}
      {initial&&<IndicativeReference record={initial} labels={SOL_LABELS} kind="sol"/>}
      <ArchiveList records={records} onRemove={(id) => remove(parcelId, "analyse-sol", id)} canEdit={canEdit}
        labels={SOL_LABELS} kind="sol" parcelId={parcelId}/>
    </div>
  );
}

function EauPanel({ parcelId, canEdit }: { parcelId: string; canEdit: boolean }) {
  const records = useModuleRecords<EauRecord>(parcelId, "analyse-eau");
  const { add, remove } = useModuleActions();
  const [form, setForm] = useState<EauAnalyse>({
    date:"",source:"",ph:"",ce:"",tds:"",chlorure:"",bicarbonate:"",
    sodium:"",potassium:"",calcium:"",magnesium:""
  });
  const [usesIndication, setUsesIndication] = useState(false);
  const [extras, setExtras] = useState<Extra[]>([]);

  const fields: (keyof EauAnalyse)[] = [
    "date", "source", "ph", "ce", "tds", "chlorure", "bicarbonate",
    "sodium", "potassium", "calcium", "magnesium",
  ];

  function save() {
    if (!form.date.trim()) return;
    add(parcelId, "analyse-eau", { ...form, extras, agroQualification: usesIndication ? "INDICATIF" : "A_VERIFIER" });
    setExtras([]);
  }

  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <h3 className="text-sm font-semibold">Analyse d'eau</h3>
          <p className="text-xs text-muted-foreground">Forage 1 : référence indicative non reliée automatiquement à cette parcelle. Aucun mélange ou volume mesuré n’est imputé.</p>
          <button onClick={() => { setForm({...EAU_DEFAULT}); setUsesIndication(true); }} className="text-xs underline">Afficher le préremplissage indicatif (Forage 1)</button>
          <p className="text-xs text-muted-foreground">Saisie historique non qualifiée. La date, la nature de la date, les unités affichées par le formulaire et la provenance doivent être vérifiées avant toute utilisation; enregistrement cloud non confirmé par cet écran.</p>
          <div className="grid grid-cols-2 gap-2">
            {fields.map((f) => (
              <label key={f} className="text-xs text-muted-foreground">
                {EAU_LABELS[f]}
                <input
                  value={(form[f] as string) ?? ""}
                  onChange={(e) => setForm({ ...form, [f]: e.target.value })}
                  className="mt-0.5 w-full rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
                />
              </label>
            ))}
          </div>
          <div className="space-y-2">
            {extras.map((x, i) => (
              <div key={i} className="grid grid-cols-12 gap-2">
                <input value={x.name} onChange={(e) => setExtras((a) => a.map((it, idx) => idx === i ? { ...it, name: e.target.value } : it))}
                  placeholder="Paramètre" className="col-span-6 rounded border border-input bg-background px-2 py-1 text-sm" />
                <input value={x.value} onChange={(e) => setExtras((a) => a.map((it, idx) => idx === i ? { ...it, value: e.target.value } : it))}
                  placeholder="Valeur" className="col-span-5 rounded border border-input bg-background px-2 py-1 text-sm" />
                <button onClick={() => setExtras((a) => a.filter((_, idx) => idx !== i))} className="col-span-1 text-muted-foreground hover:text-destructive">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <button onClick={() => setExtras((a) => [...a, { name: "", value: "" }])}
              className="inline-flex items-center gap-1 rounded-md border border-dashed border-input px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
              <Plus className="h-3.5 w-3.5" /> Nouveau paramètre
            </button>
          </div>
          <div className="flex justify-end">
            <button onClick={save} disabled={!form.date.trim()} className="inline-flex items-center gap-1 rounded-md bg-primary disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-primary-foreground">
              <Save className="h-3.5 w-3.5" /> Enregistrer
            </button>
          </div>
        </div>
      )}
      <IndicativeReference record={EAU_DEFAULT} labels={EAU_LABELS} kind="eau"/>
      <ArchiveList records={records} onRemove={(id) => remove(parcelId, "analyse-eau", id)} canEdit={canEdit}
        labels={EAU_LABELS} kind="eau" parcelId={parcelId}/>
    </div>
  );
}

function ArchiveList({
  records,onRemove,canEdit,labels,kind,parcelId,
}: {
  records: unknown[];
  onRemove: (id: string) => void;
  canEdit: boolean;
  labels: Record<string, string>;
  kind:"sol"|"eau";
  parcelId:string;
}) {
  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-center gap-2 border-b px-4 py-2 text-sm font-semibold">
        <History className="h-4 w-4" /> Archive disponible ({records.length})
      </div>
      <p role="status" className="px-4 py-2 text-xs">Archive non qualifiée : couverture du stockage non attestée. Dossier {parcelId} (ancien classement), {kind==="sol"?"identité échantillon/parcelle non vérifiée.":"pas de liaison vérifiée à un puits ou parcelle ni mélange/volume mesuré."}</p>
      {records.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">Aucune ligne disponible — absence d’analyse non attestée.</p>
      ) : (
        <ul className="divide-y">
          {records.map((value,index) => {
            const r=recordObject(value);
            if(!r)return <li key={index} className="px-4 py-3">Ligne brute non qualifiée : {rawText(value)}</li>;
            return <li key={index} className="px-4 py-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium">{dateRecorded(r.date)}</span>
                {canEdit&&typeof r.id==="string"&&r.id&&(
                  <button onClick={()=>onRemove(r.id as string)} className="text-muted-foreground hover:text-destructive" aria-label="Supprimer l’enregistrement">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <RawAnalysisFields record={r} labels={labels}/>
            </li>;
          })}
        </ul>
      )}
    </div>
  );
}
