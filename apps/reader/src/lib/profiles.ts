import { DEFAULT_PROFILE, type ProfileCount } from "@wn/shared";

/** True when the user has more than the default profile. */
export function hasManyProfiles(items: readonly ProfileCount[] | undefined): boolean {
  return (items?.length ?? 0) > 1;
}

/**
 * The sidebar's profile section is hidden for single-profile users, but stays visible while a
 * profile filter is set (e.g. from a shared URL) so it can be cleared.
 */
export function showProfileSection(
  items: readonly ProfileCount[] | undefined,
  selected: string | null,
): boolean {
  return hasManyProfiles(items) || selected !== null;
}

/** A note shows its profile when it is not "default" or when several profiles exist. */
export function showProfileBadge(profile: string, manyProfiles: boolean): boolean {
  return manyProfiles || profile !== DEFAULT_PROFILE;
}

/**
 * Sidebar entries: the API list, plus the selected profile if the API does not know it
 * (count 0), so the active filter is always visible.
 */
export function profileEntries(
  items: readonly ProfileCount[] | undefined,
  selected: string | null,
): ProfileCount[] {
  const list = [...(items ?? [])];
  if (selected && !list.some((p) => p.profile === selected))
    list.push({ profile: selected, count: 0 });
  return list;
}
