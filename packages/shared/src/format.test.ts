import { describe, expect, test } from "bun:test";
import {
  dateRangePreset,
  expiryPresets,
  formatRelativeTime,
  fromDatetimeLocalValue,
  isExpired,
  reminderPresets,
  toDatetimeLocalValue,
} from "./format";

const now = new Date(2026, 11, 11, 10, 0, 0); // Fri 2026-12-11 10:00 local

describe("formatRelativeTime", () => {
  test("units", () => {
    const base = now.getTime();
    expect(formatRelativeTime(new Date(base - 5 * 60_000).toISOString(), base, "en")).toBe(
      "5 minutes ago",
    );
    expect(formatRelativeTime(new Date(base + 2 * 3_600_000).toISOString(), base, "en")).toBe(
      "in 2 hours",
    );
    expect(formatRelativeTime(new Date(base - 86_400_000).toISOString(), base, "en")).toBe(
      "yesterday",
    );
    expect(formatRelativeTime(new Date(base - 10_000).toISOString(), base, "en")).toBe("now");
  });
  test("invalid input", () => {
    expect(formatRelativeTime("nope", now)).toBe("");
  });
});

describe("presets", () => {
  test("reminder presets", () => {
    const p = reminderPresets(now);
    expect(p.map((x) => x.id)).toEqual(["in1h", "evening", "tomorrow", "nextMonday"]);
    expect(new Date(p[1]?.value ?? "").getHours()).toBe(18);
    const mon = new Date(p[3]?.value ?? "");
    expect(mon.getDay()).toBe(1);
    expect(mon.getHours()).toBe(9);
    expect(mon.getDate()).toBe(14);
  });
  test("evening omitted when past; Monday is never today", () => {
    const late = new Date(2026, 11, 14, 19, 0, 0); // Monday 19:00
    const p = reminderPresets(late);
    expect(p.map((x) => x.id)).toEqual(["in1h", "tomorrow", "nextMonday"]);
    expect(new Date(p[2]?.value ?? "").getDate()).toBe(21);
  });
  test("expiry presets", () => {
    expect(expiryPresets(now).map((x) => x.id)).toEqual(["1d", "1w", "1m"]);
  });
  test("date range presets", () => {
    const r = dateRangePreset("today", now);
    expect(new Date(r.from).getHours()).toBe(0);
    expect(Date.parse(r.to) - Date.parse(r.from)).toBeGreaterThan(0);
    expect(new Date(dateRangePreset("7d", now).from).getDate()).toBe(5);
  });
});

describe("datetime-local", () => {
  test("round trip", () => {
    const iso = "2026-12-12T08:00:00.000Z";
    expect(fromDatetimeLocalValue(toDatetimeLocalValue(iso))).toBe(iso);
    expect(fromDatetimeLocalValue("")).toBeNull();
    expect(toDatetimeLocalValue("x")).toBe("");
  });
  test("isExpired", () => {
    expect(isExpired(null)).toBe(false);
    expect(isExpired("2000-01-01T00:00:00Z")).toBe(true);
    expect(isExpired("2999-01-01T00:00:00Z")).toBe(false);
  });
});
