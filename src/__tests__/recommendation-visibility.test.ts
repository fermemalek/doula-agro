import { describe, expect, it } from "vitest";
import { ownRecommendations } from "@/lib/recommendation-visibility";

const ownA = Object.freeze({ id: "qa-1", created_by: "qa-a" });
const foreign = Object.freeze({ id: "qa-2", created_by: "qa-b" });
const ownB = Object.freeze({ id: "qa-3", created_by: "qa-a" });
const rows = Object.freeze([ownA, foreign, ownB]);

describe("Personal recommendations UI scope", () => {
  it("does not show the farm list when the current author has no rows", () => {
    expect(ownRecommendations(Array.from({ length: 67 }, () => foreign), "qa-a")).toEqual([]);
  });
  it.each([null, undefined, ""])("fails closed for missing identity %s", (id) => {
    const invalid = [{ id: "invalid", created_by: "" }, ...rows];
    expect(ownRecommendations(invalid, id)).toEqual([]);
  });
  it("keeps exact author, order, references and input unchanged", () => {
    const result = ownRecommendations(rows, "qa-a");
    expect(result).toEqual([ownA, ownB]);
    expect(result[0]).toBe(ownA);
    expect(rows).toEqual([ownA, foreign, ownB]);
    expect(ownRecommendations(rows, "QA-A")).toEqual([]);
  });
  it("switches scope without retaining previous author's rows", () => {
    expect(ownRecommendations(rows, "qa-b")).toEqual([foreign]);
    expect(ownRecommendations(rows, "qa-a")).toEqual([ownA, ownB]);
    expect(ownRecommendations(rows, null)).toEqual([]);
  });
});
