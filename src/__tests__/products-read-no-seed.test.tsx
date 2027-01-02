// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FertilizerProduct } from "@/data/fertilizers";

const m = vi.hoisted(() => ({
  getUser: vi.fn(), maybeSingle: vi.fn(), upsert: vi.fn(), send: vi.fn(),
  authCb: undefined as undefined | ((event: string) => void),
  realtimeCb: undefined as undefined | ((payload: unknown) => void),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: m.getUser,
      onAuthStateChange: (fn: (event: string) => void) => { m.authCb = fn; },
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: m.maybeSingle }) }), upsert: m.upsert }),
    channel: (name: string) => {
      const channel = {
        on: (_event: unknown, _filter: unknown, cb: (payload: unknown) => void) => {
          if (name === "realtime-catalog-sync") m.realtimeCb = cb;
          return channel;
        },
        subscribe: () => channel,
        send: m.send,
      };
      return channel;
    },
  },
}));
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Catalogue produits : consultation sans création automatique", () => {
  it("GET vide au montage et aux réveils conserve les défauts locaux ; lecture valide et action explicite restent possibles", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    localStorage.clear();
    m.getUser.mockResolvedValue({ data: { user: { id: "FICTIVE-A" } } });
    m.maybeSingle.mockResolvedValue({ data: null, error: null });
    m.upsert.mockResolvedValue({ error: null });
    const store = await import("@/lib/products-store");
    const hook = renderHook(() => ({ products: store.useProducts(), actions: store.useProductActions() }));
    await act(settle);
    const defaults = hook.result.current.products;
    expect(defaults.length).toBeGreaterThan(0);
    expect(m.maybeSingle).toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(301);
      m.authCb?.("SIGNED_IN");
      m.authCb?.("TOKEN_REFRESHED");
      window.dispatchEvent(new Event("focus"));
      m.realtimeCb?.({ new: { title: "__SYSTEM_PRODUCTS_CATALOG__" } });
      await settle();
    });
    expect(m.maybeSingle.mock.calls.length).toBeGreaterThanOrEqual(6);
    expect(hook.result.current.products).toEqual(defaults);
    expect(m.getUser).not.toHaveBeenCalled();
    expect(m.upsert).not.toHaveBeenCalled();
    const fixture = { name: "FICTIVE-PRODUCT-READ", unit: "kg", note: "FICTIVE", type: "FICTIVE", price: 1, solubility: 1, time: 1 } as FertilizerProduct;
    m.maybeSingle.mockResolvedValue({ data: { payload: { products: [fixture] } }, error: null });
    await act(async () => { window.dispatchEvent(new Event("focus")); await settle(); });
    expect(hook.result.current.products.some(p => p.name === fixture.name)).toBe(true);
    expect(m.upsert).not.toHaveBeenCalled();
    const manual = { ...fixture, name: "FICTIVE-PRODUCT-MANUAL" };
    await act(async () => { hook.result.current.actions.add(manual); await settle(); });
    expect(m.upsert).toHaveBeenCalledTimes(1);
    expect(m.upsert.mock.calls[0][0]).toMatchObject({ title: "__SYSTEM_PRODUCTS_CATALOG__", created_by: "FICTIVE-A" });
    expect(hook.result.current.products.some(p => p.name === manual.name)).toBe(true);
  });
});
