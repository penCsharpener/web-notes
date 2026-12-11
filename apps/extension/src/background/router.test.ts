import { describe, expect, test } from "bun:test";

(globalThis as unknown as { chrome: unknown }).chrome = {
  runtime: { getURL: (p: string) => `chrome-extension://abc/${p}` },
};
const { handleMessage, isExtensionPage } = await import("./router.ts");

describe("privileged messages", () => {
  test("isExtensionPage only accepts extension URLs", () => {
    expect(isExtensionPage({ url: "chrome-extension://abc/src/options/index.html" })).toBe(true);
    expect(isExtensionPage({ url: "https://evil.com/", tab: { id: 1 } } as never)).toBe(false);
    expect(isExtensionPage({})).toBe(false);
  });

  for (const type of ["notes.export", "notes.import", "notes.deleteAll", "account.switch"]) {
    test(`${type} is refused from a content script`, () => {
      let res: unknown;
      const kept = handleMessage({ type }, { url: "https://evil.com/" }, (r) => {
        res = r;
      });
      expect(kept).toBe(true);
      expect((res as { ok: boolean }).ok).toBe(false);
    });
  }
});
