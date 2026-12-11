import { describe, expect, test } from "bun:test";
import { isGuid, normalizeGuid, shortGuid } from "./guid";
import { clearUserId, loadUserId, saveUserId } from "./user";

function memory() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}
const ID = "3f2b9c1e-7a4d-4e21-9b8f-5c0a1d2e3f4a";

describe("guid", () => {
  test("validates 8-4-4-4-12 hex, case-insensitive", () => {
    expect(isGuid(ID)).toBe(true);
    expect(isGuid(ID.toUpperCase())).toBe(true);
    expect(isGuid("3f2b9c1e-7a4d-4e21-9b8f")).toBe(false);
    expect(isGuid(`${ID}0`)).toBe(false);
    expect(isGuid("zf2b9c1e-7a4d-4e21-9b8f-5c0a1d2e3f4a")).toBe(false);
  });
  test("normalizes pasted braces and whitespace", () => {
    expect(normalizeGuid(`  {${ID.toUpperCase()}}\n`)).toBe(ID);
    expect(shortGuid(ID)).toBe("3f2b9c1e");
  });
});

describe("user storage", () => {
  test("remember=true uses localStorage only", () => {
    const s = { local: memory(), session: memory() };
    saveUserId(ID, true, s);
    expect(s.local.getItem("wn.userId")).toBe(ID);
    expect(s.session.getItem("wn.userId")).toBeNull();
    expect(loadUserId(s)).toBe(ID);
  });
  test("remember=false uses sessionStorage only and clears a remembered id", () => {
    const s = { local: memory(), session: memory() };
    saveUserId("old", true, s);
    saveUserId(ID, false, s);
    expect(s.local.getItem("wn.userId")).toBeNull();
    expect(loadUserId(s)).toBe(ID);
  });
  test("clear removes both", () => {
    const s = { local: memory(), session: memory() };
    saveUserId(ID, true, s);
    clearUserId(s);
    expect(loadUserId(s)).toBeNull();
  });
});
