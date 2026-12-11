import { describe, expect, test } from "bun:test";
import { getDeviceId, isDeviceId } from "./device";

function memory() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
}

describe("device id", () => {
  test("creates a reader-<random> id and keeps it", () => {
    const s = memory();
    const a = getDeviceId(s);
    expect(a).toMatch(/^reader-[a-z0-9]{32}$/);
    expect(a.length).toBeLessThanOrEqual(64);
    expect(s.getItem("wn.deviceId")).toBe(a);
    expect(getDeviceId(s)).toBe(a);
  });

  test("replaces an invalid stored id", () => {
    const s = memory();
    s.setItem("wn.deviceId", "garbage id");
    const id = getDeviceId(s, () => "abc123");
    expect(id).toBe("reader-abc123");
    expect(s.getItem("wn.deviceId")).toBe("reader-abc123");
  });

  test("caps the id at 64 characters", () => {
    expect(getDeviceId(memory(), () => "a".repeat(100)).length).toBe(64);
  });

  test("works without storage", () => {
    expect(isDeviceId(getDeviceId(null))).toBe(true);
  });
});
