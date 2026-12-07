import { describe, expect, it } from "vitest";
import { isDateInRange, isValidDateString, isValidRange } from "./validation";

describe("isValidDateString", () => {
  it("accepts real YYYY-MM-DD dates", () => {
    expect(isValidDateString("2026-01-05")).toBe(true);
    expect(isValidDateString("2028-02-29")).toBe(true);
  });

  it("rejects impossible calendar dates", () => {
    expect(isValidDateString("2026-13-40")).toBe(false);
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("2026-02-29")).toBe(false);
    expect(isValidDateString("2026-00-10")).toBe(false);
  });

  it("rejects wrong formats and non-strings", () => {
    expect(isValidDateString("2026-1-5")).toBe(false);
    expect(isValidDateString("2026/01/05")).toBe(false);
    expect(isValidDateString("2026-01-05T00:00:00Z")).toBe(false);
    expect(isValidDateString("")).toBe(false);
    expect(isValidDateString(undefined)).toBe(false);
    expect(isValidDateString(20260105)).toBe(false);
  });
});

describe("isValidRange", () => {
  it("accepts start < end and start === end", () => {
    expect(isValidRange("2026-01-05", "2026-01-11")).toBe(true);
    expect(isValidRange("2026-01-05", "2026-01-05")).toBe(true);
  });

  it("rejects start > end", () => {
    expect(isValidRange("2026-01-11", "2026-01-05")).toBe(false);
  });

  it("rejects invalid dates", () => {
    expect(isValidRange("2026-13-40", "2026-12-31")).toBe(false);
    expect(isValidRange("2026-01-01", "2026-02-30")).toBe(false);
  });
});

describe("isDateInRange", () => {
  const start = "2026-01-05";
  const end = "2026-01-11";

  it("includes both boundaries", () => {
    expect(isDateInRange(start, start, end)).toBe(true);
    expect(isDateInRange(end, start, end)).toBe(true);
  });

  it("includes dates inside the range", () => {
    expect(isDateInRange("2026-01-08", start, end)).toBe(true);
  });

  it("excludes dates outside the range", () => {
    expect(isDateInRange("2026-01-04", start, end)).toBe(false);
    expect(isDateInRange("2026-01-12", start, end)).toBe(false);
    expect(isDateInRange("2025-01-08", start, end)).toBe(false);
  });

  it("returns false for an invalid date format", () => {
    expect(isDateInRange("2026-13-40", start, end)).toBe(false);
    expect(isDateInRange("2026-02-30", "2026-02-01", "2026-03-31")).toBe(false);
  });

  it("returns false when the range itself is inverted", () => {
    expect(isDateInRange("2026-01-08", end, start)).toBe(false);
  });
});
