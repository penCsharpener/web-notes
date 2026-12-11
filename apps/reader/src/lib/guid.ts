export const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Trim, drop braces and inner whitespace, lowercase. Accepts a pasted `{...}` GUID. */
export function normalizeGuid(input: string): string {
  return input.replace(/[\s{}]/g, "").toLowerCase();
}

export function isGuid(value: string): boolean {
  return GUID_RE.test(value);
}

/** First 8 characters, shown in the header ID button. */
export function shortGuid(id: string): string {
  return id.slice(0, 8);
}
