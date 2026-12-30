import { describe, expect, it } from "vitest";
import { computeNextReminderDate } from "@/lib/notifications-native";
import type { Reminder } from "@/lib/reminders-store";
const reminder: Reminder={id:"fixture",title:"Contrôle","time":"08:00",frequency:"once",dueDate:"2027-01-03",active:true,createdAt:1};
const now=new Date("2027-01-01T06:00:00Z");
describe("Assistant Mémoire, date ponctuelle",()=>{
 it("retient une date précise en Algérie",()=>expect(computeNextReminderDate(reminder,now)?.toISOString()).toBe("2027-01-03T07:00:00.000Z"));
 it("ne reprogramme pas un rappel dépassé",()=>expect(computeNextReminderDate(reminder,new Date("2027-01-03T08:00:00Z"))).toBeNull());
 it("ne reprogramme pas un rappel terminé",()=>expect(computeNextReminderDate({...reminder,lastCheckedAt:"2027-01-01"},now)).toBeNull());
 it("refuse une date inexistante",()=>expect(computeNextReminderDate({...reminder,dueDate:"2027-02-30"},now)).toBeNull());
 it("refuse heure invalide",()=>expect(computeNextReminderDate({...reminder,time:"29:00"},now)).toBeNull());
 it("respecte la désactivation",()=>expect(computeNextReminderDate({...reminder,active:false},now)).toBeNull());
 it("conserve les répétitions existantes",()=>expect(computeNextReminderDate({...reminder,frequency:"daily"},now)).not.toBeNull());
});
