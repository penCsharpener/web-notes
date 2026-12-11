import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { CLIENT_VERSION } from "./api.ts";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");

test("API, extension and CLIENT_VERSION share one version", () => {
  const ext = (JSON.parse(read("apps/extension/package.json")) as { version: string }).version;
  const api = /<Version>([^<]+)<\/Version>/.exec(read("apps/api/Directory.Build.props"))?.[1];
  expect(CLIENT_VERSION).toBe(ext);
  expect(api).toBe(ext);
});
