/// <reference lib="webworker" />
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import wasmUrl from "@sqlite.org/sqlite-wasm/sqlite3.wasm?url";
import { runMigrations, type SqlDb } from "./migrations.ts";
import type { WorkerRequest, WorkerResponse } from "./protocol.ts";
import { Repo } from "./repo.ts";

const port = self as unknown as Worker;

type Bind = unknown[] | Record<string, unknown> | undefined;
interface RawDb {
  exec(opts: { sql: string; bind?: Bind; rowMode?: string; returnValue?: string }): unknown;
}

async function open(): Promise<Repo> {
  const init = sqlite3InitModule as unknown as (o?: object) => ReturnType<typeof sqlite3InitModule>;
  const sqlite3 = await init({
    print: () => {},
    printErr: (...a: unknown[]) => console.error(...a),
    locateFile: (f: string) => (f.endsWith(".wasm") ? wasmUrl : f),
  });
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: "wn-pool", initialCapacity: 6 });
  const raw = new pool.OpfsSAHPoolDb("/website-notes.sqlite3") as unknown as RawDb;
  const db: SqlDb = {
    exec(sql, bind) {
      raw.exec({ sql, bind });
    },
    all<T>(sql: string, bind?: Bind): T[] {
      return raw.exec({
        sql,
        bind,
        rowMode: "object",
        returnValue: "resultRows",
      }) as unknown as T[];
    },
  };
  db.exec("PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;");
  runMigrations(db);
  return new Repo(db);
}

const ready = open();
// Requests are serialized: each one waits for the previous one (SQLite is synchronous anyway).
let queue: Promise<unknown> = ready.catch(() => undefined);

port.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const { id, method, params } = ev.data;
  queue = queue.then(async () => {
    let res: WorkerResponse;
    try {
      const repo = await ready;
      res = { id, ok: true, result: repo.call(method, params) ?? null };
    } catch (e) {
      res = {
        id,
        ok: false,
        error: { code: "db_error", message: e instanceof Error ? e.message : String(e) },
      };
    }
    port.postMessage(res);
  });
};
