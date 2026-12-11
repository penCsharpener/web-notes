import { normalizeUrl } from "@wn/shared";
import { captureAnchor, isInsideHost } from "./anchoring/capture.ts";
import { getState, type Scope } from "./store.ts";

// --- selection tracking (section 5.2) ---
let lastRange: Range | null = null;
let lastAt = 0;

/** Keep the last non-collapsed selection that is outside our UI for 5 seconds. */
export function trackSelection(): () => void {
  const onChange = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const r = sel.getRangeAt(0);
    if (isInsideHost(r.commonAncestorContainer)) return;
    lastRange = r.cloneRange();
    lastAt = Date.now();
  };
  document.addEventListener("selectionchange", onChange);
  return () => document.removeEventListener("selectionchange", onChange);
}

/** Current selection if there is one, else a cached range younger than 5 s. */
export function currentSelectionRange(): Range | null {
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
    const r = sel.getRangeAt(0);
    if (!isInsideHost(r.commonAncestorContainer)) return r.cloneRange();
  }
  if (lastRange && Date.now() - lastAt < 5000 && lastRange.startContainer.isConnected) {
    return lastRange.cloneRange();
  }
  return null;
}

export function openAllNotes(scope?: Scope): void {
  const s = getState();
  if (scope) {
    s.set({
      sheetMemory: {
        at: Date.now(),
        scope,
        search: "",
        todo: false,
        reminder: false,
        expired: false,
        scroll: 0,
      },
    });
  }
  s.openSheet("all");
}

export function newPageNote(opener?: HTMLElement | null): void {
  getState().openEditor({ kind: "page" }, opener);
}

export function newSiteNote(opener?: HTMLElement | null): void {
  const s = getState();
  const n = normalizeUrl(s.url);
  const existing = s.pageNotes.find((x) => x.matchMode === "domain" && x.matchKey === n?.host);
  if (existing) s.openEditor({ kind: "existing", noteId: existing.id }, opener);
  else s.openEditor({ kind: "site" }, opener);
}

/** New note from the current selection; falls back to a page note when there is none. */
export function newSelectionNote(range: Range | null, opener?: HTMLElement | null): void {
  const s = getState();
  if (!range) return newPageNote(opener);
  const res = captureAnchor(range);
  if ("error" in res) {
    s.showToast(res.error);
    return newPageNote(opener);
  }
  s.openEditor({ kind: "selection", anchor: res.anchor, range }, opener);
}

/** Primary action of the floating button (docs/UI.md 5.1; selection first, see DECISIONS.md). */
export function primaryAction(opener?: HTMLElement | null): void {
  const s = getState();
  if (s.editor) return s.closeEditor();
  const sel = currentSelectionRange();
  if (sel) return newSelectionNote(sel, opener);
  const notes = s.pageNotes;
  if (notes.length === 0) return newPageNote(opener);
  const first = notes[0];
  if (notes.length === 1 && first)
    return s.openEditor({ kind: "existing", noteId: first.id }, opener);
  openAllNotes("page");
}
