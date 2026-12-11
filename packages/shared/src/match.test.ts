import { describe, expect, test } from "bun:test";
import {
  buildKey,
  candidateDomains,
  domainFromKey,
  matches,
  normalizeKeyInput,
  normalizeUrl,
  sortBySpecificity,
  specificity,
  validateKey,
} from "./match";
import type { MatchMode } from "./types";

type Case = [number, MatchMode, string, string, boolean];
const cases: Case[] = [
  [
    1,
    "exact",
    "example.com/docs/intro?a=1&b=2",
    "https://www.example.com/docs/intro/?b=2&a=1&utm_source=x#top",
    true,
  ],
  [2, "exact", "example.com/docs/intro?a=1", "https://example.com/docs/intro?a=2", false],
  [3, "exact", "example.com/", "http://example.com", true],
  [4, "ignoreQuery", "example.com/docs/intro", "https://example.com/docs/intro?a=9", true],
  [5, "ignoreQuery", "example.com/docs/intro", "https://example.com/docs/intro/more", false],
  [6, "pathPrefix", "example.com/docs", "https://example.com/docs", true],
  [7, "pathPrefix", "example.com/docs", "https://example.com/docs/a/b?x=1", true],
  [8, "pathPrefix", "example.com/docs", "https://example.com/docsearch", false],
  [9, "pathPrefix", "example.com", "https://example.com/anything", true],
  [10, "domain", "example.com", "https://example.com/x", true],
  [11, "domain", "example.com", "https://api.example.com/x", false],
  [12, "domain", "*.example.com", "https://api.example.com/x", true],
  [13, "domain", "*.example.com", "https://example.com/", true],
  [14, "domain", "*.example.com", "https://badexample.com/", false],
  [15, "wildcard", "github.com/*/issues/*", "https://github.com/org/repo/issues/12", true],
  [16, "wildcard", "github.com/*/issues/*", "https://github.com/org/repo/pulls/12", false],
  [17, "wildcard", "*.google.com/*", "https://mail.google.com/u/0", true],
  [18, "exact", "localhost:3000/app#/settings", "http://localhost:3000/app#/settings", true],
  [19, "exact", "localhost:3000/app", "http://localhost:3000/app#/settings", false],
  [20, "exact", "chrome://extensions", "chrome://extensions", false],
  [21, "exact", "example.com/a+b", "https://example.com/a+b", true],
  [22, "ignoreQuery", "app.io/x#/list", "https://app.io/x?q=1#/list?page=2", true],
];

describe("matches (section 4.4)", () => {
  for (const [n, mode, key, url, expected] of cases) {
    test(`#${n} ${mode} ${key} vs ${url}`, () => {
      expect(matches({ matchMode: mode, matchKey: key }, url)).toBe(expected);
    });
  }
});

describe("normalizeUrl", () => {
  test("returns null for non-http(s) and garbage", () => {
    expect(normalizeUrl("chrome://extensions")).toBeNull();
    expect(normalizeUrl("file:///tmp/a.html")).toBeNull();
    expect(normalizeUrl("not a url")).toBeNull();
  });

  test("normalizes host, path, query and hash", () => {
    const n = normalizeUrl(
      "https://WWW.Example.com:8443//a//b/?z=1&a=2&fbclid=x&utm_medium=y#/r?x=1",
    );
    expect(n).toEqual({
      host: "example.com:8443",
      hostname: "example.com",
      path: "/a/b",
      query: "a=2&z=1",
      hashRoute: "#/r?x=1",
      full: "example.com:8443/a/b?a=2&z=1#/r?x=1",
      noQuery: "example.com:8443/a/b#/r",
    });
  });

  test("plain fragments are dropped, root path kept", () => {
    const n = normalizeUrl("https://example.com#section-2");
    expect(n?.full).toBe("example.com/");
    expect(n?.hashRoute).toBe("");
  });

  test("#! routes count as hash routes", () => {
    expect(normalizeUrl("https://a.io/#!/x")?.hashRoute).toBe("#!/x");
  });
});

describe("buildKey", () => {
  const url = "https://www.example.com/docs/intro/?b=2&a=1&utm_source=x";
  test("per mode", () => {
    expect(buildKey("exact", url)).toBe("example.com/docs/intro?a=1&b=2");
    expect(buildKey("ignoreQuery", url)).toBe("example.com/docs/intro");
    expect(buildKey("pathPrefix", url)).toBe("example.com/docs/intro");
    expect(buildKey("domain", url)).toBe("example.com");
    expect(buildKey("wildcard", url)).toBe("example.com/docs/intro*");
  });
  test("invalid url gives empty key", () => {
    expect(buildKey("exact", "chrome://x")).toBe("");
  });
});

