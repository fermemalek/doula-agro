import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cloud = vi.hoisted(() => ({
  from: vi.fn(),
  remove: vi.fn(),
  eq: vi.fn(),
  getUser: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: cloud.from,
    auth: { getUser: cloud.getUser, onAuthStateChange: vi.fn() },
    channel: () => ({ on: () => ({ subscribe: vi.fn() }) }),
  },
}));
vi.mock("react", () => ({
  useEffect: vi.fn(), useState: vi.fn(), useMemo: (f: () => unknown) => f(),
  useCallback: (f: unknown) => f,
}));

const key = "doula-modules";
const historical = ["excel-nectarine-09mars", "excel-pommier-09mars", "excel-olivier-17mars", "fictive-other"];
const raw = JSON.stringify({
  P_TEST: { fertilisation: historical.map(id => ({ id, note: "FICTIVE" })), taille: [{ id: "FICTIVE-retain" }] },
  P_TEST2: { fertilisation: [{ id: historical[0] }] },
}, null, 2);
let stored: string | null;
let setItem: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  stored = raw;
  cloud.from.mockReset().mockReturnValue({ delete: cloud.remove });
  cloud.remove.mockReset().mockReturnValue({ eq: cloud.eq });
  cloud.eq.mockReset().mockResolvedValue({ error: null });
  cloud.getUser.mockReset().mockResolvedValue({ data: { user: null } });
  setItem = vi.fn((k: string, v: string) => { expect(k).toBe(key); stored = v; });
  vi.stubGlobal("window", { addEventListener: vi.fn() });
  vi.stubGlobal("localStorage", { getItem: (k: string) => k === key ? stored : null, setItem });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("legacy module import must never rewrite raw local cache", () => {
  it("preserves all historical demo-like IDs and other modules with zero writes or cloud calls", async () => {
    const mod = await import("@/lib/modules-store");
    expect(stored).toBe(raw);
    expect(setItem).not.toHaveBeenCalled();
    expect(cloud.from).not.toHaveBeenCalled();
    expect(cloud.getUser).not.toHaveBeenCalled();
    expect(mod.getAllModuleRecordsSnapshot("fertilisation").map(r=>r.id)).toEqual([...historical, historical[0]]);
    expect(mod.getAllModuleRecordsSnapshot("taille")).toHaveLength(1);
  });
  it.each([null, "invalid raw {", "[]"])("preserves absent/corrupt/invalid root without rewriting: %s", async (value) => {
    stored = value;
    await import("@/lib/modules-store");
    expect(stored).toBe(value);
    expect(setItem).not.toHaveBeenCalled();
    expect(cloud.from).not.toHaveBeenCalled();
    expect(cloud.getUser).not.toHaveBeenCalled();
  });
  it("keeps the explicit per-record deletion path unchanged (cloud mocked)", async () => {
    const mod = await import("@/lib/modules-store");
    mod.useModuleActions().remove("P_TEST", "fertilisation", historical[0]);
    expect(mod.getAllModuleRecordsSnapshot("fertilisation")).toHaveLength(4);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(cloud.from).toHaveBeenCalledExactlyOnceWith("module_records");
    expect(cloud.remove).toHaveBeenCalledTimes(1);
    expect(cloud.eq).toHaveBeenCalledExactlyOnceWith("id", historical[0]);
  });
});
