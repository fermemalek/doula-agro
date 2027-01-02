// @vitest-environment jsdom
import React from "react";
import { webcrypto } from "node:crypto";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, cleanup, act, fireEvent } from "@testing-library/react";
import { HashRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const mock = vi.hoisted(() => ({connected:true, calls:[] as {method:string;url:string;authorization:string|null}[], uid:"fixture-user", parcel:"P1 serveur fictif", delayedAuth:null as null|Promise<Response>}));
vi.mock("@/lib/offline/vault-mode",async importOriginal=>{const real=await importOriginal<typeof import("@/lib/offline/vault-mode")>();return {...real,probeVaultFixtureReachability:async()=>mock.connected};});
vi.mock("@/integrations/supabase/client",async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const url = "https://offline-fixture.invalid";
  const key = "offline-fixture-publishable";
  const storageKey = "sb-offline-fixture-auth-token";
  const fixtureUser = () => ({id:mock.uid, aud:"authenticated", role:"authenticated", email:"user@fixture.invalid", app_metadata:{provider:"fixture"}, user_metadata:{}, created_at:"2026-01-01T00:00:00Z"});
  const fakeFetch:typeof fetch = async (input,init) => {
    const req = new Request(input,init);
    mock.calls.push({method:req.method,url:req.url,authorization:req.headers.get("authorization")});
    if (!mock.connected) throw new TypeError("Network disconnected");
    if (req.method !== "GET") return new Response("{}",{status:403});
    const endpoint = new URL(req.url);
    let body:unknown = [];
    if (endpoint.pathname === "/auth/v1/user") { if(mock.delayedAuth)return mock.delayedAuth; body = fixtureUser(); }
    else if (endpoint.pathname === "/rest/v1/user_roles") body = [{role:"executant"}];
    else if (endpoint.pathname === "/rest/v1/parcels") body = [{id:"fixture-p1",farm_id:"00000000-0000-0000-0000-000000000001",name:mock.parcel,type:"olivier",status:"sain",rows_count:10,trees_per_row:12}];
    return new Response(JSON.stringify(body),{status:200,headers:{"Content-Type":"application/json"}});
  };
  let client:ReturnType<typeof createClient> | undefined;
  return {
    IS_ISOLATED_TEST_MODE:false,
    offlineAuthStorageKey:()=>storageKey,
    createTemporaryAuthClient:()=>createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:fakeFetch}}),
    createOfflineCopyReader:(token:string)=>createClient(url,key,{accessToken:async()=>token, global:{fetch:fakeFetch}}),
    supabase:new Proxy({}, {get(_t,k){
      if(!client) client=createClient(url,key,{auth:{storage:localStorage,storageKey,autoRefreshToken:false,persistSession:true,detectSessionInUrl:false},global:{fetch:fakeFetch}});
      const value=(client as any)[k];
      return typeof value==="function"?value.bind(client):value;
    }})
  };
});
vi.mock('@/components/notifications/NativeNotificationsBridge',()=>({NativeNotificationsBridge:()=>null}));
vi.mock('@/components/offline/OfflineBadge',()=>({OfflineBadge:()=>null}));
vi.mock('@/components/offline/PendingBanner',()=>({PendingBanner:()=>null}));
vi.mock('@/lib/push-fcm',()=>({sendRemotePushAlert:()=>{throw Error('unexpected push')}}));
import App from "@/App";
import { RoleProvider } from "@/lib/role";
import { createTemporaryAuthClient } from "@/integrations/supabase/client";
import { OFFLINE_COPY_KEY } from "@/lib/offline/consultation-copy";

const authKey="sb-offline-fixture-auth-token";
const jwt=(id:string, exp:number)=>[btoa(JSON.stringify({alg:"HS256",typ:"JWT"})),btoa(JSON.stringify({sub:id,exp,iat:exp-3600,role:"authenticated"})),"fixture-signature"].join(".");
function seed(uid:string,exp:number) {
  localStorage.setItem(authKey,JSON.stringify({access_token:jwt(uid,exp),refresh_token:"fixture-refresh",expires_at:exp,expires_in:3600,token_type:"bearer",user:{id:uid, aud:"authenticated", role:"authenticated", email:"user@fixture.invalid", app_metadata:{}, user_metadata:{}, created_at:"2026-01-01T00:00:00Z"}}));
}
function connection(value:boolean) {
  mock.connected=value;
  Object.defineProperty(navigator,"onLine",{configurable:true,value});
  window.dispatchEvent(new Event(value?"online":"offline"));
}
function mount(){return render(<HashRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><RoleProvider><App/></RoleProvider></QueryClientProvider></HashRouter>);}
beforeEach(()=>{vi.stubEnv("VITE_ENABLE_LOCAL_VAULT_POC","true");localStorage.clear();sessionStorage.clear();mock.calls.length=0;mock.delayedAuth=null;vi.stubGlobal("crypto",webcrypto);window.scrollTo=vi.fn();vi.stubGlobal("ResizeObserver",class{observe(){}unobserve(){}disconnect(){}});connection(true);});
afterEach(()=>{cleanup();vi.unstubAllEnvs();vi.unstubAllGlobals();connection(true);});

