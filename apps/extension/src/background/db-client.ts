import type {
  DbMethod,
  DbParams,
  DbRequest,
  DbResponse,
  DbResult,
  WorkerResponse,
} from "../db/protocol.ts";

export class DbError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 15_000;
let creating: Promise<void> | null = null;

/** Chrome: make sure the offscreen document (which owns the DB worker) exists. */
export async function ensureOffscreen(): Promise<void> {
  if (creating) return creating;
  creating = (async () => {
    const ctx = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT" as never] });
    if (!ctx.length) {
      try {
        await chrome.offscreen.createDocument({
          url: "src/offscreen/offscreen.html",
          reasons: ["WORKERS" as never],
          justification: "Run SQLite (WASM + OPFS) in a dedicated worker",
        });
      } catch (e) {
        // A parallel creation (e.g. after SW restart) is fine.
        if (!String(e).includes("Only a single offscreen")) throw e;
      }
    }
  })().finally(() => {
    creating = null;
  });
  return creating;
}

// --- Firefox: worker inside the background page ---
let ffWorker: Worker | null = null;
const ffPending = new Map<string, (r: WorkerResponse) => void>();

function firefoxWorker(): Worker {
  if (!ffWorker) {
    ffWorker = new Worker(new URL("../db/db.worker.ts", import.meta.url), { type: "module" });
    ffWorker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const cb = ffPending.get(ev.data.id);
      if (cb) {
        ffPending.delete(ev.data.id);
        cb(ev.data);
      }
    };
  }
  return ffWorker;
}

const hasOffscreen = (): boolean => typeof chrome.offscreen !== "undefined";

async function send(req: DbRequest): Promise<DbResponse> {
  if (!hasOffscreen()) {
    return new Promise<DbResponse>((resolve) => {
      ffPending.set(req.id, resolve);
      firefoxWorker().postMessage({ id: req.id, method: req.method, params: req.params });
    });
  }
  let lastErr: unknown;
  for (let attempt = 0; attempt < 6; attempt++) {
    await ensureOffscreen();
    try {
      const res = (await chrome.runtime.sendMessage(req)) as DbResponse | undefined;
      if (res) return res;
      lastErr = new Error("offscreen document did not answer");
    } catch (e) {
      lastErr = e; // receiver not ready yet
    }
    await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
  }
  throw new DbError("offscreen", lastErr instanceof Error ? lastErr.message : String(lastErr));
}

export async function db<M extends DbMethod>(method: M, params: DbParams[M]): Promise<DbResult[M]> {
  const req: DbRequest = {
    target: "offscreen",
    kind: "db",
    id: crypto.randomUUID(),
    method,
    params: params as never,
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(
      () => rej(new DbError("timeout", `Database call ${method} timed out`)),
      TIMEOUT_MS,
    );
  });
  try {
    const res = await Promise.race([send(req), timeout]);
    if (!res.ok) throw new DbError(res.error.code, res.error.message);
    return (res.result ?? undefined) as DbResult[M];
  } finally {
    clearTimeout(timer);
  }
}
