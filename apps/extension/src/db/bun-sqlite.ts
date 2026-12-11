import { Database } from "bun:sqlite";
import type { SqlDb } from "./migrations.ts";

/** Test adapter: the same `SqlDb` surface over bun:sqlite. */
export function bunDb(): SqlDb {
  const raw = new Database(":memory:");
  type Bind = unknown[] | Record<string, unknown> | undefined;
  const params = (b: Bind) => (b === undefined ? [] : Array.isArray(b) ? b : [b]);
  return {
    exec(sql, bind) {
      if (bind === undefined) raw.exec(sql);
      else raw.prepare(sql).run(...(params(bind) as never[]));
    },
    all<T>(sql: string, bind?: Bind): T[] {
      return raw.prepare(sql).all(...(params(bind) as never[])) as T[];
    },
  };
}
