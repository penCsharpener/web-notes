import type { Note } from "@wn/shared";

/** Last-write-wins key: (updatedAt, version, deviceId), compared lexicographically. */
export type LwwKey = [number, number, string];

export function lwwKey(n: Pick<Note, "updatedAt" | "version" | "deviceId">): LwwKey {
  return [Date.parse(n.updatedAt), n.version, n.deviceId];
}

/** Returns >0 if a wins over b, <0 if b wins, 0 if equal. */
export function compareLww(
  a: Pick<Note, "updatedAt" | "version" | "deviceId">,
  b: Pick<Note, "updatedAt" | "version" | "deviceId">,
): number {
  const [at, av, ad] = lwwKey(a);
  const [bt, bv, bd] = lwwKey(b);
  if (at !== bt) return at - bt;
  if (av !== bv) return av - bv;
  return ad < bd ? -1 : ad > bd ? 1 : 0;
}

export type RemoteDecision = "insert" | "overwrite" | "keepLocal";

/** Section 7.4 step 2: what to do with a note pulled from the server. */
export function decideRemote(
  local: { note: Note; dirty: boolean } | null,
  remote: Note,
): RemoteDecision {
  if (!local) return "insert";
  if (!local.dirty) return "overwrite";
  return compareLww(remote, local.note) > 0 ? "overwrite" : "keepLocal";
}

export type PushStatusKind = "applied" | "stale" | "rejected";
export type PushOutcome =
  | { kind: "markClean"; dirty: boolean }
  | { kind: "overwrite" }
  | { kind: "keepDirty" }
  | { kind: "reject" }
  | { kind: "ignore" };

/** Section 7.4 step 1: how one push result is applied to the local row. */
export function decidePushResult(
  status: PushStatusKind,
  localVersion: number | null,
  pushedVersion: number,
): PushOutcome {
  if (localVersion === null) return { kind: "ignore" };
  const same = localVersion === pushedVersion;
  switch (status) {
    case "applied":
      return { kind: "markClean", dirty: !same };
    case "stale":
      return same ? { kind: "overwrite" } : { kind: "keepDirty" };
    case "rejected":
      return same ? { kind: "reject" } : { kind: "keepDirty" };
  }
}
