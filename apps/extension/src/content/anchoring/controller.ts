import type { Note } from "@wn/shared";
import { type AnchorStatus, getState } from "../store.ts";
import { clearHighlights, setHighlights } from "./highlights.ts";
import { normalizeText, resolveAnchor } from "./resolve.ts";
import { buildTextIndex, HOST_TAG, rangeFromOffsets } from "./text-index.ts";

const GRACE_MS = 3000;
const DEBOUNCE_MS = 400;
const MAX_WAIT_MS = 2000;

/** Owns the live Range objects for anchored notes (runtime state only, never stored). */
class AnchorController {
  readonly ranges = new Map<string, Range>();
  private matched = new Map<string, string>();
  private notes: Note[] = [];
  private observer: MutationObserver | null = null;
  private graceUntil = 0;
  private graceTimer: ReturnType<typeof setTimeout> | undefined;
  private debounce: ReturnType<typeof setTimeout> | undefined;
  private firstPending = 0;
  private activeIds = new Set<string>();

  /** Called after boot or a URL change: start the grace period and drop all state. */
  reset(): void {
    this.ranges.clear();
    this.matched.clear();
    this.graceUntil = Date.now() + GRACE_MS;
    clearHighlights();
    getState().set({ anchorStatus: {} });
    getState().bumpLayout();
  }

  setNotes(notes: Note[]): void {
    this.notes = notes.filter((n) => n.anchor);
    if (Date.now() > this.graceUntil && this.graceUntil === 0)
      this.graceUntil = Date.now() + GRACE_MS;
    this.reanchor();
    this.syncObserver();
  }

  setActive(ids: string[]): void {
    this.activeIds = new Set(ids);
    this.paint();
  }

  /** Resolve every anchor (or only invalid/unresolved ones when `onlyStale`). */
  reanchor(onlyStale = false): void {
    if (!this.notes.length) {
      this.ranges.clear();
      this.matched.clear();
      this.paint();
      getState().set({ anchorStatus: {} });
      return;
    }
    const pendingTargets = onlyStale ? this.notes.filter((n) => !this.isValid(n.id)) : this.notes;
    const status: Record<string, AnchorStatus> = {};
    let index: ReturnType<typeof buildTextIndex> | null = null;
    for (const n of pendingTargets) {
      index ??= buildTextIndex();
      const anchor = n.anchor;
      if (!anchor) continue;
      const span = resolveAnchor(anchor, index);
      const range = span ? rangeFromOffsets(index, span.start, span.end) : null;
      if (span && range) {
        this.ranges.set(n.id, range);
        this.matched.set(n.id, normalizeText(index.text.slice(span.start, span.end)));
      } else {
        this.ranges.delete(n.id);
        this.matched.delete(n.id);
      }
    }
    const live = new Set(this.notes.map((n) => n.id));
    for (const id of [...this.ranges.keys()]) if (!live.has(id)) this.ranges.delete(id);
    for (const n of this.notes) {
      status[n.id] = this.ranges.has(n.id)
        ? "anchored"
        : Date.now() < this.graceUntil
          ? "pending"
          : "orphaned";
    }
    if (Object.values(status).includes("pending")) {
      clearTimeout(this.graceTimer);
      this.graceTimer = setTimeout(
        () => this.reanchor(true),
        Math.max(50, this.graceUntil - Date.now() + 20),
      );
    }
    getState().set({ anchorStatus: status });
    this.paint();
  }

  private isValid(id: string): boolean {
    const r = this.ranges.get(id);
    if (!r) return false;
    if (!r.startContainer.isConnected || !r.endContainer.isConnected || r.collapsed) return false;
    return normalizeText(r.toString()) === this.matched.get(id);
  }

  private paint(): void {
    const all = [...this.ranges.values()];
    const active = [...this.activeIds]
      .map((id) => this.ranges.get(id))
      .filter((r): r is Range => !!r);
    if (!all.length) clearHighlights();
    else setHighlights(all, active);
    getState().bumpLayout();
  }

  rangeOf(id: string): Range | undefined {
    return this.ranges.get(id);
  }

  private syncObserver(): void {
    if (!this.notes.length) {
      this.observer?.disconnect();
      this.observer = null;
      return;
    }
    if (this.observer) return;
    this.observer = new MutationObserver((records) => {
      const relevant = records.some((r) => {
        const el =
          r.target.nodeType === Node.ELEMENT_NODE ? (r.target as Element) : r.target.parentElement;
        return !el?.closest(HOST_TAG);
      });
      if (!relevant) return;
      if (!this.firstPending) this.firstPending = Date.now();
      clearTimeout(this.debounce);
      const wait = Math.max(
        0,
        Math.min(DEBOUNCE_MS, MAX_WAIT_MS - (Date.now() - this.firstPending)),
      );
      this.debounce = setTimeout(() => {
        this.firstPending = 0;
        this.reanchor(true);
      }, wait);
    });
    this.observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  destroy(): void {
    this.observer?.disconnect();
    this.observer = null;
    clearTimeout(this.debounce);
    clearTimeout(this.graceTimer);
    this.ranges.clear();
    clearHighlights();
  }
}

export const anchors = new AnchorController();
