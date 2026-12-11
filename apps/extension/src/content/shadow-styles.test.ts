import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { ensureHighlightStyle } from "./anchoring/highlights.ts";
import {
  ensurePropertySheet,
  installStyles,
  resetPropertySheetForTest,
  splitProperties,
} from "./shadow-styles.ts";

describe("adopted sheets survive page resets", () => {
  beforeAll(() => GlobalRegistrator.register());
  afterAll(() => GlobalRegistrator.unregister());

  test("property sheet is re-adopted when a page drops it", () => {
    resetPropertySheetForTest();
    const host = document.createElement("div");
    document.body.appendChild(host);
    installStyles(host.attachShadow({ mode: "open" }), '@property --x{syntax:"*";inherits:false}');
    expect(document.adoptedStyleSheets).toHaveLength(1);
    document.adoptedStyleSheets = []; // a page script reassigns the list
    ensurePropertySheet();
    expect(document.adoptedStyleSheets).toHaveLength(1);
    ensurePropertySheet(); // idempotent
    expect(document.adoptedStyleSheets).toHaveLength(1);
  });

  test("highlight sheet is re-adopted when a page drops it", () => {
    document.adoptedStyleSheets = [];
    ensureHighlightStyle();
    expect(document.adoptedStyleSheets).toHaveLength(1);
    document.adoptedStyleSheets = [];
    ensureHighlightStyle();
    expect(document.adoptedStyleSheets).toHaveLength(1);
  });
});

describe("splitProperties", () => {
  test("moves @property rules out and keeps the rest", () => {
    const css = `@layer base{a{color:red}}
@property --tw-shadow{syntax:"*";inherits:false;initial-value:0 0 #0000}
@property --tw-translate-x{syntax:"<length-percentage>";inherits:false;initial-value:0}
.b{--tw-shadow:1px}`;
    const { properties, rest } = splitProperties(css);
    expect(properties.match(/@property/g)).toHaveLength(2);
    expect(rest).not.toContain("@property");
    expect(rest).toContain(".b{--tw-shadow:1px}");
    expect(rest).toContain("@layer base");
  });
});
