import { describe, expect, test } from "bun:test";
import {
  defaultSettings,
  isGuid,
  type KeyValueArea,
  loadPositions,
  loadSettings,
  mergeSettings,
  normalizeServerUrl,
  parseGuid,
  SETTINGS_KEY,
  savePosition,
  saveSettings,
  validateServerUrl,
} from "./settings.ts";

const ids = { userId: "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b", deviceId: "dev-1" };

function memoryArea(
  init: Record<string, unknown> = {},
): KeyValueArea & { data: Record<string, unknown> } {
  const data = { ...init };
  return {
    data,
    async get(key) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(items) {
      Object.assign(data, items);
    },
  };
}

describe("defaults and merge", () => {
  test("defaults match the spec", () => {
    const d = defaultSettings(ids);
    expect(d).toMatchObject({
      serverUrl: "",
      syncEnabled: true,
      syncIntervalMin: 5,
      positionScope: "perSite",
      fadeWhenIdle: true,
      defaultMatchMode: "exact",
      autoCleanExpired: true,
      showReminders: true,
      theme: "system",
      snapToEdges: true,
    });
    expect(d.disabledHosts).toEqual([]);
  });
  test("garbage input falls back to defaults and is sanitized", () => {
    const s = mergeSettings(
      {
        userId: "nope",
        syncIntervalMin: 7,
        theme: "purple",
        defaultMatchMode: "regex",
        serverUrl: "http://x.vpn:5080///",
        disabledHosts: ["a.com", "a.com", 3],
        globalButtonPosition: { edge: "left", xRatio: 4, yRatio: -1 },
      },
      ids,
    );
    expect(s.userId).toBe(ids.userId);
    expect(s.syncIntervalMin).toBe(5);
    expect(s.theme).toBe("system");
    expect(s.defaultMatchMode).toBe("exact");
    expect(s.serverUrl).toBe("http://x.vpn:5080");
    expect(s.disabledHosts).toEqual(["a.com"]);
    expect(s.globalButtonPosition).toEqual({ edge: "left", xRatio: 1, yRatio: 0 });
  });
  test("valid stored values survive", () => {
    const s = mergeSettings(
      { ...defaultSettings(ids), syncIntervalMin: 15, theme: "dark", positionScope: "global" },
      ids,
    );
    expect(s.syncIntervalMin).toBe(15);
    expect(s.theme).toBe("dark");
    expect(s.positionScope).toBe("global");
  });
});

describe("profile", () => {
  test("defaults to default, also for settings stored before profiles existed", async () => {
    expect(defaultSettings(ids).profile).toBe("default");
    const { profile: _, ...old } = defaultSettings(ids);
    expect(mergeSettings(old, ids).profile).toBe("default");
    const area = memoryArea({ [SETTINGS_KEY]: { ...old, serverUrl: "http://h:1" } });
    const s = await loadSettings(area);
    expect(s.profile).toBe("default");
    expect(s.serverUrl).toBe("http://h:1");
  });
  test("is normalized; invalid values fall back to default", () => {
    expect(mergeSettings({ profile: "work" }, ids).profile).toBe("work");
    expect(mergeSettings({ profile: "  Work Laptop " }, ids).profile).toBe("work-laptop");
    expect(mergeSettings({ profile: "no/slash" }, ids).profile).toBe("default");
    expect(mergeSettings({ profile: "" }, ids).profile).toBe("default");
    expect(mergeSettings({ profile: "x".repeat(51) }, ids).profile).toBe("default");
    expect(mergeSettings({ profile: 7 }, ids).profile).toBe("default");
  });
  test("saveSettings switches the profile and keeps the rest", async () => {
    const area = memoryArea();
    const s = await loadSettings(area);
    const next = await saveSettings({ profile: "private" }, area);
    expect(next.profile).toBe("private");
    expect(next.userId).toBe(s.userId);
    expect((await loadSettings(area)).profile).toBe("private");
  });
});

describe("validation helpers", () => {
  test("GUID parsing strips braces and whitespace", () => {
    expect(isGuid(ids.userId)).toBe(true);
    expect(parseGuid(`  {${ids.userId.toUpperCase()}}  `)).toBe(ids.userId);
    expect(parseGuid("1234")).toBeNull();
  });
  test("server URL", () => {
    expect(validateServerUrl("")).toBeNull();
    expect(validateServerUrl("https://notes.example.com")).toBeNull();
    expect(validateServerUrl("http://notes.vpn:5080")).toBeNull();
    expect(validateServerUrl("notes.example.com")).not.toBeNull();
    expect(validateServerUrl("ftp://x.y")).not.toBeNull();
    expect(normalizeServerUrl(" http://a:1/// ")).toBe("http://a:1");
  });
});

describe("storage round trip", () => {
  test("first load creates ids and persists defaults", async () => {
    const area = memoryArea();
    const s = await loadSettings(area);
    expect(isGuid(s.userId)).toBe(true);
    expect(area.data[SETTINGS_KEY]).toBeDefined();
    const again = await loadSettings(area);
    expect(again.userId).toBe(s.userId);
    expect(again.deviceId).toBe(s.deviceId);
  });
  test("saveSettings patches and keeps ids", async () => {
    const area = memoryArea();
    const s = await loadSettings(area);
    const next = await saveSettings({ serverUrl: "http://h:1/", theme: "dark" }, area);
    expect(next.serverUrl).toBe("http://h:1");
    expect(next.theme).toBe("dark");
    expect(next.userId).toBe(s.userId);
  });
  test("button positions per host", async () => {
    const area = memoryArea();
    await savePosition("a.com", { edge: "left", xRatio: 0, yRatio: 0.3 }, area);
    await savePosition("b.com", { edge: "right", xRatio: 1, yRatio: 0.9 }, area);
    expect((await loadPositions(area))["a.com"]?.edge).toBe("left");
    await savePosition("a.com", null, area);
    expect(Object.keys(await loadPositions(area))).toEqual(["b.com"]);
  });
});
