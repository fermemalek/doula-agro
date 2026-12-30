/** Fixture deterministic on real APK WebView via Playwright Android.
 * Optional --browser-proof validates locators only in local Chromium, not Android.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { _android as android, chromium } from "playwright";

const pkg = "com.fermemalek.doulaagro.test";
const activity = "com.fermemalek.doulaagro.MainActivity";
const output = process.env.ANDROID_RECIPE_ARTIFACTS || "maestro-artifacts";
const browserProof = process.argv.includes("--browser-proof");
const fixture = "FICTIF-ANDROID-BESOINS-3012";
const area = "2.345";
const year = "2027";
const title = /Besoins et bilan agronomique/;
const admin = /Administrateur Test/;
const errors = [];
const violations = [];
await fs.mkdir(output,{ recursive:true });

function attach(page){
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{
    // Local packaged origin or proof server. Never connect production.
    const u=new URL(r.url());
    if(u.hostname.endsWith(".supabase.co")) violations.push("Supabase hostname observed");
  });
}
async function loginAndOpen(page, origin){
  const button = page.getByRole("button",{name:admin});
  // Navigate once to the local app's login route if still in loading state.
  await page.waitForFunction(()=>document.readyState==="complete",undefined,{timeout:30000});
  await page.waitForFunction(()=>document.body.innerText.includes("MODE RECETTE ISOL")||!location.hash.includes("login"),undefined,{timeout:30000});
  if(await button.isVisible()){
    await button.click();
    await page.waitForFunction(()=>!location.hash.includes("login"),undefined,{timeout:30000});
  }
  await page.goto(origin+"/#/parcelle/p3?tab=besoins");
  await page.getByRole("heading",{name:title}).waitFor({timeout:30000});
  await page.getByLabel("Campagne",{exact:true}).selectOption(year);
}
async function writeFixture(page, origin){
  await loginAndOpen(page,origin);
  await page.getByLabel("Cultivar",{exact:true}).fill(fixture);
  await page.getByLabel("Surface validée",{exact:true}).fill(area);
  await page.getByRole("button",{name:"Enregistrer le brouillon local",exact:true}).click();
  await page.getByText(/Brouillon local v\d+ enregistré sur cet appareil/).waitFor({timeout:10000});
  assert.equal(await page.getByLabel("Cultivar",{exact:true}).inputValue(),fixture);
  await page.screenshot({path:output+"/03-fixture-saved.png"});
  console.log("PASS fictitious written draft saved on local device");
}
async function verifyFixture(page,origin){
  await loginAndOpen(page,origin);
  assert.equal(await page.getByLabel("Cultivar",{exact:true}).inputValue(),fixture);
  assert.equal(await page.getByLabel("Surface validée",{exact:true}).inputValue(),area);
  await page.screenshot({path:output+"/04-fixture-after-relaunch.png"});
  console.log("PASS draft recovered after reopening same application");
}

if(browserProof){
  const origin=process.env.BROWSER_PROOF_ORIGIN;
  assert(origin?.startsWith("http://127.0.0.1:"),"Proof origin must be localhost");
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/tmp/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  try {
    const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block",locale:"fr-FR"});
    await context.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
    const page=await context.newPage(); attach(page);
    await page.goto(origin+"/#/login");
    await page.getByText(/MODE RECETTE ISOL/).waitFor({timeout:15000});
    await writeFixture(page,origin);
    await page.close();
    const reopened=await context.newPage(); attach(reopened);
    await reopened.goto(origin+"/#/login");
    await verifyFixture(reopened,origin);
    assert.equal(violations.length,0,"Production Supabase URL requested");
    console.log("BROWSER PROOF ONLY: selectors and browser persistence, not physical Android or offline radios");
  } finally { await browser.close(); }
} else {
  const serial=process.env.ANDROID_SERIAL;
  assert(/^emulator-\d+$/.test(serial||""),"Only ephemeral emulator accepted");
  const all=await android.devices();
  const device=all.find(d=>d.serial()===serial);
  assert(device,"Expected emulator unavailable");
  const shell=async(c)=>(await device.shell(c)).toString().trim();
  try{
    assert.equal(await shell("settings get global airplane_mode_on"),"1");
    assert.equal(await shell("settings get global wifi_on"),"0");
    assert((await shell("pm path "+pkg)).startsWith("package:"),"Test package absent");
    console.log("PASS native installation of distinct test package; airplane mode enabled, Wi-Fi disabled");
    async function launch(){
      const result=await shell("am start -W -n "+pkg+"/"+activity);
      assert(!/Error:|Exception|Status: (?!ok)/i.test(result),"Activity launch failed: "+result);
      const w=await device.webView({pkg},{timeout:45000});
      const page=await w.page(); attach(page);
      await page.waitForFunction(()=>location.protocol==="https:"||location.protocol==="http:",undefined,{timeout:30000});
      const origin=await page.evaluate(()=>location.origin);
      assert(/^https?:\/\/localhost(?::\d+)?$/.test(origin),"Nonlocal WebView origin refused: "+origin);
      await page.waitForFunction(()=>navigator.onLine===false,undefined,{timeout:30000});
      return {w,page,origin};
    }
    await shell("am force-stop "+pkg);
    const first=await launch();
    console.log("PASS WebView local origin and navigator offline on Android");
    await writeFixture(first.page,first.origin);
    const oldPid=first.w.pid();
    await shell("am force-stop "+pkg);
    for(let attempt=0;attempt<20&&device.webViews().some(w=>w.pid()===oldPid);attempt++) await new Promise(r=>setTimeout(r,250));
    assert(!device.webViews().some(w=>w.pid()===oldPid),"Previous WebView did not close");
    const reopened=await launch();
    assert.notEqual(reopened.w.pid(),oldPid,"Application process did not restart");
    await verifyFixture(reopened.page,reopened.origin);
    await device.screenshot({path:output+"/05-device-after-relaunch.png"});
    assert.equal(violations.length,0,"Production Supabase URL requested");
    assert.equal(errors.length,0,"Uncaught WebView errors: "+errors.join("; "));
    console.log("PASS 4/4 native fixture checks; no production connection");
  } finally { await device.close(); }
}
