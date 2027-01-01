// @vitest-environment jsdom
import React, {StrictMode} from 'react';
import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {HashRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
const fake=vi.hoisted(()=>({writes:[], auth:[], reads:0} as {writes:string[],auth:string[],reads:number}));
vi.mock('@/integrations/supabase/client',()=>{
 const blocked={data:null,error:{message:'isolated_test_mode: blocked',code:'403'},count:null};
 function chain(){let proxy:any;proxy=new Proxy({}, {get(_t,k){if(k==='then')return (ok:any)=>Promise.resolve(blocked).then(ok);return (..._args:any[])=>{if(['insert','upsert','update','delete'].includes(String(k)))fake.writes.push(String(k));else fake.reads++;return proxy;};}});return proxy;}
 const channel:any={on:()=>channel,subscribe:()=>channel,unsubscribe:()=>Promise.resolve('ok')};
 return {IS_ISOLATED_TEST_MODE:true,createTemporaryAuthClient:()=>null,supabase:{from:()=>chain(),rpc:()=>chain(),channel:()=>channel,removeChannel:()=>Promise.resolve('ok'),auth:{getSession:async()=>({data:{session:null},error:null}),getUser:async()=>({data:{user:null},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe:()=>{}}}}),signInWithPassword:()=>{fake.auth.push('password');throw Error('unexpected auth')},signInWithOtp:()=>{fake.auth.push('otp');throw Error('unexpected auth')},signOut:()=>{fake.auth.push('signout');throw Error('unexpected auth')}},storage:{from:()=>chain()}}};
});
// Only native and IndexedDB-dependent decorations replaced; actual App, router, RoleProvider,
// Login, TabsLayout, Home, display-role, IngenieurHome and i18n are not mocked.
vi.mock('@/components/notifications/NativeNotificationsBridge',()=>({NativeNotificationsBridge:()=>null}));
vi.mock('@/components/offline/OfflineBadge',()=>({OfflineBadge:()=>null}));
vi.mock('@/components/offline/PendingBanner',()=>({PendingBanner:()=>null}));
vi.mock('@/lib/push-fcm',()=>({sendRemotePushAlert:()=>{throw Error('unexpected push')}}));
import App from '@/App';
import {RoleProvider,useRole} from '@/lib/role';
import {ErrorBoundary} from '@/components/ErrorBoundary';
function Probe(){const r=useRole();return <output data-testid="role-probe">{r.session?'session':'none'}|{r.role}|{r.loading?'loading':'ready'}</output>}
function mount(){const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});return render(<StrictMode><HashRouter><QueryClientProvider client={client}><RoleProvider><Probe/><ErrorBoundary><App/></ErrorBoundary></RoleProvider></QueryClientProvider></HashRouter></StrictMode>)}
beforeEach(()=>{localStorage.clear();sessionStorage.clear();location.hash='#/login';fake.writes.length=0;fake.auth.length=0;vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}',{status:403})));vi.stubGlobal('ResizeObserver',class{observe(){}unobserve(){}disconnect(){}});window.scrollTo=vi.fn();});
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
describe('Real isolated role route and heading, synthetic I/O',()=>{
 it('click exact engineer control reaches Arabic home, session and recommendation route',async()=>{mount();const button=await screen.findByRole('button',{name:(accessibleName)=>accessibleName==='Ingénieur Test (Zeinab fictive — AR)'});expect(screen.getByText('SANDBOX')).toBeTruthy();fireEvent.click(button);await waitFor(()=>expect(screen.getByTestId('role-probe').textContent).toBe('session|ingenieur|ready'));expect(location.hash).toBe('#/');expect(sessionStorage.getItem('doula_isolated_test_session_v1')).toBe('ingenieur_test');expect(document.documentElement.lang).toBe('ar');expect(await screen.findByRole('heading',{name:(accessibleName)=>accessibleName==='فضاء المهندس'})).toBeTruthy();expect(screen.queryByText("Une erreur est survenue lors de l'affichage")).toBeNull();fireEvent.click(screen.getByRole("link",{name:(accessibleName)=>accessibleName==="التوصيات"}));await waitFor(()=>expect(location.hash).toBe("#/recommandations"));expect(await screen.findByRole("heading",{name:(accessibleName)=>accessibleName==="توصيات المهندس"})).toBeTruthy();expect(fake.auth).toEqual([]);expect(fake.writes).toEqual([]);});
 it('fictive engineer session survives component remount and HashRouter reload-equivalent',async()=>{const first=mount();fireEvent.click(await screen.findByRole('button',{name:(accessibleName)=>accessibleName==='Ingénieur Test (Zeinab fictive — AR)'}));await screen.findByRole('heading',{name:(accessibleName)=>accessibleName==='فضاء المهندس'});first.unmount();expect(location.hash).toBe('#/');mount();await screen.findByRole('heading',{name:(accessibleName)=>accessibleName==='فضاء المهندس'});expect(screen.getByTestId('role-probe').textContent).toBe('session|ingenieur|ready');expect(fake.auth).toEqual([]);expect(fake.writes).toEqual([]);});
 it.each([['admin_test','Administrateur Test (Fictif — FR)','admin'],['executant_test','Exécutant Test (Fictif — FR)','executant']])('actual alternate role %s reached independently',async(key,label,role)=>{mount();fireEvent.click(await screen.findByRole('button',{name:(accessibleName)=>accessibleName===label}));await waitFor(()=>expect(screen.getByTestId('role-probe').textContent).toBe(`session|${role}|ready`));expect(location.hash).toBe('#/');expect(sessionStorage.getItem('doula_isolated_test_session_v1')).toBe(key);expect(document.documentElement.lang).toBe('fr');expect(screen.queryByRole('heading',{name:(accessibleName)=>accessibleName==='فضاء المهندس'})).toBeNull();expect(screen.queryByText("Une erreur est survenue lors de l'affichage")).toBeNull();expect(fake.auth).toEqual([]);expect(fake.writes).toEqual([]);});
 it('unauthenticated direct home redirects to login and cannot reach engineer heading',async()=>{location.hash='#/';mount();await screen.findByRole('button',{name:(accessibleName)=>accessibleName==='Ingénieur Test (Zeinab fictive — AR)'});expect(location.hash).toBe('#/login');expect(screen.queryByRole('heading',{name:(accessibleName)=>accessibleName==='فضاء المهندس'})).toBeNull();expect(fake.auth).toEqual([]);expect(fake.writes).toEqual([]);});
});
