import { describe, expect, test } from "bun:test";
import { DEFAULT_PROFILE } from "./constants";
import { isValidProfile, normalizeProfile } from "./profile";

describe("isValidProfile", () => {
  test("accepts lowercase letters, digits, _ and -", () => {
    for (const n of [DEFAULT_PROFILE, "work", "work-2_b", "büro", "a".repeat(50)])
      expect(isValidProfile(n)).toBe(true);
  });
  test("rejects everything else", () => {
    for (const n of ["", "Work", "my work", "a.b", "work\n", "a".repeat(51)])
      expect(isValidProfile(n)).toBe(false);
  });
});

describe("normalizeProfile", () => {
  test("trims, lowercases and turns spaces into dashes", () => {
    expect(normalizeProfile("  Work  ")).toBe("work");
    expect(normalizeProfile("My  Private Stuff")).toBe("my-private-stuff");
    expect(normalizeProfile("Büro")).toBe("büro");
  });
  test("returns null if still invalid", () => {
    expect(normalizeProfile("")).toBeNull();
    expect(normalizeProfile("   ")).toBeNull();
    expect(normalizeProfile("a.b")).toBeNull();
    expect(normalizeProfile("a".repeat(51))).toBeNull();
  });
});
