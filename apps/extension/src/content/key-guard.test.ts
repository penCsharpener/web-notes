import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

describe("installKeyGuard", () => {
  test("hides keys typed in our shadow UI from the page but not from our handlers", async () => {
    const { installKeyGuard } = await import("./key-guard.ts");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });
    const input = document.createElement("input");
    shadow.appendChild(input);
    const outside = document.createElement("input");
    document.body.appendChild(outside);

    const pageSaw: string[] = [];
    const ourSaw: string[] = [];
    document.addEventListener("keydown", (e) => pageSaw.push((e as KeyboardEvent).key));
    shadow.addEventListener("keydown", (e) => ourSaw.push((e as KeyboardEvent).key));
    const off = installKeyGuard(host);

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true, composed: true }));
    expect(pageSaw).toEqual([]);
    expect(ourSaw).toEqual(["s"]);

    outside.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", bubbles: true, composed: true }),
    );
    expect(pageSaw).toEqual(["k"]);
    off();
  });
});
