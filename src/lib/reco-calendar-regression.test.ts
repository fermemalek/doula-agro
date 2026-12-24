import { describe, expect, it } from "vitest";
import { addDaysDate, diffDaysDate, avoidFriday, parseDurationToMinutes } from "./reco-validation";

describe("Recommendation calendar regression (synthetic dates)", () => {
  it("preserves calendar rollover across month and year", () => {
    expect(addDaysDate("2027-01-31", 1)).toBe("2027-02-01");
    expect(addDaysDate("2027-12-31", 1)).toBe("2028-01-01");
    expect(addDaysDate("2028-02-28", 1)).toBe("2028-02-29");
  });
  it("keeps the seven-day window inclusive", () => {
    expect(diffDaysDate("2027-02-07", "2027-02-13")).toBe(6);
    expect(diffDaysDate("2027-02-07", "2027-02-14")).toBe(7);
  });
  it("moves ordinary Friday scheduling but preserves explicit exceptions", () => {
    expect(avoidFriday("2027-02-12")).toBe("2027-02-13");
    expect(avoidFriday("2027-02-12", true)).toBe("2027-02-12");
    expect(avoidFriday("2027-02-11")).toBe("2027-02-11");
  });
  it("preserves prescribed durations in minutes", () => {
    expect(parseDurationToMinutes("1h")).toBe(60);
    expect(parseDurationToMinutes("1h30")).toBe(90);
    expect(parseDurationToMinutes("2h30")).toBe(150);
  });
});
