// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://fermemalek.github.io/doula-agro/"}
import React from "react";
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import LoginPage from "@/pages/Login";

const signInWithOtpMock = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  IS_ISOLATED_TEST_MODE: false,
  supabase: {
    auth: {
      signInWithOtp: (...args: any[]) => signInWithOtpMock(...args),
      signInWithPassword: vi.fn(),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
  },
}));

vi.mock("@/lib/role", () => ({
  applyDefaultLangForRole: vi.fn(),
  clearCachedRoles: vi.fn(),
  inferFallbackRoleFromUser: vi.fn().mockReturnValue("admin"),
  resolveAccountRealRole: vi.fn().mockReturnValue("admin"),
  ISOLATED_TEST_ACCOUNTS: {},
  signInIsolatedTestAccount: vi.fn(),
}));

describe("Connexion autonome Magic Link PKCE — Parcours complet", () => {
  beforeEach(() => {
    signInWithOtpMock.mockReset();
    signInWithOtpMock.mockResolvedValue({ data: {}, error: null });
  });

  it("envoie le lien magique sans mot de passe avec shouldCreateUser: false et le callback GitHub Pages (/doula-agro/)", async () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    const emailInput = screen.getByPlaceholderText(/jean@example\.com/i);
    fireEvent.change(emailInput, { target: { value: "fermemalek@gmail.com" } });

    const magicBtn = screen.getByRole("button", { name: /lien de connexion par e-mail/i });
    fireEvent.click(magicBtn);

    await waitFor(() => {
      expect(signInWithOtpMock).toHaveBeenCalledTimes(1);
    });

    const callArg = signInWithOtpMock.mock.calls[0][0];
    expect(callArg.email).toBe("fermemalek@gmail.com");
    expect(callArg.options.shouldCreateUser).toBe(false);
    expect(callArg.options.emailRedirectTo).toBe(
      "https://fermemalek.github.io/doula-agro/"
    );
    expect(screen.getByText(/Lien envoyé/i)).toBeInTheDocument();
  });
});
