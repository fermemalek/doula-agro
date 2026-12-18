import { describe, expect, it, vi } from "vitest";
import { captureWeatherSnapshot } from "./weather-snapshot";

describe("MET-02: capture météo, données fictives uniquement", () => {
  it("conserve zéro et convertit le vent sans requête réelle", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ dt: Math.floor(Date.now() / 1000), main: { temp: 0, humidity: 0 }, wind: { speed: 0 } }),
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const snapshot = await captureWeatherSnapshot();
      expect(snapshot.temp_c).toBe(0);
      expect(snapshot.humidity).toBe(0);
      expect(snapshot.wind_ms).toBe(0);
      expect(snapshot.wind_kmh).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it("ne fabrique aucune mesure si le fournisseur est indisponible", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    try {
      const snapshot = await captureWeatherSnapshot();
      expect(snapshot.temp_c).toBeNull();
      expect(snapshot.wind_ms).toBeNull();
      expect(snapshot.wind_kmh).toBeNull();
      expect(snapshot.humidity).toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });

  it("convertit 5 m/s en 18 km/h", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ dt: Math.floor(Date.now() / 1000), wind: { speed: 5 } }),
    }));
    try {
      const snapshot = await captureWeatherSnapshot();
      expect(snapshot.wind_ms).toBe(5);
      expect(snapshot.wind_kmh).toBe(18);
      expect(snapshot.temp_c).toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });
});
