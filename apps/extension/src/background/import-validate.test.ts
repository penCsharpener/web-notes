import { describe, expect, test } from "bun:test";
import { isHttpUrl } from "../lib/url-safe.ts";
import { validateImportedNote } from "./import-validate.ts";

const good = () => ({
  id: "11111111-1111-4111-8111-000000000001",
  domain: "a.com",
  matchMode: "exact",
  matchKey: "a.com/x",
  url: "https://a.com/x",
  pageTitle: "t",
  body: "hello",
  tags: ["a"],
  anchor: null,
  isTodo: false,
  isDone: false,
  remindAt: null,
  expiresAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  deletedAt: null,
  version: 1,
  deviceId: "d",
  seq: null,
});

describe("validateImportedNote", () => {
  test("accepts a well-formed note", () => {
    expect(validateImportedNote(good())?.id).toBe(good().id);
  });
  test.each([
    ["javascript url", { url: "javascript:alert(1)" }],
    ["file url", { url: "file:///etc/passwd" }],
    ["bad date", { updatedAt: "yesterday" }],
    ["bad remindAt", { remindAt: "nope" }],
    ["tags not strings", { tags: [1] }],
    ["isTodo not boolean", { isTodo: "yes" }],
    ["version zero", { version: 0 }],
    ["body not string", { body: 5 }],
    ["unknown matchMode", { matchMode: "regex" }],
  ])("rejects %s", (_n, over) => {
    expect(validateImportedNote({ ...good(), ...over })).toBeNull();
  });
  test("rejects non-objects", () => {
    expect(validateImportedNote(null)).toBeNull();
    expect(validateImportedNote("x")).toBeNull();
  });
});

describe("isHttpUrl", () => {
  test("only absolute http(s)", () => {
    expect(isHttpUrl("https://a.com/")).toBe(true);
    expect(isHttpUrl("http://a.com/")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("chrome://settings")).toBe(false);
    expect(isHttpUrl("/x")).toBe(false);
    expect(isHttpUrl(undefined)).toBe(false);
  });
});
