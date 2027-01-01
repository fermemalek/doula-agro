import { useMemo, useState, useEffect, useRef } from "react";
import {
  AlertCircle,
  Camera,
  Droplet,
  MessageCircle,
  Settings2,
  X,
  Bug,
  Wrench,
  Trash2,
  Check,
  Save,
} from "lucide-react";
import {
  VITALITY_COLOR,
  VITALITY_LABEL,
  getTree,
  getStoredTree,
  treeKey,
  useTreeActions,
  useTrees,
  type Pollinator,
  type Problem,
  type Tree,
  type Vitality,
} from "@/lib/tree-store";
import { useParcel } from "@/lib/parcel-store";
import { useRole } from "@/lib/role";
import { supabase } from "@/integrations/supabase/client";
import { isPlanDraftCurrent, storedTreeFingerprint, PlanDraftConflictError } from "@/lib/plan-draft-guard";
import { useAlertActions, type AlertKind } from "@/lib/cloud/alerts";
import { toast } from "sonner";
import { declaredPlanDimension, explicitMeasurement, recordedPositions, MAX_PLAN_DIM } from "@/lib/parcel-plan-safety";

const ENG_PHONE_KEY = "doula-engineer-phone";
const MAX_DIM = MAX_PLAN_DIM;

export function PlanParcelleModule({
  parcelId,
  canEdit,
}: {
  parcelId: string;
  canEdit: boolean;
}) {
  const parcel = useParcel(parcelId);
  const trees = useTrees(parcelId);
  const {userId}=useRole();
  const actorRef=useRef(userId);actorRef.current=userId;
  const { update } = useTreeActions();
  const { create: createCloudAlert } = useAlertActions();

  // L = lignes (depuis nbLignes), P = arbres / ligne (depuis arbresLigne)
  const defaultL = declaredPlanDimension(parcel?.info.nbLignes);
  const defaultP = declaredPlanDimension(parcel?.info.arbresLigne);
  const [previewL, setPreviewL] = useState<string | null>(null);
  const [previewP, setPreviewP] = useState<string | null>(null);
  useEffect(() => { setPreviewL(null); setPreviewP(null); setOpenCell(null); }, [parcelId]);
  const nbL = previewL === null ? defaultL : declaredPlanDimension(previewL);
  const nbP = previewP === null ? defaultP : declaredPlanDimension(previewP);
  const confirmedGrid = defaultL !== null && defaultP !== null && nbL === defaultL && nbP === defaultP;
  const outsidePositions = useMemo(() => recordedPositions(trees).filter(({l,p}) => !confirmedGrid || l > (nbL ?? 0) || p > (nbP ?? 0)), [trees,confirmedGrid,nbL,nbP]);
  const [showSettings, setShowSettings] = useState(false);
  const [openCell, setOpenCell] = useState<{ l: number; p: number } | null>(null);

  const [engPhone, setEngPhone] = useState("");
  useEffect(() => {
    if (typeof window !== "undefined") setEngPhone(localStorage.getItem(ENG_PHONE_KEY) || "");
  }, []);
  function saveEngPhone(v: string) {
    setEngPhone(v);
    if (typeof window !== "undefined") localStorage.setItem(ENG_PHONE_KEY, v);
  }

  // Affichage inversé : lignes de la grille = P (arbre), colonnes = L (ligne)
  const grid = useMemo(() => {
    const g: { l: number; p: number; tree?: Tree }[][] = [];
    if (nbL === null || nbP === null) return g;
    for (let p = 1; p <= nbP; p++) {
      const row: { l: number; p: number; tree?: Tree }[] = [];
      for (let l = 1; l <= nbL; l++) {
        row.push({ l, p, tree: trees[treeKey(l, p)] });
      }
      g.push(row);
    }
    return g;
  }, [nbL, nbP, parcelId, trees]);

  const savingRef=useRef(false);
  const [saving,setSaving]=useState(false);
  const [alertOutcome,setAlertOutcome]=useState<"none"|"queued"|"uncertain">("none");
  useEffect(()=>setAlertOutcome("none"),[parcelId,openCell?.l,openCell?.p]);
  async function commitTree(l: number, p: number, patch: Partial<Tree>, problem: Problem | null, expectedActor:string|null, expectedFingerprint:string) {
    if (!canEdit || savingRef.current) return;
    const key=treeKey(l,p), old=getStoredTree(parcelId,key);
    const stillCurrent=()=>isPlanDraftCurrent(expectedActor,actorRef.current,expectedFingerprint,storedTreeFingerprint(getStoredTree(parcelId,key)));
    if(!stillCurrent()){toast.error("Compte ou fiche non confirmé : brouillon conservé.");return;}
    if (!old && (!confirmedGrid || l<1 || p<1 || l>(defaultL??0) || p>(defaultP??0))) { toast.error("Position non confirmée"); return; }
    savingRef.current=true;setSaving(true);
    try {
      // Check the authenticated local subject before any alert or local write.
      // The stale/unknown draft is rejected above without performing this check.
      let authenticatedActor:string|null=null;
      try{const {data}=await supabase.auth.getSession();authenticatedActor=data.session?.user?.id??null}catch{}
      if(!isPlanDraftCurrent(expectedActor,authenticatedActor,expectedFingerprint,storedTreeFingerprint(getStoredTree(parcelId,key)))||!stillCurrent()){
        toast.error("Compte ou fiche modifié : brouillon conservé ; aucune anomalie envoyée.");return;
      }
      if(problem && problem!=="aucun") {
        if(alertOutcome!=="none") { toast.error("Vérifier cette anomalie avant une nouvelle déclaration."); return; }
        const kind:AlertKind=problem === "fuite" ? "fuite" : problem === "tuyau" ? "tuyau" : "maladie";
        try {
          // Une seule soumission via la file hors ligne existante.
          await createCloudAlert.mutateAsync({parcel_id:parcelId,type:kind,comment:`Arbre L${l} • P${p}${patch.notes ? ` — ${patch.notes}` : ""}`,l,p,expected_actor_id:expectedActor!,validate_before_enqueue:stillCurrent});
          setAlertOutcome("queued");
          toast.success("Anomalie ajoutée à la file de synchronisation");
        } catch (error) {
          if(error instanceof PlanDraftConflictError){
            toast.error("Compte ou fiche modifié avant la mise en file. Aucun envoi ; brouillon conservé.");
            return;
          }
          setAlertOutcome("uncertain");
          toast.error("Anomalie non confirmée ; brouillon conservé. Vérifier la liste avant une nouvelle déclaration.");
          return;
        }
      }
      if(!stillCurrent()){toast.error("Compte ou fiche modifié : fiche locale non enregistrée. Si l’anomalie a été mise en file, ne pas la relancer ; vérifier son état.");return;}
      try {
        // Une anomalie seule sur position non observée ne crée jamais un arbre fictif.
        if(Object.keys(patch).length || old && problem) {
          update(parcelId,key,problem ? {...patch,problem} : patch);
          toast.info("Fiche enregistrée localement ; synchronisation à confirmer");
        }
        setOpenCell(null);
      } catch {
        toast.error("Fiche locale non confirmée ; brouillon conservé.");
      }
    } finally { savingRef.current=false;setSaving(false); }
  }

  function whatsappMessage(l: number, p: number, tree: Tree) {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const link = `${origin}/parcelle/${parcelId}`;
    return (
      `🌳 Alerte Maladie\n` +
      `Parcelle : ${parcel?.name || parcelId}\n` +
      `Position : L${l} • P${p}\n` +
      `Hauteur : ${tree.heightCm || "?"} · Tronc : ${tree.trunkMm || "?"} (unités historiques à confirmer)\n` +
      `Fiche : ${link}`
    );
  }

  function whatsappUrl(l: number, p: number, tree: Tree) {
    const phone = (engPhone || "").replace(/\D/g, "");
    return `https://wa.me/${phone}?text=${encodeURIComponent(whatsappMessage(l, p, tree))}`;
  }

  async function copyWhatsapp(l: number, p: number, tree: Tree) {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(whatsappMessage(l, p, tree));
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2">
        <div className="text-xs text-muted-foreground">
          {nbL !== null && nbP !== null ? `Matrice ${nbP} P × ${nbL} L` : "Dimensions à renseigner dans les Infos de la parcelle"} · cases grises : positions non observées
        </div>
        <button
          onClick={() => setShowSettings((v) => !v)}
          className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground hover:bg-accent"
        >
          <Settings2 className="h-3.5 w-3.5" /> Réglages
        </button>
      </div>

      {showSettings && (
        <div className="grid grid-cols-1 gap-2 rounded-xl border bg-card p-3 sm:grid-cols-3">
          <label className="text-xs text-muted-foreground">
            Lignes (L) — max {MAX_DIM}
            <input
              type="number"
              min={1}
              max={MAX_DIM}
              value={previewL ?? defaultL ?? ""}
              onChange={(e) => setPreviewL(e.target.value)}
              className="mt-1 w-full rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Arbres / ligne (P) — max {MAX_DIM}
            <input
              type="number"
              min={1}
              max={MAX_DIM}
              value={previewP ?? defaultP ?? ""}
              onChange={(e) => setPreviewP(e.target.value)}
              className="mt-1 w-full rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Téléphone Ingénieur (WhatsApp)
            <input
              value={engPhone}
              onChange={(e) => saveEngPhone(e.target.value)}
              placeholder="+213..."
              className="mt-1 w-full rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
            />
          </label>
        </div>
      )}

      {!confirmedGrid && <p className="rounded border p-2 text-xs text-muted-foreground">Aperçu non confirmé : renseigner les dimensions dans Infos avant de saisir de nouvelles positions. Les fiches existantes restent visibles.</p>}
      <Legend showApplePollinators={parcel?.type === "pommier"} />

      <div className="w-full overflow-x-auto rounded-xl border bg-card p-3">
        <div className="inline-block min-w-max">
          {/* En-tête : L1, L2, ... */}
          <div className="flex">
            <div className="w-8 shrink-0" />
            {Array.from({ length: nbL ?? 0 }, (_, i) => (
              <div
                key={i}
                className="flex h-6 w-7 shrink-0 items-center justify-center text-[9px] text-muted-foreground"
              >
                L{i + 1}
              </div>
            ))}
          </div>
          {/* Lignes : P1, P2, ... */}
          {grid.map((row, ri) => (
            <div key={ri} className="flex">
              <div className="flex h-7 w-8 shrink-0 items-center justify-center text-[10px] font-semibold text-muted-foreground">
                P{ri + 1}
              </div>
              {row.map(({ l, p, tree }) => (
                <button
                  key={l}
                  onClick={() => setOpenCell({ l, p })}
                  disabled={!confirmedGrid && !tree}
                  className="relative h-7 w-7 shrink-0 border border-background disabled:opacity-50"
                  style={{ background: tree ? VITALITY_COLOR[tree.vitality] : "#9ca3af" }}
                  title={`L${l} P${p} · ${tree ? VITALITY_LABEL[tree.vitality] : "Position non observée"}`}
                >
                  {tree?.pollinator && (
                    <span className="absolute inset-0 flex items-center justify-center text-[9px] font-bold text-white drop-shadow">
                      {tree.pollinator}
                    </span>
                  )}
                  {tree && tree.problem !== "aucun" && (
                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-destructive ring-1 ring-background" />
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>

      {outsidePositions.length > 0 && <section className="rounded border p-3"><p className="text-xs font-medium">Positions enregistrées hors de la grille confirmée</p><div className="mt-2 flex flex-wrap gap-2">{outsidePositions.map(({l,p,tree})=><button key={treeKey(l,p)} type="button" className="rounded border px-2 py-1 text-xs" onClick={()=>setOpenCell({l,p})}>L{l} P{p} · {VITALITY_LABEL[tree.vitality]}</button>)}</div></section>}
      {openCell && (
        <TreeSheet
          parcelId={parcelId}
          parcelName={parcel?.name || parcelId}
          l={openCell.l}
          p={openCell.p}
          canEdit={canEdit && !saving && (confirmedGrid || Boolean(trees[treeKey(openCell.l,openCell.p)]))}
          observed={Object.hasOwn(trees,treeKey(openCell.l,openCell.p))}
          saving={saving}
          alertOutcome={alertOutcome}
          onClose={() => { if(!saving) setOpenCell(null); }}
          actorId={userId}
          onCommit={(patch, problem, expectedActor, expectedFingerprint) => { void commitTree(openCell.l, openCell.p, patch, problem, expectedActor, expectedFingerprint); }}
          whatsappUrl={whatsappUrl}
          copyWhatsapp={copyWhatsapp}
          engPhone={engPhone}
        />
      )}
    </div>
  );
}

function Legend({ showApplePollinators = false }: { showApplePollinators?: boolean }) {
  const items: { v: Vitality; desc: string }[] = [
    { v: "sain", desc: "Sain" },
    { v: "replante", desc: "Replanté" },
    { v: "faible", desc: "Faible" },
    { v: "mort", desc: "Mort" },
    { v: "oublie", desc: "Oublié" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-3 py-2 text-xs">
      {items.map((i) => (
        <span key={i.v} className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-3 w-3 rounded-sm"
            style={{ background: VITALITY_COLOR[i.v] }}
          />
          <span className="text-foreground">{i.desc}</span>
        </span>
      ))}
      {showApplePollinators && (
        <span className="ml-auto text-muted-foreground">G = Golden · S = Granny Smith · P = variété non précisée</span>
      )}
    </div>
  );
}

function TreeSheet({
  parcelId,
  parcelName,
  l,
  p,
  canEdit,
  observed,
  saving,
  alertOutcome,
  onClose,
  actorId,
  onCommit,
  whatsappUrl,
  copyWhatsapp,
  engPhone,
}: {
  parcelId: string;
  parcelName: string;
  l: number;
  p: number;
  canEdit: boolean;
  observed: boolean;
  saving: boolean;
  alertOutcome: "none" | "queued" | "uncertain";
  onClose: () => void;
  actorId: string|null;
  onCommit: (patch: Partial<Tree>, problem: Problem | null, expectedActor:string|null, expectedFingerprint:string) => void;
  whatsappUrl: (l: number, p: number, tree: Tree) => string;
  copyWhatsapp: (l: number, p: number, tree: Tree) => Promise<void>;
  engPhone: string;
}) {
  const [initial] = useState(() => getTree(parcelId, treeKey(l, p)));
  const [actorAtOpen]=useState(actorId);
  const [initialFingerprint]=useState(()=>storedTreeFingerprint(getStoredTree(parcelId,treeKey(l,p))));
  // Brouillon local — rien n'est sauvegardé tant que l'utilisateur n'a pas validé
  const [draft, setDraft] = useState<Tree>(initial);
  const [pendingProblem, setPendingProblem] = useState<Problem | null>(null);
  const [dirty, setDirty] = useState(false);
  const [observedAtOpen] = useState(observed);
  const [vitalityChosen,setVitalityChosen] = useState(observed);

  function patch(p: Partial<Tree>) {
    setDraft((d) => ({ ...d, ...p }));
    setDirty(true);
  }

  function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      patch({ photos: [...draft.photos, String(reader.result)] });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  function chooseProblem(prob: Problem) {
    setPendingProblem(prob);
    setDraft((d) => ({ ...d, problem: prob }));
    setDirty(true);
  }

  function handleValidate(withAlert=true) {
    if (!canEdit || !dirty || saving || (withAlert && alertOutcome!=="none")) return;
    const problemToCommit=withAlert ? pendingProblem : null;
    if(observed!==observedAtOpen||!isPlanDraftCurrent(actorAtOpen,actorId,initialFingerprint,storedTreeFingerprint(getStoredTree(parcelId,treeKey(l,p))))){toast.error("Le compte ou la fiche a changé : brouillon conservé ; fermer et rouvrir avant validation.");return;}
    const changed: Partial<Tree> = {};
    for (const key of ["vitality","pollinator","heightCm","trunkMm","photos","notes"] as const) {
      if (JSON.stringify(draft[key]) !== JSON.stringify(initial[key])) Object.assign(changed, { [key]: draft[key] });
    }
    if (!observedAtOpen && !vitalityChosen) {
      if (!Object.keys(changed).length && problemToCommit && problemToCommit !== "aucun") { onCommit({},problemToCommit,actorAtOpen,initialFingerprint); return; }
      toast.error("Préciser la vitalité avant de créer une fiche arbre, ou signaler seulement une anomalie."); return;
    }
    if (!observedAtOpen) changed.vitality = draft.vitality;
    for (const key of ["heightCm","trunkMm"] as const) if(changed[key] !== undefined) { const n=explicitMeasurement(changed[key]!); if(n===undefined){toast.error("Mesure invalide : saisir une valeur positive ou laisser vide.");return;} changed[key]=n===null?"":String(n); }
    onCommit(changed, problemToCommit,actorAtOpen,initialFingerprint);
  }

  const VITALITIES: Vitality[] = ["sain", "replante", "faible", "mort", "oublie"];
  const POLL: { v: Pollinator; label: string }[] = [
    { v: "", label: "—" },
    { v: "G", label: "G · Golden" },
    { v: "S", label: "S · Granny Smith" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border bg-card p-4 shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-base font-semibold text-foreground">
              Fiche arbre · L{l} • P{p}
            </h3>
            <p className="text-xs text-muted-foreground">{parcelName}</p>
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Vitalité */}
        <div className="mt-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Vitalité</p>
          <div className="flex flex-wrap gap-1.5">
            {VITALITIES.map((v) => (
              <button
                key={v}
                disabled={!canEdit}
                onClick={() => {setVitalityChosen(true);patch({ vitality: v });}}
                className={`rounded-md border px-2 py-1 text-xs font-medium ${
                  vitalityChosen && draft.vitality === v ? "border-transparent text-white" : "border-input bg-background text-foreground"
                }`}
                style={vitalityChosen && draft.vitality === v ? { background: VITALITY_COLOR[v] } : undefined}
              >
                {VITALITY_LABEL[v]}
              </button>
            ))}
          </div>
        </div>

        {/* Mesures */}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <label className="text-xs text-muted-foreground">
            Hauteur (cm) — ancienne valeur à confirmer
            <input
              disabled={!canEdit}
              inputMode="decimal"
              value={draft.heightCm}
              onChange={(e) => patch({ heightCm: e.target.value.replace(/[^0-9.,]/g, "") })}
              className="mt-1 w-full rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Diamètre tronc (mm) — ancienne valeur à confirmer
            <input
              disabled={!canEdit}
              inputMode="decimal"
              value={draft.trunkMm}
              onChange={(e) => patch({ trunkMm: e.target.value.replace(/[^0-9.,]/g, "") })}
              className="mt-1 w-full rounded border border-input bg-background px-2 py-1 text-sm text-foreground"
            />
          </label>
        </div>

        {/* Pollinisateur */}
        <div className="mt-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Pollinisateur</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {POLL.map((opt) => (
              <button
                key={opt.v || "none"}
                disabled={!canEdit}
                onClick={() => patch({ pollinator: opt.v })}
                className={`rounded-md border px-2 py-1 text-xs font-medium ${
                  draft.pollinator === opt.v
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-background text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
            {/* Custom pollinator */}
            <input
              disabled={!canEdit}
              value={!POLL.some((o) => o.v === draft.pollinator) ? draft.pollinator : ""}
              onChange={(e) => patch({ pollinator: e.target.value.slice(0, 4).toUpperCase() })}
              placeholder="+ Autre"
              className="w-20 rounded-md border border-dashed border-input bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground"
            />
          </div>
        </div>

        {/* Photos */}
        <div className="mt-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">Photos</p>
          <div className="flex flex-wrap gap-2">
            {draft.photos.map((src, i) => (
              <div key={i} className="relative">
                <img src={src} alt="" className="h-16 w-16 rounded-md object-cover" />
                {canEdit && (
                  <button
                    onClick={() =>
                      patch({ photos: draft.photos.filter((_, idx) => idx !== i) })
                    }
                    className="absolute -right-1 -top-1 rounded-full bg-destructive p-0.5 text-destructive-foreground"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            {canEdit && (
              <label className="flex h-16 w-16 cursor-pointer items-center justify-center rounded-md border border-dashed border-input text-muted-foreground hover:bg-accent">
                <Camera className="h-5 w-5" />
                <input type="file" accept="image/*" onChange={onPhoto} className="hidden" />
              </label>
            )}
          </div>
        </div>

        {/* Signaler problème */}
        <div className="mt-5 rounded-xl border bg-muted/30 p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <AlertCircle className="h-3.5 w-3.5" /> Signaler un problème
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <ProblemBtn
              active={draft.problem === "fuite"}
              icon={<Droplet className="h-3.5 w-3.5" />}
              label="Fuite"
              hint="Exécutants"
              onClick={() => chooseProblem("fuite")}
              disabled={!canEdit}
              tone="orange"
            />
            <ProblemBtn
              active={draft.problem === "tuyau"}
              icon={<Wrench className="h-3.5 w-3.5" />}
              label="Tuyau"
              hint="Exécutants"
              onClick={() => chooseProblem("tuyau")}
              disabled={!canEdit}
              tone="orange"
            />
            <ProblemBtn
              active={draft.problem === "maladie"}
              icon={<Bug className="h-3.5 w-3.5" />}
              label="Maladie"
              hint="Ingénieur"
              onClick={() => chooseProblem("maladie")}
              disabled={!canEdit}
              tone="red"
            />
            <ProblemBtn
              active={draft.problem === "aucun"}
              icon={<Check className="h-3.5 w-3.5" />}
              label="Aucun"
              hint="Annuler"
              onClick={() => chooseProblem("aucun")}
              disabled={!canEdit}
              tone="green"
            />
          </div>

          {pendingProblem === "maladie" && engPhone && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <a
                href={whatsappUrl(l, p, draft)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-md bg-[#25D366] px-3 py-2 text-xs font-semibold text-white"
              >
                <MessageCircle className="h-4 w-4" /> Ouvrir WhatsApp
              </a>
              <button
                type="button"
                onClick={() => copyWhatsapp(l, p, draft)}
                className="inline-flex items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-accent"
              >
                Copier le message
              </button>
            </div>
          )}
          {pendingProblem && pendingProblem !== "aucun" && (
            <p className="mt-2 text-xs text-muted-foreground">
              {pendingProblem === "maladie"
                ? "Une fois validée, l'anomalie est envoyée à l'ingénieur et enregistrée dans l'onglet « Anomalies »."
                : "Une fois validée, l'anomalie est envoyée aux exécutants et enregistrée dans l'onglet « Anomalies »."}
            </p>
          )}
        </div>

        {alertOutcome!=="none" && <div role="status" className="mt-3 rounded border p-2 text-xs text-muted-foreground">{alertOutcome==="queued"?"Anomalie mise en file ; la fiche arbre reste à enregistrer.":"Anomalie non confirmée. Vérifier la liste avant toute nouvelle déclaration ; brouillon conservé."}<button type="button" disabled={saving||!canEdit} className="ml-2 rounded border px-2 py-1" onClick={()=>handleValidate(false)}>Enregistrer la fiche seule</button></div>}
        {/* Actions */}
        <div className="mt-5 flex items-center justify-end gap-2 border-t pt-3">
          <button
            onClick={onClose}
            className="rounded-md border border-input bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-accent"
          >
            Annuler
          </button>
          <button
            disabled={!canEdit || !dirty || saving || alertOutcome!=="none"}
            onClick={() => handleValidate()}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> Valider
          </button>
        </div>
      </div>
    </div>
  );
}

function ProblemBtn({
  active,
  icon,
  label,
  hint,
  onClick,
  disabled,
  tone,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  hint: string;
  onClick: () => void;
  disabled: boolean;
  tone: "orange" | "red" | "green";
}) {
  const bg =
    tone === "orange"
      ? "bg-orange-500"
      : tone === "red"
      ? "bg-destructive"
      : "bg-olive-mid";
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex flex-col items-center gap-0.5 rounded-md border px-2 py-2 text-xs font-medium transition-colors ${
        active
          ? `${bg} border-transparent text-white`
          : "border-input bg-background text-foreground hover:bg-accent"
      } disabled:opacity-50`}
    >
      <span className="flex items-center gap-1">
        {icon}
        {label}
      </span>
      <span className={`text-[10px] ${active ? "text-white/80" : "text-muted-foreground"}`}>
        {hint}
      </span>
    </button>
  );
}
