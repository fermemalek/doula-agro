// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
const mock=vi.hoisted(()=>({
 signIn:vi.fn(()=>true),createClient:vi.fn(),realAuth:vi.fn(),success:vi.fn(),
 accounts:{
   ingenieur_test:{labelFr:"Ingénieur Test (Zeinab fictive — AR)",role:"ingenieur",fullName:"Ingénieur Fictif"},
   admin_test:{labelFr:"Administrateur Test (Fictif — FR)",role:"admin",fullName:"Admin Fictif"},
   executant_test:{labelFr:"Exécutant Test (Fictif — FR)",role:"executant",fullName:"Exécutant Fictif"},
 }
}));
vi.mock("@supabase/supabase-js",()=>({createClient:mock.createClient}));
vi.mock("@/integrations/supabase/client",()=>({
 IS_ISOLATED_TEST_MODE:true,
 supabase:{auth:{signInWithOtp:mock.realAuth,signInWithPassword:mock.realAuth,getSession:mock.realAuth,signUp:mock.realAuth}}
}));
vi.mock("@/lib/role",()=>({
 applyDefaultLangForRole:vi.fn(),clearCachedRoles:vi.fn(),inferFallbackRoleFromUser:vi.fn(),resolveAccountRealRole:vi.fn(),
 ISOLATED_TEST_ACCOUNTS:mock.accounts,signInIsolatedTestAccount:mock.signIn
}));
vi.mock("@/lib/avatars",()=>({getUserAvatar:()=>null}));
vi.mock("sonner",()=>({toast:{success:mock.success,error:vi.fn()}}));
import Login from "@/pages/Login";
beforeEach(()=>{mock.signIn.mockClear();mock.signIn.mockReturnValue(true);mock.createClient.mockClear();mock.realAuth.mockClear();mock.success.mockClear()});
afterEach(cleanup);
function mount(){
 render(<MemoryRouter initialEntries={["/login"]}><Routes><Route path="/login" element={<Login/>}/><Route path="/" element={<p>FICTIVE_ROUTE_DESTINATION</p>}/></Routes></MemoryRouter>);
}
describe("Isolation: exact accessible names for native role selection",()=>{
 it.each(Object.entries(mock.accounts))("one exact accessible role button for %s, stable id, badge excluded, correct fictive route", (key,acc)=>{
   mount();
   expect(screen.getByText("SANDBOX")).toBeTruthy();
   const buttons=screen.getAllByRole("button",{name:(name)=>name===acc.labelFr});
   expect(buttons).toHaveLength(1);const btn=buttons[0];
   expect(btn.id).toBe(`isolated-test-account-${key}`);
   expect(btn.getAttribute("aria-label")).toBe(acc.labelFr);
   expect(btn.querySelector('[aria-hidden="true"]')?.textContent).toBe(acc.role);
   expect(btn.textContent).toContain(acc.labelFr);expect(btn.textContent).toContain(acc.role);
   expect(screen.queryByRole("button",{name:(name)=>name===acc.labelFr+" "+acc.role})).toBeNull();
   expect(screen.queryByPlaceholderText("Ex: jean ou jean@example.com")).toBeNull();
   expect(screen.queryByRole("button",{name:(name)=>name==="Se connecter"})).toBeNull();
   fireEvent.click(btn);expect(mock.signIn).toHaveBeenCalledTimes(1);expect(mock.signIn).toHaveBeenCalledWith(key);
   expect(screen.getByText("FICTIVE_ROUTE_DESTINATION")).toBeTruthy();expect(mock.realAuth).not.toHaveBeenCalled();expect(mock.createClient).not.toHaveBeenCalled();
 });
 it("fictive sign-in failure does not navigate or trigger real auth",()=>{
   mount();mock.signIn.mockReturnValue(false);
   fireEvent.click(screen.getByRole("button",{name:(name)=>name===mock.accounts.ingenieur_test.labelFr}));
   expect(screen.queryByText("FICTIVE_ROUTE_DESTINATION")).toBeNull();expect(mock.success).not.toHaveBeenCalled();expect(mock.realAuth).not.toHaveBeenCalled();
 });
});
