import type { DbRequest, WorkerResponse } from "../db/protocol.ts";

/** Owns the single DB worker and relays runtime messages to it. */
const worker = new Worker(new URL("../db/db.worker.ts", import.meta.url), { type: "module" });
const pending = new Map<string, (r: WorkerResponse) => void>();

worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
  const cb = pending.get(ev.data.id);
  if (cb) {
    pending.delete(ev.data.id);
    cb(ev.data);
  }
};
worker.onerror = (ev) => console.error("db worker error", ev.message);

chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
  const m = msg as Partial<DbRequest> | null;
  if (m?.target !== "offscreen" || m.kind !== "db" || !m.id || !m.method) return false;
  const id = m.id;
  pending.set(id, (r) => {
    sendResponse(r.ok ? { ok: true, result: r.result } : { ok: false, error: r.error });
  });
  worker.postMessage({ id, method: m.method, params: m.params });
  return true;
});
