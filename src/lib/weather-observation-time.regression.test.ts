import { describe, expect, it, vi } from "vitest";
import { captureWeatherSnapshot } from "./weather-snapshot";

// MET-02 / stress 24: regression contract, intentionally red until fixed.
// No real weather request or agronomic freshness threshold.
describe("MET-02: observation time must not be replaced by capture time", () => {
  it.each([undefined, 1893459600])("rejects missing or future observation time (%s)", async (dt) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ dt, main: { temp: 12, humidity: 50 }, wind: { speed: 2 } }),
    }));
    try {
      const snapshot = await captureWeatherSnapshot();
      expect(snapshot.temp_c).toBeNull();
      expect(snapshot.wind_ms).toBeNull();
      expect(snapshot.humidity).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
