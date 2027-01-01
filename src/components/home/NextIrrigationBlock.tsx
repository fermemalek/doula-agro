import { useEffect, useMemo, useState } from "react";
import { Droplet } from "lucide-react";
import { useAllModuleRecords } from "@/lib/modules-store";
import { useParcels } from "@/lib/parcel-store";
import { useTranslation } from "@/lib/i18n";
import { todayIrrigationArchive } from "@/lib/legacy-irrigation-archive";

interface IrrigRec {
  parcelId: string;
  mode: "date" | "mensuel";
  date?: string;
  duration?: string;
  dateStartHour?: string;
  month?: string;
  year?: string;
  days?: string[];
  startHour?: string;
  durationPerSession?: string;
}
function formatCountdown(seconds: number) {
  const s=Math.max(0,Math.floor(seconds));
  const pad=(n:number)=>String(n).padStart(2,"0");
  return [Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(pad).join(":");
}
export function NextIrrigationBlock() {
  const {lang}=useTranslation(),isAr=lang==="ar";
  const records=useAllModuleRecords<IrrigRec>("irrigation"),parcels=useParcels();
  const [now,setNow]=useState(Date.now);
  const schedule=useMemo(()=>todayIrrigationArchive(records as IrrigRec[],new Date(now)),[records,now]);
  useEffect(()=>{
    if(!records.length)return;
    const id=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(id);
  },[records.length]);
  return <div dir={isAr?"rtl":"ltr"} className="rounded-2xl bg-irrigation-blue p-4 text-irrigation-blue-foreground shadow-sm">
    <div className="flex items-center gap-2 text-sm font-medium opacity-90">
      <Droplet className="h-4 w-4"/><span>{isAr?"برامج الري المسجلة اليوم":"Programmes d’arrosage déclarés aujourd’hui"}</span>
    </div>
    {schedule.today.length===0&&<p className="mt-3 text-sm opacity-95">{isAr?"لا يوجد برنامج محدد لهذا اليوم.":"Aucun programme daté pour cette journée."}</p>}
    {schedule.today.map((p,i)=><div key={i} className="mt-3 space-y-1.5 border-t border-current/20 pt-2">
      <div className="text-xs opacity-80">{isAr?"القطعة":"Parcelle"}</div>
      <div className="text-lg font-semibold leading-tight">{parcels.find(x=>x.id===p.parcelId)?.name??(isAr?"قطعة غير مؤكدة":"Parcelle non identifiée")}</div>
      <div className="flex justify-between text-xs opacity-90">
        <span>{isAr?"الساعة":"Horaire"} <span dir="ltr">{p.hour??(isAr?"غير مسجلة":"non renseigné / invalide")}</span></span>
        <span>{isAr?"المدة":"Durée"} <span dir="ltr">{p.duration===null?(isAr?"غير مؤكدة":"non qualifiée"):p.duration+" h"}</span></span>
      </div>
      {p.qualified&&p.remainingSeconds!==null&&p.remainingSeconds>0 ?
        <div dir="ltr" className="font-mono text-2xl font-bold tabular-nums tracking-tight">{formatCountdown(p.remainingSeconds)}</div>:
        <p className="text-xs">{p.qualified?(isAr?"حان وقت البرنامج؛ التنفيذ غير مؤكد":"Horaire prévu atteint ; exécution non confirmée"):(isAr?"برنامج غير مؤكد":"Programme non qualifié")}</p>}
    </div>)}
    {schedule.unresolved>0&&<p role="status" className="mt-2 text-xs">{isAr?"برامج بتواريخ غير مؤكدة: ":"Programmes à dater / confirmer : "}{schedule.unresolved}</p>}
    <p className="mt-2 text-xs opacity-90">{isAr?"البرنامج لا يثبت التنفيذ أو كمية المياه أو توافق المحطة.":"Programme seul : exécution, volume et compatibilité station non confirmés."}</p>
  </div>;
}