describe("normalizeKeyInput", () => {
  test("trims, strips scheme and www, lowercases host only", () => {
    expect(normalizeKeyInput("exact", "  HTTPS://WWW.Example.COM/Docs/Intro?A=1 ")).toBe(
      "example.com/Docs/Intro?A=1",
    );
  });
  test("handles *. prefix", () => {
    expect(normalizeKeyInput("domain", "*.WWW.Example.com")).toBe("*.example.com");
  });
  test("pathPrefix trailing slash", () => {
    expect(normalizeKeyInput("pathPrefix", "example.com/docs/")).toBe("example.com/docs");
    expect(normalizeKeyInput("pathPrefix", "example.com/")).toBe("example.com");
    expect(normalizeKeyInput("exact", "example.com/")).toBe("example.com/");
  });
});

describe("validateKey", () => {
  test("generic rules", () => {
    expect(validateKey("exact", "")).not.toBeNull();
    expect(validateKey("exact", "a b.com")).not.toBeNull();
    expect(validateKey("exact", `a.com/${"x".repeat(2050)}`)).not.toBeNull();
  });
  test("host modes reject wildcard hosts", () => {
    expect(validateKey("exact", "example.com/a")).toBeNull();
    expect(validateKey("pathPrefix", "*.example.com/a")).not.toBeNull();
    expect(validateKey("ignoreQuery", "/a")).not.toBeNull();
  });
  test("domain", () => {
    expect(validateKey("domain", "example.com")).toBeNull();
    expect(validateKey("domain", "*.example.com")).toBeNull();
    expect(validateKey("domain", "localhost:3000")).toBeNull();
    expect(validateKey("domain", "example.com/x")).not.toBeNull();
    expect(validateKey("domain", "Example.com")).not.toBeNull();
  });
  test("wildcard", () => {
    expect(validateKey("wildcard", "github.com/*/issues/*")).toBeNull();
    expect(validateKey("wildcard", "a*/*")).not.toBeNull();
  });
});

describe("domainFromKey", () => {
  test("extracts host", () => {
    expect(domainFromKey("exact", "example.com/docs?a=1")).toBe("example.com");
    expect(domainFromKey("exact", "localhost:3000/app#/x")).toBe("localhost");
    expect(domainFromKey("domain", "*.example.com")).toBe("example.com");
    expect(domainFromKey("wildcard", "*.google.com/*")).toBe("google.com");
    expect(domainFromKey("wildcard", "github.com/*/issues/*")).toBe("github.com");
    expect(domainFromKey("wildcard", "*/foo")).toBe("*");
    expect(domainFromKey("wildcard", "a*b.com/x")).toBe("*");
  });
});

describe("candidateDomains", () => {
  test("every dot suffix plus *", () => {
    expect(candidateDomains("a.b.example.com")).toEqual([
      "a.b.example.com",
      "b.example.com",
      "example.com",
      "com",
      "*",
    ]);
    expect(candidateDomains("localhost")).toEqual(["localhost", "*"]);
  });
});

describe("specificity", () => {
  test("documented values", () => {
    expect(specificity({ matchMode: "exact", matchKey: "a.com/" })).toBe(5000);
    expect(specificity({ matchMode: "ignoreQuery", matchKey: "a.com/" })).toBe(4000);
    expect(specificity({ matchMode: "pathPrefix", matchKey: "a.com/docs" })).toBe(3000 + 10);
    expect(specificity({ matchMode: "wildcard", matchKey: "a.com/*/b/*" })).toBe(2000 + 9);
    expect(specificity({ matchMode: "domain", matchKey: "a.com" })).toBe(1000);
    expect(specificity({ matchMode: "domain", matchKey: "*.a.com" })).toBe(900);
  });

  test("sort by specificity desc then updatedAt desc", () => {
    const mk = (id: string, matchMode: MatchMode, matchKey: string, updatedAt: string) => ({
      id,
      matchMode,
      matchKey,
      updatedAt,
    });
    const sorted = sortBySpecificity([
      mk("dom", "domain", "a.com", "2026-01-03T00:00:00Z"),
      mk("wild", "wildcard", "a.com/*", "2026-01-03T00:00:00Z"),
      mk("pfx-old", "pathPrefix", "a.com/x", "2026-01-01T00:00:00Z"),
      mk("pfx-new", "pathPrefix", "a.com/y", "2026-01-02T00:00:00Z"),
      mk("exact", "exact", "a.com/x", "2026-01-01T00:00:00Z"),
      mk("iq", "ignoreQuery", "a.com/x", "2026-01-05T00:00:00Z"),
    ]);
    expect(sorted.map((n) => n.id)).toEqual(["exact", "iq", "pfx-new", "pfx-old", "wild", "dom"]);
  });
});
