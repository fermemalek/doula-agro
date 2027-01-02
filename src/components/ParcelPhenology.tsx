import type { Parcel } from "@/data/parcels";
import { PHENOLOGICAL_STAGES } from "@/lib/phyto/database";
import { useTranslation } from "@/lib/i18n";

type Entry = { label: string; role: "main" | "pollinator"; qualified: boolean };

const safeText = (value: unknown): string => typeof value === "string" ? value : "";
const normalize = (value: unknown) => safeText(value)
  .normalize("NFD").replace(/[\u0300-\u036f®]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
const count = (value: unknown) => {
  const raw = safeText(value).trim();
  return /^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)$/.test(raw) ? Number(raw.replace(/\s/g, "")) : null;
};
const olive = new Map([["chemlal", "Chamlal"], ["chamlal", "Chamlal"], ["ferkani", "Ferkani"], ["farkani", "Ferkani"]]);
const apple = new Map([["gala one", "Gala One®"], ["golden delicious", "Golden Delicious"], ["granny smith", "Granny Smith"]]);
const nectarine = new Map([["nablara", "Nablara"], ["redix 25", "Redix® 25"]]);

export function declaredPhaseVarieties(parcel: Parcel): Entry[] {
  const { type, info, name, id } = parcel;
  if (type === "vide" || id === "brisevent") return [];
  const entries: Entry[] = [];
  const add = (label: unknown, role: Entry["role"], qualified: boolean) => {
    const safeLabel = safeText(label).trim();
    if (safeLabel) entries.push({ label: safeLabel, role, qualified });
  };
  const raw = normalize(info.espece);
  if (type === "olivier") {
    const parts = raw.split("/").map(v => olive.get(v.trim()));
    if (parts.length === 2 && parts[0] === "Chamlal" && parts[1] === "Ferkani") {
      const counts = safeText(info.nbArbres).trim().split("/").map(count);
      if ((counts.length === 1 || counts.length === 2) && counts.every(v => v !== null)) {
        if ((counts[0] ?? 0) > 0) add(parts[0], "main", true);
        if ((counts[1] ?? 0) > 0) add(parts[1], "main", true);
      } else add(info.espece, "main", false);
    } else if (parts.length === 1 && parts[0]) {
      add(parts[0], "main", (count(info.nbArbres) ?? 0) > 0);
    } else if (raw && raw !== "olivier") add(info.espece, "main", false);
  } else if (type === "pommier") {
    if (raw && raw !== "pommier") add(apple.get(raw) ?? info.espece, "main", apple.has(raw));
    for (const [label, quantity] of [[info.pollin1Espece, info.pollin1Nb], [info.pollin2Espece, info.pollin2Nb]]) {
      if (safeText(label).trim()) {
        const recognized = apple.get(normalize(label));
        add(recognized ?? label, "pollinator", Boolean(recognized && (count(quantity ?? "") ?? 0) > 0));
      }
    }
  } else if (type === "nectarine") {
    const explicit = nectarine.get(raw);
    const named = nectarine.get(normalize(name));
    if (explicit && (!named || named === explicit)) add(explicit, "main", true);
    else if (!explicit && typeof info.espece === "string" && (!raw || raw === "nectarine" || raw === "nectarinier")) add(named, "main", Boolean(named));
    else add([safeText(info.espece), named].filter(Boolean).join(" / "), "main", false);
  }
  // A duplicate declaration does not prove a second variety or its role.
  return entries.filter((entry, i) => !entries.slice(0, i).some(other => normalize(other.label) === normalize(entry.label) && other.role === entry.role && other.qualified === entry.qualified));
}

export function phaseReference(parcel: Parcel) {
  if (parcel.type === "vide" || parcel.id === "brisevent") return [];
  return PHENOLOGICAL_STAGES.filter(stage => parcel.type !== "olivier" || stage.id !== "chute_feuilles");
}

export function ParcelPhenology({ parcel }: { parcel: Parcel }) {
  const { lang } = useTranslation();
  const ar = lang === "ar";
  const label = (fr: string, arabic: string) => ar ? arabic : fr;
  const stages = phaseReference(parcel);
  const entries = declaredPhaseVarieties(parcel);
  const title = label("Phases phénologiques", "المراحل الفينولوجية");
  const species = parcel.type === "olivier" ? label("Olivier", "الزيتون") : parcel.type === "pommier" ? label("Pommier", "التفاح") : label("Nectarinier", "النكتارين");
  const stageList = () => <ol className="list-decimal space-y-1 ps-6 text-sm">{stages.map(stage => <li key={stage.id} data-phase-code={stage.id}>{ar ? stage.labelAr : stage.labelFr}</li>)}</ol>;
  return <section className="mt-4 space-y-3 rounded-xl border bg-card p-3" aria-label={title}>
    <h2 className="font-semibold">{title}</h2>
    {!stages.length ? <p className="text-sm text-muted-foreground">{label("Aucune culture qualifiée : référentiel non renseigné.", "لا توجد زراعة مؤكدة: المرجع غير محدد.")}</p> : <>
      <p className="text-xs text-muted-foreground">{label("Intitulés de référence du catalogue phytosanitaire. Dates, stade observé et besoins en froid par variété non renseignés dans cette fiche. Aucun calendrier réel n'est déduit.", "أسماء المراحل من المرجع الوقائي. تواريخ المراحل والمرحلة المرصودة واحتياجات البرودة حسب الصنف غير مسجلة في هذه البطاقة. لا يتم استنتاج جدول زمني فعلي.")}</p>
      {!entries.some(entry => entry.qualified && entry.role === "main") && <div className="rounded border p-2">
        <h3 className="font-medium">{species} · {label("Référence générale, variété à confirmer", "مرجع عام، الصنف بحاجة للتأكيد")}</h3>{stageList()}
      </div>}
      {entries.map((entry, i) => <div className="rounded border p-2" key={i}>
        <h3 className="font-medium">{entry.label} · {entry.role === "pollinator" ? label("Pollinisateur déclaré", "ملقح مصرح به") : label("Variété déclarée", "صنف مصرح به")}</h3>
        {entry.qualified ? stageList() : <p className="text-xs text-muted-foreground">{label("À confirmer : calendrier variétal non qualifié.", "بحاجة للتأكيد: الجدول الزمني للصنف غير مؤكد.")}</p>}
      </div>)}
    </>}
  </section>;
}
