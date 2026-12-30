import { useEffect, useRef, useState } from "react";
import { useRole } from "@/lib/role";
import { farmQueueForSession, flushFarmQueue, flushFarmRevisions, pairFarmDevice, revokeFarmDevice } from "@/lib/farmReminderPairing";
import { FarmRevisionQueue, type RevisionEntry } from "@/lib/farmRevisionQueue";
import type { QueueEntry } from "@/lib/farmReminderQueue";
import { pruningSchedule, algeriaParts } from "@/lib/farmReminderProtocol";
import { toast } from "sonner";

export function FarmMemoryPanel({isAr}:{isAr:boolean}) {
  const { userId, realRole, role } = useRole();
  const eligible = Boolean(userId && realRole === "admin" && role === "admin");
  return eligible ? <OwnerMemory key={userId} uid={userId!} isAr={isAr}/> : null;
}
function OwnerMemory({uid,isAr}:{uid:string,isAr:boolean}) {
  const [rows,setRows]=useState<QueueEntry[]>([]);
  const [revisions,setRevisions]=useState<RevisionEntry[]>([]);
  const [pairCode,setPairCode]=useState("");
  const [ready,setReady]=useState(false);
  const [message,setMessage]=useState("");
  const mounted=useRef(true);
  const refresh=useRef<()=>void>(()=>{});
  const t=(fr:string,ar:string)=>isAr?ar:fr;
  useEffect(()=>{
    mounted.current=true;
    let stopped=false,busy=false;
    let queue:Awaited<ReturnType<typeof farmQueueForSession>>=null;
    let review:FarmRevisionQueue|null=null;
    const tick=async()=>{
      if(stopped||busy)return;busy=true;
      try{
        if(!queue) {queue=await farmQueueForSession(uid);if(queue) review=new FarmRevisionQueue(localStorage,uid);}
        if(stopped)return;
        setReady(Boolean(queue));
        if(!queue||!review)return;
        setRows(queue.list());setRevisions(review.list());
        if(navigator.onLine) {
          await flushFarmQueue(queue);
          if(import.meta.env.VITE_FARM_LINK_REVISION_CANDIDATE==="true")await flushFarmRevisions(review);
          if(!stopped){setRows(queue.list());setRevisions(review.list());}
        }
      }catch{if(!stopped)setMessage(t("Liaison non confirmée. Les rappels locaux sont conservés.","الاتصال غير مؤكد. تم الاحتفاظ بالتذكيرات المحلية."));}
      finally {busy=false;}
    };
    refresh.current=()=>void tick();
    void tick();const timer=setInterval(tick,15000);
    window.addEventListener("online",tick);document.addEventListener("visibilitychange",tick);
    return()=>{mounted.current=false;stopped=true;clearInterval(timer);window.removeEventListener("online",tick);document.removeEventListener("visibilitychange",tick);};
  },[uid,isAr]);
  const status=(r:QueueEntry)=>r.state==="received"?t("Reçu par Assistant Mémoire","استلمه مساعد الذاكرة"):r.state==="sent"?t("Publié, réception non confirmée","أرسل، الاستلام غير مؤكد"):r.state==="review"?t("Révision manuelle requise","مراجعة يدوية مطلوبة"):t("En attente de transmission","بانتظار الإرسال");
  return <section className="mb-4 rounded-2xl border border-primary/30 bg-card p-4 space-y-3" aria-label="Assistant Mémoire">
    <div><h2 className="text-lg font-bold">{t("Assistant Mémoire","مساعد الذاكرة")}</h2><p className="text-xs text-muted-foreground">{t("Rappels agricoles liés · essai isolé · saisie écrite ci-dessous","تذكيرات المزرعة · اختبار معزول · الإدخال الكتابي أدناه")}</p></div>
    <p className="text-sm">{t("La réception par le téléphone est confirmée seulement après son accusé. Ne partage pas le code de jumelage.","يتم تأكيد الاستلام فقط بعد إقرار الهاتف. لا تشارك رمز الربط.")}</p>
    <div className="flex flex-wrap gap-2">
      <button disabled={!ready} className="rounded-lg border p-2" onClick={async()=>{try{const code=await pairFarmDevice();if(mounted.current)setPairCode(code);}catch{if(mounted.current)toast.error(t("Jumelage non confirmé","الربط غير مؤكد"));}}}>{t("Jumeler un téléphone","ربط الهاتف")}</button>
      <button disabled={!ready} className="rounded-lg border p-2" onClick={async()=>{if(!confirm(t("Révoquer le jumelage de ce téléphone ?","إلغاء ربط الهاتف؟")))return;try{await revokeFarmDevice();if(mounted.current){setPairCode("");toast.success(t("Accès révoqué","تم إلغاء الربط"));}}catch{if(mounted.current)toast.error(t("Révocation non confirmée","الإلغاء غير مؤكد"));}}}>{t("Révoquer le jumelage","إلغاء الربط")}</button>
      <button className="rounded-lg border p-2" onClick={()=>refresh.current()}>{t("Actualiser","تحديث")}</button>
    </div>
    {pairCode&&<div className="space-y-1"><input readOnly aria-label="Code de jumelage privé" value={pairCode} className="w-full rounded border p-2 font-mono"/><button onClick={()=>setPairCode("")}>{t("Masquer","إخفاء")}</button></div>}
    {!ready&&<p className="text-sm">{t("Liaison non authentifiée. Aucun rappel transmis.","الربط غير مصادق عليه. لم يرسل أي تذكير.")}</p>}{message&&<p role="status">{message}</p>}
    {ready&&rows.length===0&&<p className="text-sm">{t("Aucun rappel de taille lié pour le moment.","لا يوجد تذكير تقليم مرتبط حالياً.")}</p>}
    <ul className="space-y-2">{rows.map(r=>{
      const related=revisions.filter(x=>x.event.oldPacket.sourceId===r.packet.sourceId).sort((a,b)=>b.event.revision-a.event.revision);
      const accepted=related.find(x=>x.state==="accepted");
      const cancelled=accepted?.event.action==="cancel";
      const packet=accepted?.event.newPacket??r.packet;const schedule=pruningSchedule(packet);
      const warning=algeriaParts(schedule.warningMs);
      return <li key={r.packet.sourceId} className="rounded-xl border p-3 text-sm">
        <p className="font-semibold">{packet.parcelId.toUpperCase()} · {packet.sector}</p>
        <p>{cancelled?t("Annulé dans AM (pas réalisé)","ألغي في مساعد الذاكرة (لم ينفذ)"):status(r)}</p>
        {!cancelled&&<><p>{t("Préalerte H+4","تنبيه +4 ساعات")} : {warning.date} {warning.time}</p><p>{t("Échéance H+6","الموعد +6 ساعات")} : {schedule.due.date} {schedule.due.time}</p></>}
        {related.length>0&&<p>{t("Dernière révision","آخر مراجعة")} v{related[0].event.revision} · {related[0].state==="accepted"?t("Validée dans AM","مقبولة"):related[0].state==="rejected"?t("Refusée dans AM","مرفوضة"):t("Décision AM en attente","بانتظار القرار")}</p>}
      </li>
    })}</ul>
  </section>;
}
