import { useMemo, useState, useEffect, useRef } from "react";
import { formatDateFR, formatDA } from "@/lib/format";
import {
  Save,
  Trash2,
  History,
  Image as ImageIcon,
  Scissors,
  Calendar,
  Flower2,
  Clock,
  Copy,
  Plus,
  Pencil,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useModuleRecords, useModuleActions } from "@/lib/modules-store";
import { useParcels } from "@/lib/parcel-store";
import { createPruningPacket, pruningSchedule } from "@/lib/farmReminderProtocol";
import {
  getVarietyProfileForParcel,
  deleteVarietyCampaignRecord,
  computePruningToBloomDays,
} from "@/lib/chilling/varietiesConfig";

import { FARM_LINK_ENABLED, farmQueueForSession, flushFarmQueue, flushFarmRevisions, pairFarmDevice, revokeFarmDevice } from "@/lib/farmReminderPairing";
import { useRole } from "@/lib/role";
import { FarmRevisionQueue, type RevisionEntry } from "@/lib/farmRevisionQueue";
import type { FarmReminderQueue, QueueEntry } from "@/lib/farmReminderQueue";

type TailleRecord = {
  id: string;
  createdAt: number;
  date: string;
  typeTaille: string;
  finHeure?: string;
  secteur?: string;
  mainOeuvre: string;
  equipements: string;
  total?: number;
  notes: string;
  photo?: string;
};

const TYPES_TAILLE = [
  "Taille de formation / تقليم التكوين",
  "Taille de fructification / تقليم الإثمار",
  "Taille de rajeunissement / تقليم التشبيب",
  "Taille de nettoyage / تقليم التنظيف",
  "Autre / آخر",
];

