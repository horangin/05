import { describe, expect, it } from "vitest";
import { absoluteAppUrl, safeNext } from "./redirect";

describe("safeNext", () => {
  it.each(["/", "/weeks", "/goals?year=2026", "/today#top"])("keeps same-origin relative path %s", (next) => {
    expect(safeNext(next)).toBe(next);
  });

  it.each([
    null,
    undefined,
    "",
    "//evil.com",
    "/\\evil.com",
    "/path\\..\\evil",
    "https://evil.com",
    "evil.com",
    "javascript:alert(1)",
    "/\tevil",
    "/\n/evil.com",
  ])("falls back to / for %j", (next) => {
    expect(safeNext(next)).toBe("/");
  });
});

describe("absoluteAppUrl", () => {
  it("resolves against the app base and never leaves its origin", () => {
    expect(absoluteAppUrl("http://localhost:3000", "/weeks")).toBe("http://localhost:3000/weeks");
    expect(absoluteAppUrl("http://localhost:3000", "//evil.com")).toBe("http://localhost:3000/");
  });
});
