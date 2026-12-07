import { describe, expect, it } from "vitest";
import { calculateProgress, progressFromStatuses, sumProgress } from "./progress";

describe("calculateProgress", () => {
  it("1/4 => 25%", () => {
    expect(calculateProgress(1, 4)).toEqual({ done: 1, total: 4, percent: 25, empty: false });
  });

  it("3/4 => 75%", () => {
    expect(calculateProgress(3, 4).percent).toBe(75);
  });

  it("2/3 => 67% (rounded)", () => {
    expect(calculateProgress(2, 3).percent).toBe(67);
  });

  it("0/0 => empty with null percent (not 0%)", () => {
    expect(calculateProgress(0, 0)).toEqual({ done: 0, total: 0, percent: null, empty: true });
  });

  it("0/3 => 0% and not empty", () => {
    expect(calculateProgress(0, 3)).toEqual({ done: 0, total: 3, percent: 0, empty: false });
  });

  it("4/4 => 100%", () => {
    expect(calculateProgress(4, 4).percent).toBe(100);
  });
});

describe("progressFromStatuses", () => {
  it("counts carried_over in the denominator but not the numerator", () => {
    const progress = progressFromStatuses(["done", "carried_over", "carried_over", "todo"]);
    expect(progress).toEqual({ done: 1, total: 4, percent: 25, empty: false });
  });

  it("counts only done in the numerator", () => {
    expect(progressFromStatuses(["done", "done", "done", "doing"]).percent).toBe(75);
  });

  it("empty list => empty progress", () => {
    expect(progressFromStatuses([])).toEqual({ done: 0, total: 0, percent: null, empty: true });
  });
});

describe("sumProgress", () => {
  it("sums done/total across progresses (goal achievement)", () => {
    const result = sumProgress([calculateProgress(1, 4), calculateProgress(3, 4), calculateProgress(0, 0)]);
    expect(result).toEqual({ done: 4, total: 8, percent: 50, empty: false });
  });

  it("weights by task count, not by averaging percentages", () => {
    // 1/1 (100%) + 0/3 (0%) => 1/4 = 25%, not 50%
    expect(sumProgress([calculateProgress(1, 1), calculateProgress(0, 3)]).percent).toBe(25);
  });

  it("all empty or no progresses => empty", () => {
    expect(sumProgress([calculateProgress(0, 0)])).toEqual({ done: 0, total: 0, percent: null, empty: true });
    expect(sumProgress([])).toEqual({ done: 0, total: 0, percent: null, empty: true });
  });
});
