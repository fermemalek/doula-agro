// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Login from "@/pages/Login";
import { isLoginTransportFailure, LOGIN_NETWORK_FR, LOGIN_NETWORK_AR, loginLogoSource } from "@/lib/login-transport";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(), signUp: vi.fn(), otp: vi.fn(), temporarySignUp: vi.fn(),
  getSession: vi.fn(), from: vi.fn(), navigate: vi.fn(), toastError: vi.fn(),
}));
vi.mock("@/lib/router-compat", () => ({ useNavigate: () => mocks.navigate, Link: () => null }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { signUp: mocks.temporarySignUp } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  IS_ISOLATED_TEST_MODE: false,
  supabase: { auth: { signInWithPassword: mocks.signIn, signUp: mocks.signUp, signInWithOtp: mocks.otp, getSession: mocks.getSession }, from: mocks.from },
}));
vi.mock("@/lib/role", () => ({
  applyDefaultLangForRole: vi.fn(), clearCachedRoles: vi.fn(), inferFallbackRoleFromUser: () => "executant",
  resolveAccountRealRole: () => "executant", ISOLATED_TEST_ACCOUNTS: {}, signInIsolatedTestAccount: vi.fn(),
}));
vi.mock("@/lib/avatars", () => ({ getUserAvatar: (email: string) => email ? "./avatars/test.png" : null }));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn() } }));

const network = { name:"AuthRetryableFetchError", status:0, message:"Failed to fetch" };
const invalid = { code:"invalid_credentials", status:400, message:"Invalid login credentials" };
function submit() {
  fireEvent.change(screen.getByLabelText("Nom d'utilisateur ou Email"), { target: { value:"qa@example.invalid" } });
  fireEvent.change(screen.getByLabelText("Mot de passe", { exact:true }), { target: { value:"test-password" } });
  fireEvent.click(screen.getByRole("button",{name:"Se connecter",exact:true}));
}
function noMutation() {
  expect(mocks.signUp).not.toHaveBeenCalled();
  expect(mocks.temporarySignUp).not.toHaveBeenCalled();
  expect(mocks.otp).not.toHaveBeenCalled();
  expect(mocks.from).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();
}
beforeEach(() => { vi.resetAllMocks(); localStorage.clear(); sessionStorage.clear(); });
afterEach(cleanup);

describe("Login diagnostics, no real transport", () => {
  it("classifies network but not wrong credential or rate-limit errors", () => {
    for (const error of [network, {message:"Load failed"}, {message:"Network request failed"}, {status:503}, {message:"net::ERR_CONNECTION_RESET"}]) {
      expect(isLoginTransportFailure(error)).toBe(true);
    }
    for (const error of [invalid, {status:429,message:"Too many requests"}, {status:401,message:"Invalid login credentials"}, {message:"Email not confirmed"}, new TypeError("arbitrary UI error")]) {
      expect(isLoginTransportFailure(error)).toBe(false);
    }
  });
  it("shows French and Arabic network message, hides emergency reset, retains exact existing alias attempts", async () => {
    mocks.signIn.mockResolvedValueOnce({error:network}).mockResolvedValue({error:invalid});
    render(<Login />);
    submit();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain(LOGIN_NETWORK_FR));
    expect(screen.getByRole("alert").textContent).toContain(LOGIN_NETWORK_AR);
    expect(screen.getByText(LOGIN_NETWORK_AR).getAttribute("dir")).toBe("rtl");
    expect(screen.queryByRole("button",{name:/Définir un nouveau mot de passe pour/})).toBeNull();
    expect(screen.queryByRole("button",{name:"Mot de passe oublié ?"})).toBeNull();
    expect(mocks.signIn).toHaveBeenCalledTimes(5);
    noMutation();
  });
  it("preserves existing invalid-password diagnostic and recovery controls, no automatic mutation", async () => {
    mocks.signIn.mockResolvedValue({error:invalid});
    render(<Login />);
    submit();
    await screen.findByText("Email ou mot de passe incorrect.");
    expect(screen.getByRole("button",{name:"Mot de passe oublié ?"})).toBeTruthy();
    expect(screen.getByRole("button",{name:/Définir un nouveau mot de passe pour/})).toBeTruthy();
    expect(mocks.signIn).toHaveBeenCalledTimes(5);
    noMutation();
  });
  it("ordinary successful login uses one existing password request and role SELECT only", async () => {
    mocks.signIn.mockResolvedValue({error:null});
    mocks.getSession.mockResolvedValue({data:{session:{user:{id:"fake-user"}}}});
    const eq=vi.fn().mockResolvedValue({data:[{role:"executant"}]});
    const select=vi.fn().mockReturnValue({eq});
    mocks.from.mockReturnValue({select});
    render(<Login />);
    submit();
    await waitFor(()=>expect(mocks.navigate).toHaveBeenCalledWith({to:"/"}));
    expect(mocks.signIn).toHaveBeenCalledTimes(1);
    expect(mocks.from).toHaveBeenCalledWith("user_roles");
    expect(select).toHaveBeenCalledWith("role");
    expect(eq).toHaveBeenCalledWith("user_id","fake-user");
    expect(mocks.signUp).not.toHaveBeenCalled();
    expect(mocks.temporarySignUp).not.toHaveBeenCalled();
    expect(mocks.otp).not.toHaveBeenCalled();
  });
  it("explicit magic-link network error does not invoke password or sign-up operations", async () => {
    mocks.otp.mockResolvedValue({error:network});
    render(<Login />);
    fireEvent.change(screen.getByLabelText("Nom d'utilisateur ou Email"),{target:{value:"qa@example.invalid"}});
    fireEvent.click(screen.getByRole("button",{name:/Recevoir un lien de connexion/}));
    await screen.findByText(LOGIN_NETWORK_FR);
    expect(mocks.otp).toHaveBeenCalledTimes(1);
    expect(mocks.signIn).not.toHaveBeenCalled();
    expect(mocks.signUp).not.toHaveBeenCalled();
    expect(mocks.temporarySignUp).not.toHaveBeenCalled();
    expect(screen.queryByRole("button",{name:"Mot de passe oublié ?"})).toBeNull();
  });
  it("failed avatar falls back to bundled logo then text without image error loop", () => {
    render(<Login />);
    fireEvent.change(screen.getByLabelText("Nom d'utilisateur ou Email"),{target:{value:"qa@example.invalid"}});
    const avatar=screen.getByRole("img",{name:"Avatar"});
    expect(avatar.getAttribute("src")).toContain("avatars/test.png");
    fireEvent.error(avatar);
    const logo=screen.getByRole("img",{name:"Doula Agro"});
    expect(logo.getAttribute("src")).toContain("logo.png");
    fireEvent.error(logo);
    const fallback=screen.getByRole("img",{name:"Doula Agro"});
    expect(fallback.tagName).toBe("SPAN");
    expect(fallback.textContent).toBe("DA");
    expect(loginLogoSource("./avatars/test.png","./logo.png",["./avatars/test.png","./logo.png"])).toBeNull();
    expect(mocks.signIn).not.toHaveBeenCalled();
  });
});
