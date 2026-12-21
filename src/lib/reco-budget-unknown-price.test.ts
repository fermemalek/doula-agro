import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Static regression guard, not a transaction integration test.
// Remove only when the budget model explicitly represents unknown prices.
describe("Budget: unknown price must not become a free purchase", () => {
  it("does not default missing stock item prices to zero in validation", () => {
    const source = readFileSync(new URL("./reco-validation.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/item\.price\s*(?:\|\||\?\?)\s*0\b/);
  });
});
