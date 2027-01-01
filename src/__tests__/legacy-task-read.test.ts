import {describe,it,expect} from "vitest";
import {projectTaskRows} from "@/lib/legacy-task-read";
const rows=[{id:"a",assigned_to:"a1",title:"Même",date:"2020-01-01"},{id:"b",assigned_to:"b1",title:"Même",date:"2020-01-01"},{id:"c",assigned_to:"absent",title:"Même",date:"2020-01-01"},{id:"d",assigned_to:"absent",title:"Même",date:"2020-01-01"}];
describe("task read projection",()=>{
 it("distinct rows never become mutation siblings even with identical fields",()=>{const p=projectTaskRows(rows,true,2,new Set(["a1","b1"]));expect(p.tasks).toEqual(rows);expect(p.siblingsOf.get("a")?.map(t=>t.id)).toEqual(["a"]);expect(p.siblingsOf.get("c")?.map(t=>t.id)).toEqual(["c"])});
 it("preserves prior non-admin visibility and roster-empty behavior",()=>{expect(projectTaskRows(rows,false,2,new Set(["a1","b1"])).tasks.map(t=>t.id)).toEqual(["a","b"]);expect(projectTaskRows(rows,false,0,new Set()).tasks).toEqual(rows)});
});
