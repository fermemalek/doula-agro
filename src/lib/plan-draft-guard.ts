/** UI-only preflight. Does not qualify cloud replay or concurrent DB writes. */
export function isPlanDraftCurrent(expectedActor:string|null,currentActor:string|null,expectedFingerprint:string,currentFingerprint:string):boolean{
 return !!expectedActor&&expectedActor===currentActor&&expectedFingerprint===currentFingerprint;
}

/** Presence-qualified fingerprint; an explicit default-valued tree differs from no row. */
export function storedTreeFingerprint(row:unknown|undefined):string {
 return row===undefined ? "absent" : "present:"+JSON.stringify(row);
}
export class PlanDraftConflictError extends Error {
 constructor(){super("Compte ou fiche modifié avant mise en file ; anomalie non soumise.");this.name="PlanDraftConflictError";}
}
