import { describe, expect, test } from "bun:test";
import type { Note } from "@wn/shared";
import { excerpt, filterLocal, groupNotes, middleEllipsis } from "./grouping.ts";
import { keyForMode, validateKeyUi } from "./note-ui.ts";

let n = 0;
const mk = (o: Partial<Note> = {}): Note => {
  n++;
  const t = new Date(1_800_000_000_000 + n * 60_000).toISOString();
  return {
    id: `id${n}`,
    domain: "docs.example.com",
    matchMode: "exact",
    matchKey: `docs.example.com/p${n}`,
    url: `https://docs.example.com/p${n}`,
    pageTitle: "",
    body: `Title ${n}\nsecond line`,
    tags: [],
    anchor: null,
    isTodo: false,
    isDone: false,
    remindAt: null,
    expiresAt: null,
    createdAt: t,
    updatedAt: t,
    deletedAt: null,
    version: 1,
    deviceId: "d",
    seq: null,
    profile: "default",
    ...o,
  };
};
const ctx = {
  url: "https://docs.example.com/p1",
  hostname: "docs.example.com",
  now: 1_800_000_000_000 + 10 * 3_600_000,
};

describe("groupNotes", () => {
  test("due reminders come first and are not repeated", () => {
    const due = mk({ remindAt: new Date(ctx.now - 1000).toISOString() });
    const normal = mk();
    const g = groupNotes([normal, due], "page", ctx);
    expect(g[0]).toMatchObject({ label: "Reminders due" });
    expect(g[0]?.notes.map((x) => x.id)).toEqual([due.id]);
    expect(g[1]?.notes.map((x) => x.id)).toEqual([normal.id]);
  });
  test("domain scope groups by match type", () => {
    const here = mk({ matchKey: "docs.example.com/p1", url: "https://docs.example.com/p1" });
    const other = mk({ matchKey: "docs.example.com/other" });
    const whole = mk({ matchMode: "domain", matchKey: "docs.example.com" });
    const g = groupNotes([other, whole, here], "domain", ctx);
    expect(g.map((x) => x.label)).toEqual(["This page", "Other pages", "Whole domain"]);
  });
  test("all scope groups by domain with the current domain first", () => {
    const a = mk({ domain: "zzz.dev", updatedAt: new Date(ctx.now).toISOString() });
    const b = mk({ domain: "docs.example.com" });
    const g = groupNotes([a, b], "all", ctx);
    expect(g.map((x) => x.label)).toEqual(["docs.example.com", "zzz.dev"]);
  });
});

describe("helpers", () => {
  test("excerpt drops the title", () => {
    expect(excerpt(mk({ body: "My title\nthe rest of it" }))).toBe("the rest of it");
  });
  test("middle ellipsis", () => {
    expect(middleEllipsis("abcdefghij", 6)).toBe("abc…ij");
    expect(middleEllipsis("short", 10)).toBe("short");
  });
  test("local filters", () => {
    const a = mk({ isTodo: true, body: "Buy milk" });
    const b = mk({ expiresAt: new Date(ctx.now - 1).toISOString() });
    const all = [a, b];
    expect(
      filterLocal(all, { q: "", todo: false, reminder: false, expired: false }, ctx.now),
    ).toEqual([a]);
    expect(
      filterLocal(all, { q: "", todo: false, reminder: false, expired: true }, ctx.now),
    ).toEqual([b]);
    expect(
      filterLocal(all, { q: "milk", todo: true, reminder: false, expired: false }, ctx.now),
    ).toEqual([a]);
  });
  test("key validation copy and mode switching", () => {
    expect(validateKeyUi("exact", "")).toBe("Enter where this note should show.");
    expect(validateKeyUi("domain", "a.com/x")).toBe("A domain cannot contain a path.");
    expect(validateKeyUi("wildcard", "**")).toBe(
      "This pattern is not valid. Use * as the only wildcard.",
    );
    expect(validateKeyUi("exact", "a.com/x")).toBeNull();
    expect(keyForMode("domain", "https://www.a.com/x?y=1", "")).toBe("a.com");
    expect(keyForMode("ignoreQuery", "https://a.com/x?y=1", "")).toBe("a.com/x");
    expect(keyForMode("wildcard", "https://a.com/x", "a.com/x?y=1")).toBe("a.com/x?y=1");
  });
});
