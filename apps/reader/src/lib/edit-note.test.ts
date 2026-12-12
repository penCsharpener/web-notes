import { describe, expect, test } from "bun:test";
import type { Note } from "@wn/shared";
import {
  bodyError,
  buildEditedNote,
  isChanged,
  MAX_BODY_LENGTH,
  parseTags,
  resolveNewProfile,
} from "./edit-note";

const NOTE: Note = {
  id: "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d",
  domain: "example.com",
  matchMode: "exact",
  matchKey: "https://example.com/a",
  url: "https://example.com/a?x=1",
  pageTitle: "Example",
  body: "# Hello\n\ntext",
  tags: ["work"],
  anchor: null,
  isTodo: true,
  isDone: false,
  remindAt: "2026-12-20T09:00:00.000Z",
  expiresAt: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
  deletedAt: null,
  version: 3,
  deviceId: "ext-abc",
  seq: 42,
  profile: "work",
};

describe("parseTags", () => {
  test("splits on commas and spaces, trims, lowercases and dedupes", () => {
    expect(parseTags(" Work, read-later  work,,ÄRGER\tx_1 ")).toEqual({
      tags: ["work", "read-later", "ärger", "x_1"],
      error: null,
    });
    expect(parseTags("")).toEqual({ tags: [], error: null });
  });

  test("rejects characters the server does not accept", () => {
    expect(parseTags("ok #bad").error).toContain('"#bad"');
  });

  test("rejects tags over 50 characters and more than 20 tags", () => {
    expect(parseTags("a".repeat(51)).error).toContain("50");
    expect(parseTags("a".repeat(50)).error).toBeNull();
    const many = Array.from({ length: 21 }, (_, i) => `t${i}`).join(",");
    expect(parseTags(many).error).toContain("20");
  });
});

describe("bodyError", () => {
  test("limits the body length", () => {
    expect(bodyError("x".repeat(MAX_BODY_LENGTH))).toBeNull();
    expect(bodyError("x".repeat(MAX_BODY_LENGTH + 1))).not.toBeNull();
  });
});

describe("buildEditedNote", () => {
  const now = new Date("2026-12-12T08:00:00.000Z");
  const edit = {
    body: "new body",
    tags: ["Todo", "todo", "b"],
    isTodo: true,
    isDone: true,
    profile: "work",
  };

  test("bumps version, advances updatedAt and sets the device", () => {
    const n = buildEditedNote(NOTE, edit, "reader-1", now);
    expect(n.version).toBe(4);
    expect(n.updatedAt).toBe("2026-12-12T08:00:00.000Z");
    expect(n.deviceId).toBe("reader-1");
  });

  test("applies body, normalised tags and todo state", () => {
    const n = buildEditedNote(NOTE, edit, "reader-1", now);
    expect(n.body).toBe("new body");
    expect(n.tags).toEqual(["todo", "b"]);
    expect(n.isTodo).toBe(true);
    expect(n.isDone).toBe(true);
    expect(buildEditedNote(NOTE, { ...edit, isTodo: false }, "r", now).isDone).toBe(false);
  });

  test("keeps every other field unchanged", () => {
    const n = buildEditedNote(NOTE, edit, "reader-1", now);
    for (const k of [
      "id",
      "domain",
      "matchMode",
      "matchKey",
      "url",
      "pageTitle",
      "anchor",
      "remindAt",
      "expiresAt",
      "createdAt",
      "deletedAt",
      "profile",
      "seq",
    ] as const) {
      expect(n[k]).toEqual(NOTE[k]);
    }
  });

  test("updatedAt stays strictly after the previous one when the clock is behind", () => {
    const n = buildEditedNote(NOTE, edit, "reader-1", new Date("2026-01-01T00:00:00.000Z"));
    expect(Date.parse(n.updatedAt)).toBe(Date.parse(NOTE.updatedAt) + 1);
  });
});

describe("buildEditedNote profile", () => {
  const base = { body: "x", tags: [], isTodo: false, isDone: false };
  test("keeps the profile when unchanged", () => {
    expect(buildEditedNote(NOTE, { ...base, profile: "work" }, "r").profile).toBe("work");
  });
  test("moves the note when the profile changes, normalised", () => {
    expect(buildEditedNote(NOTE, { ...base, profile: "private" }, "r").profile).toBe("private");
    expect(buildEditedNote(NOTE, { ...base, profile: " My Notes " }, "r").profile).toBe("my-notes");
  });
  test("keeps the old profile if the new name is invalid", () => {
    expect(buildEditedNote(NOTE, { ...base, profile: "Bad!" }, "r").profile).toBe("work");
  });
});

describe("resolveNewProfile", () => {
  test("empty input is neither a profile nor an error", () => {
    expect(resolveNewProfile("  ")).toEqual({ profile: null, error: null });
  });
  test("normalises valid input", () => {
    expect(resolveNewProfile(" Side Project ")).toEqual({ profile: "side-project", error: null });
  });
  test("reports invalid characters and overlong names", () => {
    expect(resolveNewProfile("a/b").error).toContain('"a/b"');
    expect(resolveNewProfile("a".repeat(51)).error).toContain("50");
    expect(resolveNewProfile("a".repeat(50)).error).toBeNull();
  });
});

describe("isChanged", () => {
  const same = { body: NOTE.body, tags: ["work"], isTodo: true, isDone: false, profile: "work" };
  test("detects changes per field", () => {
    expect(isChanged(NOTE, same)).toBe(false);
    expect(isChanged(NOTE, { ...same, body: "x" })).toBe(true);
    expect(isChanged(NOTE, { ...same, tags: [] })).toBe(true);
    expect(isChanged(NOTE, { ...same, isDone: true })).toBe(true);
    expect(isChanged(NOTE, { ...same, isTodo: false })).toBe(true);
    expect(isChanged(NOTE, { ...same, profile: "default" })).toBe(true);
  });
});
