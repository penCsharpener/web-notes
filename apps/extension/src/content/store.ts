import type { Note, SyncState, TextAnchor } from "@wn/shared";
import { create } from "zustand";
import { type ButtonPos, defaultSettings, type ExtSettings } from "../lib/settings.ts";

export type AnchorStatus = "anchored" | "pending" | "orphaned";

/** What the editor opens with. */
export type EditorSeed =
  | { kind: "existing"; noteId: string }
  | { kind: "page" }
  | { kind: "site" }
  | { kind: "selection"; anchor: TextAnchor; range: Range };

export interface EditorState {
  /** changes on every open so the component remounts */
  key: number;
  seed: EditorSeed;
  /** element to restore focus to on close */
  opener: HTMLElement | null;
}

export type SheetKind = "all" | "settings";
export type Scope = "page" | "domain" | "all";

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

export interface SheetMemory {
  at: number;
  scope: Scope;
  search: string;
  todo: boolean;
  reminder: boolean;
  expired: boolean;
  scroll: number;
}

interface State {
  url: string;
  host: string;
  settings: ExtSettings;
  positions: Record<string, ButtonPos>;
  syncState: SyncState | null;
  pageNotes: Note[];
  notesLoaded: boolean;
  anchorStatus: Record<string, AnchorStatus>;
  /** incremented whenever ranges changed or the layout moved (icons recompute) */
  layoutTick: number;
  activeNoteId: string | null;
  editor: EditorState | null;
  sheet: SheetKind | null;
  sheetMemory: SheetMemory | null;
  toast: Toast | null;
  announcement: string;
  fullscreen: boolean;
  /** current selection pill target */
  pill: { x: number; y: number; range: Range } | null;
  ready: boolean;
}

interface Actions {
  set: (p: Partial<State>) => void;
  openEditor: (seed: EditorSeed, opener?: HTMLElement | null) => void;
  closeEditor: () => void;
  openSheet: (s: SheetKind | null) => void;
  showToast: (text: string, action?: Toast["action"]) => void;
  announce: (text: string) => void;
  bumpLayout: () => void;
}

let editorKey = 0;
let toastId = 0;

export const useStore = create<State & Actions>((set) => ({
  url: location.href,
  host: location.host,
  settings: defaultSettings({ userId: "", deviceId: "" }),
  positions: {},
  syncState: null,
  pageNotes: [],
  notesLoaded: false,
  anchorStatus: {},
  layoutTick: 0,
  activeNoteId: null,
  editor: null,
  sheet: null,
  sheetMemory: null,
  toast: null,
  announcement: "",
  fullscreen: false,
  pill: null,
  ready: false,
  set: (p) => set(p),
  openEditor: (seed, opener = null) =>
    set({ editor: { key: ++editorKey, seed, opener }, sheet: null, pill: null }),
  closeEditor: () => set({ editor: null, activeNoteId: null }),
  openSheet: (s) => set(s ? { sheet: s, editor: null } : { sheet: null }),
  showToast: (text, action) => set({ toast: { id: ++toastId, text, action } }),
  announce: (text) => set({ announcement: text }),
  bumpLayout: () => set((s) => ({ layoutTick: s.layoutTick + 1 })),
}));

export const getState = useStore.getState;
