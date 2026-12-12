import { MAX_PROFILE_CHARS, PROFILE_RX } from "./constants";

/** True if `name` is a valid profile name (same rule as the server). */
export function isValidProfile(name: string): boolean {
  return name.length >= 1 && name.length <= MAX_PROFILE_CHARS && PROFILE_RX.test(name);
}

/**
 * Turns user input into a profile name: trim, lowercase, whitespace runs to "-".
 * Returns null if the result is still not a valid profile name.
 */
export function normalizeProfile(input: string): string | null {
  const name = input.trim().toLowerCase().replace(/\s+/g, "-");
  return isValidProfile(name) ? name : null;
}
