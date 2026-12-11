import { describe, expect, test } from "bun:test";
import { formatShort, groupLabel } from "./time";

const NOW = new Date(2026, 11, 11, 15, 0, 0).getTime(); // Fri 11 Dec 2026, local
const minus = (ms: number) => new Date(NOW - ms).toISOString();

describe("formatShort", () => {
  test("minutes, hours, weekday, date", () => {
    expect(formatShort(minus(20_000), NOW)).toBe("now");
    expect(formatShort(minus(5 * 60_000), NOW)).toBe("5m");
    expect(formatShort(minus(3 * 3_600_000), NOW)).toBe("3h");
    expect(formatShort(new Date(2026, 11, 8, 9).toISOString(), NOW, "en")).toBe("Tue");
    expect(formatShort(new Date(2026, 10, 24, 9).toISOString(), NOW, "en")).toBe("Nov 24");
    expect(formatShort(new Date(2025, 10, 24, 9).toISOString(), NOW, "en")).toContain("2025");
  });
});

describe("groupLabel", () => {
  test("buckets by local calendar day", () => {
    expect(groupLabel(new Date(2026, 11, 11, 1).toISOString(), NOW)).toBe("Today");
    expect(groupLabel(new Date(2026, 11, 10, 23).toISOString(), NOW)).toBe("Yesterday");
    expect(groupLabel(new Date(2026, 11, 7).toISOString(), NOW)).toBe("This week");
    expect(groupLabel(new Date(2026, 10, 20).toISOString(), NOW)).toBe("This month");
    expect(groupLabel(new Date(2026, 8, 1).toISOString(), NOW)).toBe("Earlier");
  });
});