describe("Real App with token-pinned SDK reads over mocked HTTP",()=>{
  it("delayed rejection of an old token in ephemeral verifier cannot remove new primary session", async()=>{
    const expiry=Math.floor(Date.now()/1000)+3600;
    seed(mock.uid,expiry);
    const oldToken=JSON.parse(localStorage.getItem(authKey)!).access_token;
    let release!: (response:Response)=>void;
    mock.delayedAuth=new Promise<Response>(r=>{release=r;});
    const verifier=createTemporaryAuthClient()!;
    const result=verifier.auth.getUser(oldToken);
    await waitFor(()=>expect(mock.calls.some(c=>c.url.endsWith("/auth/v1/user"))).toBe(true));
    seed("new-owner",expiry);
    const preserved=localStorage.getItem(authKey);
    release(new Response(JSON.stringify({code:"session_not_found",msg:"Session missing"}),{status:400,headers:{"Content-Type":"application/json","x-supabase-api-version":"2024-01-01"}}));
    expect((await result).error).toBeTruthy();
    expect(localStorage.getItem(authKey)).toBe(preserved);
    mock.delayedAuth=null;
  });
  it("explicit server enrollment then expired SDK session and 8h offline reload; unlock, identity separation, reconnect",async()=>{
    const now=Date.now(),exp=Math.floor(now/1000)+3600,pass='synthetic passphrase for test';
    seed(mock.uid,exp);localStorage.setItem('doula-active-role','executant');localStorage.setItem('doula-last-uid',mock.uid);
    location.hash="#/login";
    let app=mount();const enroll=await screen.findByRole('button',{name:'Préparer une copie chiffrée hors connexion'});
    expect(localStorage.getItem(OFFLINE_COPY_KEY)).toBeNull();fireEvent.click(enroll);
    fireEvent.change(screen.getByLabelText('Phrase secrète locale',{exact:true}),{target:{value:pass}});
    fireEvent.change(screen.getByLabelText('Confirmer la phrase secrète locale'),{target:{value:pass}});
    fireEvent.click(screen.getByRole('button',{name:'Activer la copie locale chiffrée'}));
    await screen.findByText(/Copie chiffrée préparée/);const ciphertext=localStorage.getItem(OFFLINE_COPY_KEY)!;
    expect(ciphertext).not.toContain(mock.parcel);expect(ciphertext).not.toContain(pass);
    const expectedBearer="Bearer "+JSON.parse(localStorage.getItem(authKey)!).access_token;
    expect(mock.calls.some(c=>c.url.endsWith('/auth/v1/user')&&c.authorization===expectedBearer)).toBe(true);
    expect(mock.calls.some(c=>c.url.includes('/rest/v1/user_roles')&&c.url.includes('user_id=eq.fixture-user')&&c.authorization===expectedBearer)).toBe(true);
    expect(mock.calls.some(c=>c.url.includes('/rest/v1/parcels')&&c.url.includes('farm_id=eq.')&&c.authorization===expectedBearer)).toBe(true);
    app.unmount();act(()=>connection(false));localStorage.removeItem(authKey);const clock=vi.spyOn(Date,'now').mockReturnValue(now+8*3600000);
    location.hash="#/parcelle/pommier1";app=mount();await screen.findByRole('heading',{name:'Doula Agro — hors connexion'});
    expect(screen.queryByText(mock.parcel)).toBeNull();
    fireEvent.change(screen.getByLabelText('Phrase secrète locale'),{target:{value:'wrong synthetic secret'}});fireEvent.click(screen.getByRole('button',{name:'Déverrouiller la copie locale'}));await screen.findByText(/Phrase secrète incorrecte/);
    fireEvent.change(screen.getByLabelText('Phrase secrète locale'),{target:{value:pass}});fireEvent.click(screen.getByRole('button',{name:'Déverrouiller la copie locale'}));await screen.findByText(mock.parcel);
    expect(screen.queryByRole('region',{name:'Phases phénologiques'})).toBeNull();expect(screen.queryByRole('link',{name:'Parcelles'})).toBeNull();
    act(()=>{connection(true);connection(false);});await waitFor(()=>expect(localStorage.getItem(OFFLINE_COPY_KEY)).toBeNull());act(()=>connection(true));await screen.findByText(/Copie verrouillée dès le retour du réseau/);expect(screen.queryByText(mock.parcel)).toBeNull();
    await waitFor(()=>expect(localStorage.getItem(OFFLINE_COPY_KEY)).toBeNull());act(()=>connection(false));await screen.findByText(/Aucune copie locale autorisée/);expect(screen.queryByText(mock.parcel)).toBeNull();
    expect(mock.calls.filter(c=>['POST','PATCH','PUT','DELETE'].includes(c.method)&&!c.url.includes('/auth/v1/token?grant_type=refresh_token'))).toEqual([]);clock.mockRestore();app.unmount();
  });
});
