const KEY = "wn.deviceId";
const PREFIX = "reader-";

type Store = Pick<Storage, "getItem" | "setItem">;

function localStore(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function randomPart(): string {
  return globalThis.crypto.randomUUID().replaceAll("-", "");
}

/** Valid device ids: "reader-" plus 1..57 safe characters (the server allows 1..64 chars in total). */
export function isDeviceId(v: string | null): v is string {
  return v !== null && v.length <= 64 && /^reader-[a-z0-9]+$/.test(v);
}

/**
 * Stable per-browser device id ("reader-<random>"), stored in localStorage.
 * Without storage a fresh id is returned each time (still a valid push device id).
 */
export function getDeviceId(store: Store | null = localStore(), random = randomPart): string {
  try {
    const existing = store?.getItem(KEY) ?? null;
    if (isDeviceId(existing)) return existing;
  } catch {
    /* storage blocked */
  }
  const id = `${PREFIX}${random()}`.slice(0, 64);
  try {
    store?.setItem(KEY, id);
  } catch {
    /* storage full or blocked: use the id for this session only */
  }
  return id;
}
