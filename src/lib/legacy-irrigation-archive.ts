import { validLegacyCostDate } from "@/lib/parcel-costs";
export const IRRIGATION_MONTHS=["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"] as const;
const text=(v:unknown):string=>v===undefined||v===null||v===""?"Non renseigné":String(v);
export function irrigationHours(v:unknown):number|null {
  if(typeof v!=="string"&&typeof v!=="number")return null;
  const raw=String(v);
  if(!/^\d+(?:[.,]\d+)?$/.test(raw))return null;
  const n=Number(raw.replace(",","."));
  return Number.isFinite(n)&&n>0&&n<=24?n:null;
}
export function irrigationClock(v:unknown):v is string {
  return typeof v==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
}
export function irrigationMonthDays(month:unknown,year:unknown):number|null {
  const index=IRRIGATION_MONTHS.indexOf(month as typeof IRRIGATION_MONTHS[number]);
  if(index<0||typeof year!=="string"||!/^\d{4}$/.test(year)||Number(year)<1900||Number(year)>9999)return null;
  return new Date(Date.UTC(Number(year),index+1,0)).getUTCDate();
}
export function exactIrrigationDays(days:unknown,count:number|null):string[]|null {
  if(count===null||!Array.isArray(days)||!days.length||days.some(d=>typeof d!=="string"||!/^([1-9]|[12]\d|3[01])$/.test(d)||Number(d)>count)||new Set(days).size!==days.length)return null;
  return [...days];
}
export type IrrigationArchive = {
  title:string; schedule:string; qualified:boolean; declaredHours:number|null; reasons:string[];
};
/** Validates fields as declared programme data only. Never asserts execution, water volume,
 * station capacity or compatibility; the record does not contain those measurements. */
export function irrigationArchive(record:any):IrrigationArchive {
  const r=record??{};
  if(r.mode==="date"){
    const dateOk=validLegacyCostDate(r.date),hourOk=irrigationClock(r.dateStartHour),duration=irrigationHours(r.duration);
    const reasons=[...(!dateOk?["date"]:[]),...(!hourOk?["heure"]:[]),...(duration===null?["durée"]:[])];
    return {title:"Date · "+text(r.date),schedule:"Démarrage : "+text(r.dateStartHour)+" · Durée : "+text(r.duration)+" h",
      qualified:reasons.length===0,declaredHours:duration,reasons};
  }
  if(r.mode==="mensuel"){
    const count=irrigationMonthDays(r.month,r.year),days=exactIrrigationDays(r.days,count),hourOk=irrigationClock(r.startHour),duration=irrigationHours(r.durationPerSession);
    const reasons=[...(count===null?["mois/année"]:[]),...(days===null?["jours"]:[]),...(!hourOk?["heure"]:[]),...(duration===null?["durée"]:[])];
    return {title:"Mensuel · "+text(r.month)+" "+text(r.year),schedule:"Jours : "+(Array.isArray(r.days)?r.days.map(text).join(", ")||"Non renseigné":text(r.days))+" · "+text(r.startHour)+" · "+text(r.durationPerSession)+" h/session",
      qualified:reasons.length===0,declaredHours:duration,reasons};
  }
  return {title:"Mode non qualifié · "+text(r.mode),schedule:"Date : "+text(r.date)+" · Heure : "+text(r.dateStartHour)+" / "+text(r.startHour)+" · Durée : "+text(r.duration)+" / "+text(r.durationPerSession),
    qualified:false,declaredHours:null,reasons:["mode"]};
}

export function irrigationLocalClock(now=new Date()):{date:string,seconds:number}{
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const part=(k:string)=>parts.find(p=>p.type===k as any)?.value??"";
  return {date:[part("year"),part("month"),part("day")].join("-"),seconds:Number(part("hour"))*3600+Number(part("minute"))*60+Number(part("second"))};
}
export type TodayIrrigation = {parcelId:string;hour:string|null;duration:number|null;remainingSeconds:number|null;qualified:boolean};
export function todayIrrigationArchive(records:readonly any[],now=new Date()):{today:TodayIrrigation[],unresolved:number} {
  const local=irrigationLocalClock(now),[year,month,day]=local.date.split("-");
  const monthName=IRRIGATION_MONTHS[Number(month)-1],rows:TodayIrrigation[]=[];
  let unresolved=0;
  for(const r of records){
    let hour:unknown,duration:unknown;
    if(r?.mode==="date"){
      if(!validLegacyCostDate(r.date)){unresolved++;continue;}
      if(r.date!==local.date)continue;
      hour=r.dateStartHour;duration=r.duration;
    }else if(r?.mode==="mensuel"){
      const count=irrigationMonthDays(r.month,r.year);
      if(count===null){unresolved++;continue;}
      if(r.month!==monthName||r.year!==year)continue;
      const days=exactIrrigationDays(r.days,count);
      if(days===null){unresolved++;continue;}
      if(!days.includes(String(Number(day))))continue;
      hour=r.startHour;duration=r.durationPerSession;
    }else{unresolved++;continue;}
    const h=irrigationClock(hour)?hour:null,d=irrigationHours(duration);
    const seconds=h?Number(h.slice(0,2))*3600+Number(h.slice(3,5))*60:null;
    rows.push({parcelId:typeof r.parcelId==="string"?r.parcelId:"",hour:h,duration:d,
      remainingSeconds:seconds===null?null:seconds-local.seconds,qualified:!!h&&d!==null});
  }
  // Retain all recorded programmes; no unproven group assignment/merging.
  rows.sort((a,b)=>(a.hour??"99:99").localeCompare(b.hour??"99:99"));
  return {today:rows,unresolved};
}
