export type Audience={uid:string;farm:string;role:"admin"|"ingenieur"|"executant"};
export type VaultRow={id:string;name:string;type:string;status:string;rows_count:number;trees_per_row:number};
export type VaultView={readonly savedAt:number;readonly validUntil:number;readonly rows:readonly Readonly<VaultRow>[]};
export type VaultContext={offline:boolean;audience:Audience};
type ReadStorage=Pick<Storage,"getItem"|"removeItem">;
export const POLICY:Readonly<{version:number;iterations:number;maxAgeMs:number;maxRows:number}>;
export function sealVerifiedProjection(input:{audience:Audience;rows:VaultRow[];validUntil:number},passphrase:string,now?:number):Promise<string>;
export class VaultSession {lock():void;clear(storage:ReadStorage,key:string):boolean;unlock(storage:ReadStorage,key:string,passphrase:string,ctx:VaultContext,now?:number):Promise<boolean>;read(ctx:VaultContext,now?:number):VaultView|null;}
export type SelectorHeader={salt:string;iv:string;ciphertext:string;uidTag:string;roleTag:string};
export function sealSelector(a:Audience,p:string,namespace:string,envelope:string):Promise<SelectorHeader>;
export function openSelector(h:SelectorHeader,p:string,namespace:string,envelope:string):Promise<Audience|null>;
export function selectorMatchesUid(h:SelectorHeader,namespace:string,uid:string):Promise<boolean>;

export function selectorMatchesRole(h:SelectorHeader,namespace:string,role:string):Promise<boolean>;
