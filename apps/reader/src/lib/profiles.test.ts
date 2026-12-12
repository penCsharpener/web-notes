import { describe, expect, test } from "bun:test";
import { hasManyProfiles, profileEntries, showProfileBadge, showProfileSection } from "./profiles";

const ONLY_DEFAULT = [{ profile: "default", count: 12 }];
const TWO = [
  { profile: "default", count: 12 },
  { profile: "work", count: 3 },
];

describe("profiles", () => {
  test("hasManyProfiles needs more than the default profile", () => {
    expect(hasManyProfiles(undefined)).toBe(false);
    expect(hasManyProfiles(ONLY_DEFAULT)).toBe(false);
    expect(hasManyProfiles(TWO)).toBe(true);
  });

  test("the sidebar section is hidden for single-profile users unless a filter is set", () => {
    expect(showProfileSection(undefined, null)).toBe(false);
    expect(showProfileSection(ONLY_DEFAULT, null)).toBe(false);
    expect(showProfileSection(ONLY_DEFAULT, "work")).toBe(true);
    expect(showProfileSection(TWO, null)).toBe(true);
  });

  test("badge: shown for non-default profiles, or for every note when several exist", () => {
    expect(showProfileBadge("default", false)).toBe(false);
    expect(showProfileBadge("work", false)).toBe(true);
    expect(showProfileBadge("default", true)).toBe(true);
  });

  test("profileEntries adds an unknown selected profile with count 0", () => {
    expect(profileEntries(TWO, "work")).toEqual(TWO);
    expect(profileEntries(ONLY_DEFAULT, "gone")).toEqual([
      ...ONLY_DEFAULT,
      { profile: "gone", count: 0 },
    ]);
    expect(profileEntries(undefined, null)).toEqual([]);
  });
});
