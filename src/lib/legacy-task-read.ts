/** Read-only projection. No inferred sibling relationship or widened non-admin scope. */
export function projectTaskRows<T extends {id:string;assigned_to?:string|null}>(rows:readonly T[], isAdmin:boolean, rosterLength:number, validExecIds:ReadonlySet<string>):{tasks:T[];siblingsOf:Map<string,T[]>}{
  const tasks=rows.filter(t=>isAdmin||rosterLength===0||!t.assigned_to||validExecIds.has(t.assigned_to));
  return {tasks,siblingsOf:new Map(tasks.map(t=>[t.id,[t]]))};
}