export function TailleModule({ parcelId, canEdit }: { parcelId: string; canEdit: boolean }) {
  const records = useModuleRecords<TailleRecord>(parcelId, "taille");
  const { add, update, remove } = useModuleActions();
  const parcels = useParcels();
  const parcel = useMemo(() => parcels.find((p) => p.id === parcelId), [parcels, parcelId]);
  const [catalogTick, setCatalogTick] = useState(0);
  const {userId,realRole}=useRole();
  const [queue, setQueue] = useState<FarmReminderQueue|null>(null);
  const [queueRows, setQueueRows] = useState<QueueEntry[]>([]);
  const [revisionRows,setRevisionRows]=useState<RevisionEntry[]>([]);
  const revisions=useMemo(()=>queue?new FarmRevisionQueue(localStorage,queue.uid):null,[queue]);
  const revisionEnabled=FARM_LINK_ENABLED&&import.meta.env.VITE_FARM_LINK_REVISION_CANDIDATE==="true";
  const [pairCode,setPairCode] = useState("");
  const currentOwner=useRef(userId);currentOwner.current=userId;
  const warned = useRef(new Set<string>());
  useEffect(()=>{
    setPairCode("");
    if(!FARM_LINK_ENABLED||!canEdit||realRole!=="admin"||!userId){setQueue(null);setQueueRows([]);return;}
    let active=true;
    void farmQueueForSession(userId).then(q=>{if(active){setQueue(q);setQueueRows(q?.list()??[]);}});
    return ()=>{active=false;};
  },[canEdit,userId,realRole]);
  useEffect(()=>{
    if(!queue)return;
    let active=true;
    const tick=async()=>{
      // H+4/H+6 local fallback while the AG page is open.
      const rows=queue.list(); if(active)setQueueRows(rows);
      for(const row of rows.filter(x=>x.state!=="review"&&x.state!=="received")){
        const schedule=pruningSchedule(row.packet),phase=Date.now()>=schedule.deadlineMs?"H+6":Date.now()>=schedule.warningMs?"H+4":"";
        const key=row.packet.sourceId+phase;
        if(phase&&!warned.current.has(key)){warned.current.add(key);toast.warning(phase+" : "+schedule.title+" — livraison non confirmée");}
      }
      if(navigator.onLine){await flushFarmQueue(queue);if(active)setQueueRows(queue.list());
        if(revisionEnabled&&revisions){await flushFarmRevisions(revisions);if(active)setRevisionRows(revisions.list());}
      }else if(active&&revisions)setRevisionRows(revisions.list());
    };
    void tick();const timer=setInterval(tick,15000);
    window.addEventListener("online",tick);document.addEventListener("visibilitychange",tick);
    return()=>{active=false;clearInterval(timer);window.removeEventListener("online",tick);document.removeEventListener("visibilitychange",tick);};
  },[queue,revisions,revisionEnabled]);
  const varietyProfile = useMemo(() => {
    void catalogTick;
    return getVarietyProfileForParcel(parcel);
  }, [parcel, catalogTick]);

  // Ouverture du formulaire "Nouvelle session de taille" au clic sur + Ajouter ou Modifier
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [f, setF] = useState({
    date: "",
    finHeure: "",
    secteur: "",
    typeTaille: TYPES_TAILLE[0],
    mainOeuvre: "",
    equipements: "",
    notes: "",
    photo: undefined as string | undefined,
  });

  const charges = (parseFloat(f.mainOeuvre) || 0) + (parseFloat(f.equipements) || 0);

  function resetForm() {
    setEditingId(null);
    setF({
      date: "",
      finHeure: "",
      secteur: "",
      typeTaille: TYPES_TAILLE[0],
      mainOeuvre: "",
      equipements: "",
      notes: "",
      photo: undefined,
    });
  }

  function openNewForm() {
    resetForm();
    setFormOpen(true);
  }

  function openEditRecord(r: TailleRecord) {
    setEditingId(r.id);
    const linked=queue?.list().find(x=>x.packet.sourceId===r.id);
    const baseline=linked&&revisionEnabled?revisions?.baseline(linked.packet):null;
    setF({
      date: baseline?.endDate || r.date || "",
      finHeure: baseline?.endTime || r.finHeure || "",
      secteur: baseline?.sector || r.secteur || "",
      typeTaille: r.typeTaille || TYPES_TAILLE[0],
      mainOeuvre: r.mainOeuvre || "",
      equipements: r.equipements || "",
      notes: r.notes || "",
      photo: r.photo,
    });
    setFormOpen(true);
  }

  function handleDeleteCampaign(year: number) {
    if (!varietyProfile) return;
    if (!window.confirm(`Supprimer l'historique de taille de la campagne ${year} ?`)) return;
    deleteVarietyCampaignRecord(varietyProfile.id, year);
    setCatalogTick((n) => n + 1);
    toast.success(`Campagne ${year} supprimée.`);
  }

  function onPhoto(file?: File) {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => setF((p) => ({ ...p, photo: r.result as string }));
    r.readAsDataURL(file);
  }

  function save() {
    if (!f.date || !f.typeTaille) return;
    const payload = {
      ...f,
      total: charges,
    };
    if (editingId) {
      const linked=queue?.list().find(x=>x.packet.sourceId===editingId);
      const baseline=linked&&revisionEnabled?revisions?.baseline(linked.packet):linked?.packet;
      if(linked&&revisionEnabled&&!baseline){toast.error("Rappel annulé : créer une nouvelle intervention si nécessaire");return;}
      if(linked && baseline && (baseline.endDate!==f.date||baseline.endTime!==f.finHeure||baseline.sector!==f.secteur)){
        if(revisionEnabled&&revisions){
          if(!window.confirm("Envoyer une correction à Assistant Mémoire ? L’ancienne échéance reste active jusqu’à confirmation."))return;
          try{
            revisions.request(linked.packet,"correct",createPruningPacket({sourceId:editingId,parcelId,sector:f.secteur,endDate:f.date,endTime:f.finHeure}));
            setRevisionRows(revisions.list());void flushFarmRevisions(revisions).then(()=>setRevisionRows(revisions.list()));
            toast.success("Correction en attente de validation AM");resetForm();setFormOpen(false);return;
          }catch(err){toast.error(String(err));return;}
        }
        if(!window.confirm("Ce rappel est lié à Assistant Mémoire. Conserver son échéance et signaler cette correction pour validation manuelle ?"))return;
        queue?.markReview(editingId,"Correction à valider dans les deux applications");setQueueRows(queue?.list()??[]);
      }
      update(parcelId, "taille", editingId, payload);
      toast.success("Session de taille mise à jour !");
    } else {
      const id=crypto.randomUUID();
      add(parcelId, "taille", {...payload,id});
      if(FARM_LINK_ENABLED && realRole==="admin" && f.finHeure && f.secteur){
        try{
          if(!queue)throw new Error("Compte non jumelé : rappel non livré. Exporter le fichier.");
          queue.enqueue(createPruningPacket({sourceId:id,parcelId,sector:f.secteur,endDate:f.date,endTime:f.finHeure}));
          setQueueRows(queue.list());void flushFarmQueue(queue).then(()=>setQueueRows(queue.list()));
        }catch(err){toast.error(err instanceof Error?err.message:"Rappel non livré : exporter le fichier.");}
      }
      toast.success("Session de taille enregistrée !");
    }
    resetForm();
    setFormOpen(false);
  }

  function exportReminder(r: TailleRecord) {
    try {
      const packet = createPruningPacket({
        sourceId: r.id, parcelId, sector: r.secteur || "",
        endDate: r.date, endTime: r.finHeure || "",
      });
      const { due } = pruningSchedule(packet);
      const url = URL.createObjectURL(new Blob([JSON.stringify(packet, null, 2)], {type: "application/json"}));
      const a = document.createElement("a");
      a.href = url; a.download = `FM-rappel-taille-${r.id}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`Rappel exporté : échéance ${due.date} à ${due.time}. À importer dans Assistant Mémoire.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rappel non exporté");
    }
  }

  const cls = "rounded border border-input bg-background px-2 py-1 text-sm w-full";

  return (
    <div className="space-y-4">
      {FARM_LINK_ENABLED && canEdit && realRole==="admin" && <section className="rounded border p-3 text-sm space-y-2">
        <h3 className="font-bold">Liaison Assistant Mémoire — essai isolé</h3>
        <p>Fin réelle + secteur : mise en file durable. « Reçu » uniquement après accusé du téléphone. Sans réseau, conserver le rappel local ; alertes ici seulement tant que cette page est ouverte.</p>
        <button type="button" className="rounded border p-2" onClick={async()=>{try{const uid=userId;const code=await pairFarmDevice();if(currentOwner.current===uid)setPairCode(code);}catch(err){toast.error(String(err));}}}>Jumeler un téléphone</button>
        <button type="button" className="rounded border p-2 ml-2" onClick={async()=>{if(!window.confirm("Révoquer l'accès agricole de ce téléphone ?"))return;try{await revokeFarmDevice();setPairCode("");toast.success("Accès révoqué");}catch(err){toast.error(String(err));}}}>Révoquer le jumelage</button>
        {pairCode&&<div><p>Code privé valable 30 jours. Ne pas partager hors du téléphone à jumeler.</p><input aria-label="Code de jumelage privé" readOnly value={pairCode} className="w-full font-mono"/><button onClick={()=>setPairCode("")}>Masquer</button></div>}
        {revisionEnabled&&revisionRows.filter(r=>r.event.oldPacket.parcelId===parcelId).map(r=><p key={r.event.requestId} className="font-semibold">{r.event.action==="correct"?"Correction":"Annulation"} v{r.event.revision} · {r.event.oldPacket.sector} — {r.state==="accepted"?"Validée dans AM":r.state==="rejected"?"Refusée dans AM":"Décision AM en attente"} {r.event.newPacket?" · échéance proposée "+pruningSchedule(r.event.newPacket).due.time:""} {r.error||""}</p>)}
        {queueRows.filter(r=>r.packet.parcelId===parcelId).map(r=><p key={r.packet.sourceId}>{r.packet.sector} — {r.state==="received"?"Reçu par Assistant Mémoire":r.state==="sent"?"Publié, réception non confirmée":r.state==="review"?"Révision manuelle requise":"Non livré"} · échéance {pruningSchedule(r.packet).due.time} {r.error||""}</p>)}
      </section>}
      {/* Historique de taille issu du référentiel variétal de l'espèce */}
      {varietyProfile && (
        <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/15 pb-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-primary flex items-center gap-1.5">
              <Calendar className="h-4 w-4" />
              <span>
                {varietyProfile.icon} Historique des tailles — {varietyProfile.nameFr}
              </span>
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-muted-foreground">
                {varietyProfile.campaignHistory.filter((h) => h.pruningDate).length} campagne
                {varietyProfile.campaignHistory.filter((h) => h.pruningDate).length > 1 ? "s" : ""}
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => (formOpen ? (setFormOpen(false), resetForm()) : openNewForm())}
                  className="inline-flex items-center gap-1 rounded-lg bg-primary text-primary-foreground px-2.5 py-1 text-[10px] font-bold hover:opacity-90 transition cursor-pointer"
                >
                  {formOpen ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                  <span>{formOpen ? "Fermer" : "Ajouter"}</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {[...varietyProfile.campaignHistory]
              .sort((a, b) => b.year - a.year)
              .filter((h) => h.pruningDate)
              .map((h) => {
                const delay = computePruningToBloomDays(h.pruningDate, h.bloomStartDate);
                return (
                  <div key={h.year} className="rounded-xl border bg-card p-3 text-xs space-y-1.5 shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-primary text-primary-foreground font-black text-[10px] px-2 py-0.5">
                          {h.year}
                        </span>
                        <span className="font-bold text-foreground flex items-center gap-1">
                          <Scissors className="h-3.5 w-3.5 text-primary" />
                          Taille : <span dir="ltr" className="font-mono">{h.pruningDate}</span>
                        </span>
                        {h.bloomStartDate && (
                          <span className="text-muted-foreground flex items-center gap-1">
                            <Flower2 className="h-3.5 w-3.5 text-rose-500" />
                            Floraison : <span dir="ltr" className="font-mono font-semibold text-foreground">{h.bloomStartDate}</span>
                          </span>
                        )}
                        {delay !== null && (
                          <span className="rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 font-bold text-[10px] px-2 py-0.5 inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            Délai taille → floraison : {delay} j
                          </span>
                        )}
                      </div>
                      {canEdit && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setF((prev) => ({
                                ...prev,
                                date: h.pruningDate || prev.date,
                                notes: h.notes || prev.notes,
                              }));
                              setFormOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 hover:bg-primary/20 px-2 py-1 text-[10px] font-bold text-primary transition cursor-pointer"
                            title="Pré-remplir le formulaire"
                          >
                            <Copy className="h-3 w-3" />
                            Pré-remplir
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCampaign(h.year)}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition cursor-pointer"
                            title="Supprimer cette campagne"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    {h.notes && (
                      <p className="text-[11px] text-muted-foreground italic bg-muted/40 rounded-lg px-2.5 py-1.5">
                        « {h.notes} »
                      </p>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Bouton + Ajouter de secours si la parcelle n'a pas de profil variétal */}
      {!varietyProfile && canEdit && !formOpen && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1 rounded-lg bg-primary text-primary-foreground px-3 py-1.5 text-xs font-bold hover:opacity-90 transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Ajouter une taille</span>
          </button>
        </div>
      )}

      {canEdit && formOpen && (
        <div className="space-y-3 rounded-xl border-2 border-primary/30 bg-card p-4 shadow-sm animate-in fade-in-50 duration-150">
          <div className="flex items-center justify-between border-b pb-2">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
              <Scissors className="h-4 w-4 text-primary" />
              <span>{editingId ? "Modifier la session de taille" : "Nouvelle session de taille"}</span>
            </h3>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                resetForm();
              }}
              className="p-1 rounded-lg text-muted-foreground hover:bg-muted cursor-pointer"
              aria-label="Fermer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] uppercase font-bold text-muted-foreground">Date</label>
              <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={cls} />
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-muted-foreground">Type de taille</label>
              <select value={f.typeTaille} onChange={(e) => setF({ ...f, typeTaille: e.target.value })} className={cls}>
                {TYPES_TAILLE.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-muted-foreground">Heure réelle de fin (Algérie)</label>
              <input type="time" aria-label="Heure réelle de fin" value={f.finHeure} onChange={(e) => setF({ ...f, finHeure: e.target.value })} className={cls} />
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-muted-foreground">Secteur / zone taillée</label>
              <input aria-label="Secteur taillé" value={f.secteur} maxLength={100} onChange={(e) => setF({ ...f, secteur: e.target.value })} className={cls} placeholder="Ex : secteur 1" />
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-muted-foreground">Main d&apos;œuvre (DA)</label>
              <input
                value={f.mainOeuvre}
                inputMode="decimal"
                onChange={(e) => setF({ ...f, mainOeuvre: e.target.value })}
                placeholder="Ex: 5000"
                className={cls}
              />
            </div>
            <div>
              <label className="text-[10px] uppercase font-bold text-muted-foreground">Équipements / Autres (DA)</label>
              <input
                value={f.equipements}
                inputMode="decimal"
                onChange={(e) => setF({ ...f, equipements: e.target.value })}
                placeholder="Ex: 1500"
                className={cls}
              />
            </div>
          </div>
          <div>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-dashed border-input px-2 py-1 text-xs text-muted-foreground hover:text-foreground">
              <ImageIcon className="h-3.5 w-3.5" /> {f.photo ? "Photo ajoutée" : "Photo de la taille"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => onPhoto(e.target.files?.[0])} />
            </label>
          </div>
          <textarea
            value={f.notes}
            onChange={(e) => setF({ ...f, notes: e.target.value })}
            placeholder="Notes (observations, état sanitaire des branches...)"
            className={`${cls} min-h-16 resize-y`}
          />

          <div className="space-y-1 rounded-lg bg-muted/30 p-3 text-sm">
            <div className="flex justify-between font-bold">
              <span>Coût Total de l&apos;opération</span>
              <span>{formatDA(charges, 2)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                resetForm();
              }}
              className="rounded-md border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!f.date || !f.typeTaille}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{editingId ? "Mettre à jour" : "Enregistrer"}</span>
            </button>
          </div>
        </div>
      )}

      {records.length > 0 && (() => {
        const byYear = new Map<string, number>();
        for (const r of records) {
          const y = (r.date || "").slice(0, 4) || "—";
          const ch = (parseFloat(r.mainOeuvre) || 0) + (parseFloat(r.equipements) || 0);
          byYear.set(y, (byYear.get(y) || 0) + ch);
        }
        const years = [...byYear.entries()].sort((a, b) => b[0].localeCompare(a[0]));
        const grand = records.reduce(
          (s, r) => s + (parseFloat(r.mainOeuvre) || 0) + (parseFloat(r.equipements) || 0),
          0,
        );
        return (
          <div className="rounded-xl border bg-primary/5 p-3 space-y-1">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span>Total global</span>
              <span className="text-primary">{formatDA(grand, 2)}</span>
            </div>
            <ul className="space-y-0.5 text-xs">
              {years.map(([y, t]) => (
                <li key={y} className="flex justify-between text-muted-foreground">
                  <span>Année {y}</span>
                  <span className="font-semibold text-foreground">{formatDA(t, 2)}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })()}

      <div className="rounded-xl border bg-card">
        <div className="flex items-center gap-2 border-b px-4 py-2 text-sm font-semibold">
          <History className="h-4 w-4" /> Archive des tailles ({records.length})
        </div>
        {records.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted-foreground">Aucune session enregistrée.</p>
        ) : (
          <ul className="divide-y">
            {[...records].sort((a, b) => (b.date || "").localeCompare(a.date || "")).map((r) => {
              const ch = (parseFloat(r.mainOeuvre) || 0) + (parseFloat(r.equipements) || 0);
              return (
                <li key={r.id} className="px-4 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {formatDateFR(r.date)} — {r.typeTaille.split("/")[0]}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-primary">{formatDA(ch, 2)}</span>
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditRecord(r)}
                            title="Modifier cette session"
                            className="p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const linked=queue?.list().find(x=>x.packet.sourceId===r.id);
                              if(linked){
                                if(revisionEnabled&&revisions){
                                  if(!window.confirm("Demander l’annulation dans Assistant Mémoire ? L’historique et l’alerte restent jusqu’à décision."))return;
                                  try{revisions.request(linked.packet,"cancel",null);setRevisionRows(revisions.list());void flushFarmRevisions(revisions).then(()=>setRevisionRows(revisions.list()));toast.success("Annulation en attente");}catch(err){toast.error(String(err));}
                                  return;
                                }
                                if(!window.confirm("Le rappel reçu restera actif. Signaler son annulation pour contrôle manuel avant suppression de cette session ?"))return;
                                queue?.markReview(r.id,"Annulation à valider dans Assistant Mémoire");setQueueRows(queue?.list()??[]);
                              }
                              remove(parcelId, "taille", r.id);
                            }}
                            title="Supprimer cette session"
                            className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="mt-1 flex gap-3 text-xs text-muted-foreground">
                    <span>Main d&apos;œuvre : {formatDA(parseFloat(r.mainOeuvre) || 0)}</span>
                    <span>Équipements : {formatDA(parseFloat(r.equipements) || 0)}</span>
                  </div>
                  {r.finHeure && r.secteur && <p className="mt-1 text-xs">Fin : {r.finHeure} · {r.secteur}</p>}
                  {canEdit && (
                    <button type="button" disabled={!r.finHeure || !r.secteur} onClick={() => exportReminder(r)}
                      className="mt-2 rounded border px-2 py-1 text-xs font-bold disabled:opacity-50">
                      Exporter rappel H+6 vers Assistant Mémoire
                    </button>
                  )}
                  {r.notes && <p className="mt-1 text-xs italic text-muted-foreground">{r.notes}</p>}
                  {r.photo && <img src={r.photo} alt="" className="mt-2 h-20 rounded object-cover" />}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
