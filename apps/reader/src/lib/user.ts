const KEY = "wn.userId";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function stores(): { local: Store | null; session: Store | null } {
  try {
    return { local: globalThis.localStorage ?? null, session: globalThis.sessionStorage ?? null };
  } catch {
    return { local: null, session: null };
  }
}

/** The stored user ID: localStorage ("remember on this device") first, then sessionStorage. */
export function loadUserId(
  s: { local: Store | null; session: Store | null } = stores(),
): string | null {
  return s.local?.getItem(KEY) ?? s.session?.getItem(KEY) ?? null;
}

export function saveUserId(
  id: string,
  remember: boolean,
  s: { local: Store | null; session: Store | null } = stores(),
): void {
  if (remember) {
    s.local?.setItem(KEY, id);
    s.session?.removeItem(KEY);
  } else {
    s.session?.setItem(KEY, id);
    s.local?.removeItem(KEY);
  }
}

export function clearUserId(s: { local: Store | null; session: Store | null } = stores()): void {
  s.local?.removeItem(KEY);
  s.session?.removeItem(KEY);
}
