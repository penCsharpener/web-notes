import { describe, expect, test } from "bun:test";
import {
  activeFilterCount,
  DEFAULT_FILTER,
  filterToApiQuery,
  filterToParams,
  hasAnyFilter,
  isoEndToLocalDate,
  isoToLocalDate,
  localDateToIso,
  localDateToIsoEnd,
  parseFilter,
  patchFilter,
  profileQuery,
  resetFilters,
} from "./filters";

const parse = (s: string) => parseFilter(new URLSearchParams(s));

describe("filters URL sync", () => {
  test("defaults produce an empty query", () => {
    expect(filterToParams(DEFAULT_FILTER).toString()).toBe("");
    expect(parse("")).toEqual(DEFAULT_FILTER);
  });

  test("round trip keeps every field", () => {
    const f = {
      ...DEFAULT_FILTER,
      q: "retry budget",
      key: "/docs",
      domain: "docs.example.com",
      includeSubdomains: true,
      todo: "open" as const,
      reminder: "upcoming" as const,
      expiry: "expiring" as const,
      tags: ["a", "b"],
      dateField: "created" as const,
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-08T00:00:00.000Z",
      deleted: "include" as const,
      sort: "relevance" as const,
      page: 3,
      profile: "work",
    };
    const params = filterToParams(f);
    expect(params.getAll("tags")).toEqual(["a", "b"]);
    expect(parse(params.toString())).toEqual(f);
  });

  test("uses the API parameter names", () => {
    const p = filterToParams({
      ...DEFAULT_FILTER,
      domain: "a.com",
      includeSubdomains: true,
      deleted: "only",
    });
    expect(p.get("domain")).toBe("a.com");
    expect(p.get("includeSubdomains")).toBe("true");
    expect(p.get("deleted")).toBe("only");
  });

  test("expiry: reader default is active, 'all' is explicit in the URL", () => {
    expect(filterToParams({ ...DEFAULT_FILTER, expiry: "active" }).has("expiry")).toBe(false);
    expect(filterToParams({ ...DEFAULT_FILTER, expiry: "all" }).get("expiry")).toBe("all");
    expect(parse("expiry=all").expiry).toBe("all");
    expect(parse("").expiry).toBe("active");
  });

  test("API query always carries expiry and pageSize", () => {
    const p = filterToApiQuery(DEFAULT_FILTER);
    expect(p.get("expiry")).toBe("active");
    expect(p.get("pageSize")).toBe("50");
    expect(p.has("sort")).toBe(false);
  });

  test("invalid values fall back to defaults", () => {
    const f = parse("todo=nope&sort=bogus&page=-4&from=garbage&expiry=x&deleted=1&dateField=z");
    expect(f).toEqual(DEFAULT_FILTER);
  });

  test("sort=relevance needs q", () => {
    expect(parse("sort=relevance").sort).toBe("updated_desc");
    expect(parse("sort=relevance&q=x").sort).toBe("relevance");
    expect(patchFilter(parse("sort=relevance&q=x"), { q: "" }).sort).toBe("updated_desc");
  });

  test("includeSubdomains is dropped without a domain; from must precede to", () => {
    expect(parse("includeSubdomains=true").includeSubdomains).toBe(false);
    const f = parse("from=2026-12-05T00:00:00Z&to=2026-12-01T00:00:00Z");
    expect(f.to).toBe("");
  });

  test("repeated tags are de-duplicated", () => {
    expect(parse("tags=a&tags=a&tags=b").tags).toEqual(["a", "b"]);
  });

  test("a filter change returns to page 1, an explicit page is kept", () => {
    const f = parse("page=4");
    expect(patchFilter(f, { todo: "only" }).page).toBe(1);
    expect(patchFilter(f, { page: 5 }).page).toBe(5);
  });

  test("activeFilterCount ignores q, sort, page", () => {
    expect(activeFilterCount(DEFAULT_FILTER)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTER, q: "x", sort: "updated_asc", page: 2 })).toBe(0);
    expect(
      activeFilterCount({
        ...DEFAULT_FILTER,
        todo: "only",
        expiry: "all",
        tags: ["x"],
        domain: "a.b",
      }),
    ).toBe(4);
  });

  test("resetFilters keeps the sort order", () => {
    const f = resetFilters({ ...DEFAULT_FILTER, todo: "only", q: "x", sort: "created_desc" });
    expect(f).toEqual({ ...DEFAULT_FILTER, sort: "created_desc" });
  });
});

describe("profile filter", () => {
  test("null (all profiles) is the default and is omitted from the URL", () => {
    expect(DEFAULT_FILTER.profile).toBeNull();
    expect(filterToParams(DEFAULT_FILTER).has("profile")).toBe(false);
    expect(parse("profile=").profile).toBeNull();
  });

  test("a profile round-trips through the URL and reaches the API query", () => {
    const f = { ...DEFAULT_FILTER, profile: "work" };
    expect(filterToParams(f).get("profile")).toBe("work");
    expect(parse(filterToParams(f).toString())).toEqual(f);
    expect(filterToApiQuery(f).get("profile")).toBe("work");
    expect(filterToApiQuery(DEFAULT_FILTER).has("profile")).toBe(false);
  });

  test("names are trimmed and lowercased; invalid names mean all profiles", () => {
    expect(parse("profile=%20Work%20").profile).toBe("work");
    expect(parse("profile=no%20spaces").profile).toBeNull();
    expect(parse(`profile=${"a".repeat(51)}`).profile).toBeNull();
    expect(parse("profile=a%2Fb").profile).toBeNull();
  });

  test("counts as an active filter and is cleared by reset", () => {
    const f = { ...DEFAULT_FILTER, profile: "work" };
    expect(activeFilterCount(f)).toBe(1);
    expect(hasAnyFilter(f)).toBe(true);
    expect(resetFilters(f).profile).toBeNull();
  });

  test("selecting a profile returns to page 1", () => {
    expect(patchFilter(parse("page=3"), { profile: "work" }).page).toBe(1);
    expect(patchFilter(parse("page=3&profile=work"), { profile: null }).page).toBe(1);
  });

  test("profileQuery carries only the profile, or nothing for all profiles", () => {
    expect(profileQuery(null)).toBeUndefined();
    expect(profileQuery("work")?.toString()).toBe("profile=work");
  });
});

describe("local date conversion", () => {
  test("from is local 00:00, to is the next local 00:00", () => {
    const from = localDateToIso("2026-12-01");
    const to = localDateToIsoEnd("2026-12-01");
    expect(new Date(from).getHours()).toBe(0);
    expect(new Date(from).getDate()).toBe(1);
    expect(new Date(to).getDate()).toBe(2);
    expect(new Date(to).getHours()).toBe(0);
  });

  test("round trips to the same local date", () => {
    expect(isoToLocalDate(localDateToIso("2026-03-29"))).toBe("2026-03-29");
    expect(isoEndToLocalDate(localDateToIsoEnd("2026-03-29"))).toBe("2026-03-29");
  });

  test("invalid input gives an empty string", () => {
    expect(localDateToIso("")).toBe("");
    expect(localDateToIsoEnd("12/01/2026")).toBe("");
  });
});
