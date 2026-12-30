// Test navigateur isolé du véritable point d'entrée Parcelle -> Besoins.
// Compiler le site avec VITE_ISOLATED_TEST_MODE=true VITE_SUPABASE_URL=https://ag004-recipe.invalid et VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_fictitious.
// Tout trafic non-local est intercepté ou bloqué; aucun compte réel.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const origin="http://127.0.0.1:4194";
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try {
 const context=await browser.newContext({viewport:{width:390,height:844},locale:"fr-FR",timezoneId:"Africa/Algiers",serviceWorkers:"block",acceptDownloads:true});
 await context.routeWebSocket("**/*",socket=>socket.close());
 const page=await context.newPage();
 const network=[];
 const id="00000000-0000-0000-0000-000000000099";
 await context.route("**/*",async route=>{
   const r=route.request(),u=new URL(r.url());
   if(u.origin===origin)return route.continue();
   network.push({host:u.host,method:r.method(),path:u.pathname});
   if(u.hostname === "ag004-recipe.invalid"){
     let body=[];
     if(u.pathname.includes("/auth/v1/user"))body={id,aud:"authenticated",role:"authenticated",email:"fiction@example.invalid",user_metadata:{},app_metadata:{}};
     if(u.pathname.includes("/rest/v1/user_roles"))body=[{user_id:id,role:"admin"}];
     // All writes remain intercepted; never send a request to the remote endpoint.
     return route.fulfill({status:r.method()==="GET"?200:405,contentType:"application/json",body:JSON.stringify(body)});
   }
   return route.abort();
 });
 await page.addInitScript(()=>{
   // Utiliser le véritable mode de test isolé, sans jeton ni compte réels.
   sessionStorage.setItem("doula_isolated_test_session_v1","admin_test");
   sessionStorage.setItem("doula-session-active","1");
   localStorage.setItem("doula-config",JSON.stringify({role:"admin",bgColor:"",bgImage:"",configured:true,lang:"fr"}));
 });
 await page.goto(origin+"/#/parcelle/p3?tab=besoins");
 await page.getByRole("heading",{name:/Besoins et bilan agronomique/}).waitFor({timeout:18000});
 console.log("PASS actual route /#/parcelle/p3?tab=besoins, admin fictif");
 const fill=(label,value)=>page.getByLabel(label,{exact:true}).fill(value);
 const sel=(label,value)=>page.getByLabel(label,{exact:true}).selectOption(value);
 const click=(label)=>page.getByRole("button",{name:label,exact:true}).click();
 await sel("Campagne","2027");
 for(const [l,v] of [["Cultivar","SYNTH"],["Porte-greffe","SYNTH-PG"],["Surface validée","3"],["Arbres vivants","450"],["Rendement cible","6"],["Besoin brut","100"],["Référence absorption annuelle","REF-FICTIVE-v1"],["Preuve unité","SYNTH-UNITE"]])await fill(l,v);
 await page.getByLabel(/Unité et source qualifiées/).check();
 for(const l of ["Preuve racines","Preuve acquisition eau","Preuve acquisition sol","Preuve climat","Preuve feuilles"])await fill(l,"SYNTH-"+l);
 await fill("Date prochain contrôle","2027-04-01");await fill("Interprétation physiologique","Diagnostic fictif, aucune donnée terrain.");

 async function phase(code,qty,obsCode,date,proof){
   await sel("Phase Livre B",code);
   await fill("Phase observée",obsCode);
   await fill("Date observation",date);
   await fill("Preuve observation",proof);
   await fill("Source ventilation phase","SYNTH-SPLIT-"+code);
   await fill("Référence absorption phase","REF-FICTIVE-v1");
   await page.getByLabel("Stade observé validé phase",{exact:true}).check();
   await fill("Besoin de la phase",qty);
   await click("Fixer");
 }
 await phase("OL1","40","OL1","2027-01-15","OBS-FICTIVE-1");
 await phase("OL2","60","OL1","2027-01-15","OBS-FICTIVE-1"); // invalid reuse
 for(const zero of ["OL3","OL4","OL5"]){
   await sel("Phase Livre B",zero); await fill("Preuve absence offre phase","SYNTH-ZERO-OFFER-"+zero);await fill("Justification zéro Livre B","Zéro documenté fictif");await fill("Besoin de la phase","0");await click("Fixer");
 }
 async function add(p,t,g,l,h){
   await sel("Phase Livre B",p);await sel("Source Livre B",t);await fill("Valeur brute Livre B",g);await fill("Assimilable min",l);await fill("Assimilable max",h);
   await fill("Preuve Livre B","FLUX-"+p+"-"+t);await fill("Date ou lot Livre B","2027-01-01/"+p+"-"+t);
   if(g==="0")await fill("Justification zéro Livre B","Absence attestée fictive");
   await page.getByLabel("Confirmation source Livre B",{exact:true}).check();await click("Ajouter au registre Livre B");
 }
 for(const [p,t,g,l,h] of [["OL1","eau","5","2","4"],["OL1","sol","8","3","6"],["OL1","fertilisant","12","5","10"],["OL1","organique","0","0","0"],["OL2","eau","15","10","12"],["OL2","sol","18","10","13"],["OL2","fertilisant","30","20","25"],["OL2","organique","0","0","0"]]) await add(p,t,g,l,h);
 await click("Enregistrer le brouillon local");
 const body=()=>page.locator("body").innerText();
 assert.match(await body(),/SIMULATION_MANUELLE/);assert.doesNotMatch(await body(),/BILAN_QUALIFIE/);
 console.log("PASS mismatch OL1/OL2: calcul simulé et jamais qualifié");
 await phase("OL2","60","OL2","2027-03-10","OBS-FICTIVE-2");
 await click("Enregistrer le brouillon local");
 assert.match(await body(),/\[30, 50\] kg\/ha \(BILAN_QUALIFIE/);
 console.log("PASS distinct observations -> [30,50] kg/ha conditionnel");
 await page.reload();await page.getByRole("heading",{name:/Besoins et bilan agronomique/}).waitFor();
 await sel("Campagne","2027");
 assert.match(await body(),/\[30, 50\] kg\/ha \(BILAN_QUALIFIE/);
 console.log("PASS reload retains scoped proofs");
 const downloadPromise=page.waitForEvent("download");await click("Exporter le bilan (hors ligne JSON)");
 const download=await downloadPromise;
 const raw=JSON.parse(await fs.readFile(await download.path(),"utf8"));
 assert.equal(raw.viewSummary.annualSummary.status,"BILAN_QUALIFIE");
 assert.equal(raw.draft.phaseNeedProvenanceByElement.K.OL2.observationProofRef,"OBS-FICTIVE-2");
 console.log("PASS actual browser export JSON, proof and status");
 await sel("Phase Livre B","OL2"); await fill("Phase observée","OL1");await fill("Preuve observation","");
 assert.doesNotMatch(await body(),/BILAN_QUALIFIE/);
 await click("Enregistrer le brouillon local");await page.reload();await page.getByRole("heading",{name:/Besoins et bilan agronomique/}).waitFor();await sel("Campagne","2027");
 assert.doesNotMatch(await body(),/BILAN_QUALIFIE/);
 console.log("PASS removed proof fails immediately and after save/reload");
 await page.goto(origin+"/#/parcelle/p9?tab=besoins");await page.getByText("Parcelle sans culture confirmée : aucun stade ni besoin imputé.").waitFor();
 console.log("PASS P9 reserved, no numerical need");
 await page.screenshot({path:process.env.SCREENSHOT_PATH||"../va-browser-p9.png",fullPage:true});
 console.log("PASS all non-local calls mocked or aborted: "+network.length);
}finally{await browser.close();}
