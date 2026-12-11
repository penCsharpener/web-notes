import { ensurePropertySheet } from "../shadow-styles.ts";

const STYLE_ID = "wn-highlight-style";
const HIGHLIGHT_CSS = `::highlight(wn-notes){background-color:rgb(255 212 59 / 0.42);text-decoration:underline 2px #d9a900;text-underline-offset:3px;}
::highlight(wn-notes-active){background-color:rgb(255 212 59 / 0.7);}`;

let sheet: CSSStyleSheet | null = null;

/** Insert the ::highlight rules once per document (adoptedStyleSheets first: not subject to page CSP). */
export function ensureHighlightStyle(): void {
  if (sheet) {
    // Pages (and other scripts) may reassign adoptedStyleSheets and drop ours.
    if (!document.adoptedStyleSheets.includes(sheet))
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return;
  }
  if (document.getElementById(STYLE_ID)) return;
  try {
    sheet = new CSSStyleSheet();
    sheet.replaceSync(HIGHLIGHT_CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return;
  } catch {
    sheet = null;
  }
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = HIGHLIGHT_CSS;
  (document.head ?? document.documentElement).appendChild(style);
}

export const supportsHighlights = (): boolean =>
  typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight !== "undefined";

/** Test hook: forget the cached sheet. */
export function resetHighlightStyleForTest(): void {
  sheet = null;
}

export function setHighlights(ranges: Range[], active: Range[]): void {
  if (!supportsHighlights()) return;
  ensureHighlightStyle();
  ensurePropertySheet();
  CSS.highlights.set("wn-notes", new Highlight(...ranges));
  CSS.highlights.set("wn-notes-active", new Highlight(...active));
}

export function clearHighlights(): void {
  if (!supportsHighlights()) return;
  CSS.highlights.delete("wn-notes");
  CSS.highlights.delete("wn-notes-active");
}
