import {
  buildKey,
  domainFromKey,
  expiryPresets,
  formatDate,
  formatRelativeTime,
  fromDatetimeLocalValue,
  isExpired,
  type MatchMode,
  matches,
  type Note,
  type NoteDraft,
  normalizeKeyInput,
  normalizeUrl,
  type TextAnchor,
  toDatetimeLocalValue,
} from "@wn/shared";
import { Bell, Check, StickyNote, Trash2, TriangleAlert, Unlink, X } from "lucide-react";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { clearDraft, loadDraft, saveDraft } from "../../lib/drafts.ts";
import { RpcError, rpc } from "../../lib/messages.ts";
import { Button, IconButton, Segmented, Select, Switch } from "../../ui/controls.tsx";
import { MarkdownView } from "../../ui/MarkdownView.tsx";
import { keyForMode, MODE_OPTIONS, validateKeyUi } from "../../ui/note-ui.ts";
import { currentSelectionRange } from "../actions.ts";
import { captureAnchor } from "../anchoring/capture.ts";
import { anchors } from "../anchoring/controller.ts";
import { applyFormat, continueList, type EditResult, toggleTask } from "../editor/format.ts";
import { type EditorState, useStore } from "../store.ts";
import { useButtonCenter } from "./FloatingButton.tsx";
import { placeCard } from "./placement.ts";
import { actionForKey, Toolbar } from "./Toolbar.tsx";

interface EditState {
  body: string;
  matchMode: MatchMode;
  matchKey: string;
  isTodo: boolean;
  isDone: boolean;
  remindAt: string | null;
  expiresAt: string | null;
  tags: string[];
  anchor: TextAnchor | null;
}

type ExpiryChoice = "never" | "1d" | "1w" | "1m" | "custom";

const same = (a: EditState, b: EditState): boolean => JSON.stringify(a) === JSON.stringify(b);

function fromNote(n: Note): EditState {
  return {
    body: n.body,
    matchMode: n.matchMode,
    matchKey: n.matchKey,
    isTodo: n.isTodo,
    isDone: n.isDone,
    remindAt: n.remindAt,
    expiresAt: n.expiresAt,
    tags: n.tags,
    anchor: n.anchor,
  };
}

function applyEdit(ta: HTMLTextAreaElement, res: EditResult): void {
  const old = ta.value;
  const next = res.text;
  const max = Math.min(old.length, next.length);
  let p = 0;
  while (p < max && old[p] === next[p]) p++;
  let s = 0;
  while (s < max - p && old[old.length - 1 - s] === next[next.length - 1 - s]) s++;
  const insert = next.slice(p, next.length - s);
  ta.focus();
  ta.setSelectionRange(p, old.length - s);
  let ok = false;
  try {
    ok =
      insert === ""
        ? document.execCommand("delete")
        : document.execCommand("insertText", false, insert);
  } catch {
    ok = false;
  }
  if (!ok || ta.value !== next) {
    ta.setRangeText(insert, p, old.length - s, "end");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
  ta.setSelectionRange(res.selStart, res.selEnd);
}

function lastRect(
  range: Range | undefined | null,
): { left: number; top: number; right: number; bottom: number } | null {
  if (!range) return null;
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  const r = rects[rects.length - 1];
  return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
}

const endOfDayIso = (dateValue: string): string | null => {
  if (!dateValue) return null;
  const [y, m, d] = dateValue.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 23, 59, 0, 0).toISOString();
};
const toDateValue = (iso: string): string => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export function NoteEditor({ state }: { state: EditorState }) {
  const pageNotes = useStore((s) => s.pageNotes);
  const anchorStatus = useStore((s) => s.anchorStatus);
  const layoutTick = useStore((s) => s.layoutTick);
  const closeEditor = useStore((s) => s.closeEditor);
  const button = useButtonCenter();

  const seed = state.seed;
  const [note, setNote] = useState<Note | null>(null);
  const [noteId, setNoteId] = useState<string | null>(
    seed.kind === "existing" ? seed.noteId : null,
  );
  const [loading, setLoading] = useState(seed.kind === "existing");
  const [baseline, setBaseline] = useState<EditState | null>(null);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [confirm, setConfirm] = useState<"none" | "delete" | "discard">("none");
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [expiryChoice, setExpiryChoice] = useState<ExpiryChoice>("never");
  const [tagInput, setTagInput] = useState("");
  const [keyDraft, setKeyDraft] = useState<string | null>(null);

  const card = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const lastPlacement = useRef<ReturnType<typeof placeCard> | null>(null);
  const offscreenSince = useRef<number | null>(null);
  const draftId = noteId ?? `new:${location.host}${location.pathname}:${seed.kind}`;

  // ---- load / init ----
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let n: Note | null = null;
      if (seed.kind === "existing") {
        n = pageNotes.find((x) => x.id === seed.noteId) ?? null;
        if (!n) {
          try {
            n = (await rpc("notes.get", { id: seed.noteId })).note;
          } catch {
            n = null;
          }
        }
        if (cancelled) return;
        if (!n) {
          useStore.getState().showToast("That note is no longer available.");
          closeEditor();
          return;
        }
        setNote(n);
      }
      const s = useStore.getState().settings;
      let base: EditState;
      if (n) base = fromNote(n);
      else if (seed.kind === "site") {
        const host = normalizeUrl(location.href)?.host ?? location.host;
        base = emptyState("domain", host, null);
      } else {
        const m = s.defaultMatchMode;
        base = emptyState(
          m,
          buildKey(m, location.href),
          seed.kind === "selection" ? seed.anchor : null,
        );
      }
      const draft = await loadDraft(
        n ? n.id : `new:${location.host}${location.pathname}:${seed.kind}`,
      );
      if (cancelled) return;
      setBaseline(base);
      if (draft?.matchMode) {
        const restoredState: EditState = {
          ...base,
          body: draft.body,
          matchMode: draft.matchMode as MatchMode,
          matchKey: draft.matchKey,
          isTodo: draft.isTodo,
          isDone: draft.isDone,
          remindAt: draft.remindAt,
          expiresAt: draft.expiresAt,
          tags: draft.tags,
          anchor: draft.anchorRemoved ? null : base.anchor,
        };
        if (!same(restoredState, base)) {
          setEdit(restoredState);
          setRestored(true);
          setExpiryChoice(restoredState.expiresAt ? "custom" : "never");
          setLoading(false);
          return;
        }
      }
      setEdit(base);
      setExpiryChoice(base.expiresAt ? "custom" : "never");
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty = !!(edit && baseline && !same(edit, baseline));
  const isNew = noteId === null;

  // ---- focus on open, restore on close ----
  useEffect(() => {
    if (!loading) {
      const t = ta.current;
      if (t) {
        t.focus();
        t.setSelectionRange(t.value.length, t.value.length);
      }
    }
  }, [loading]);
  useEffect(() => {
    const opener = state.opener;
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [state.opener]);

  // active highlight while open
  useEffect(() => {
    if (!noteId) return;
    useStore.getState().set({ activeNoteId: noteId });
    anchors.setActive([noteId]);
    return () => {
      useStore.getState().set({ activeNoteId: null });
      anchors.setActive([]);
    };
  }, [noteId]);

  // textarea autosize
  useLayoutEffect(() => {
    const t = ta.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.max(160, t.scrollHeight)}px`;
  }, [edit?.body, mode, loading]);

  // ---- draft persistence ----
  useEffect(() => {
    if (!edit || !baseline) return;
    const t = setTimeout(() => {
      if (dirty) {
        void saveDraft(draftId, {
          body: edit.body,
          matchMode: edit.matchMode,
          matchKey: edit.matchKey,
          isTodo: edit.isTodo,
          isDone: edit.isDone,
          remindAt: edit.remindAt,
          expiresAt: edit.expiresAt,
          tags: edit.tags,
          anchorRemoved: baseline.anchor !== null && edit.anchor === null,
          at: Date.now(),
        });
      } else void clearDraft(draftId);
    }, 400);
    return () => clearTimeout(t);
  }, [edit, baseline, dirty, draftId]);

  const patch = useCallback(
    (p: Partial<EditState>) => setEdit((e) => (e ? { ...e, ...p } : e)),
    [],
  );

  const keyError = edit ? validateKeyUi(edit.matchMode, edit.matchKey) : null;
  const matchesPage = useMemo(
    () =>
      edit && !keyError
        ? matches({ matchMode: edit.matchMode, matchKey: edit.matchKey }, location.href)
        : false,
    [edit, keyError],
  );

  // ---- save / delete ----
  const save = useCallback(async (): Promise<boolean> => {
    if (!edit || saving) return false;
    if (keyError) return false;
    setSaving(true);
    setError(null);
    try {
      const draft: NoteDraft = {
        id: noteId ?? undefined,
        matchMode: edit.matchMode,
        matchKey: edit.matchKey,
        url: note?.url ?? location.href,
        pageTitle: note?.pageTitle ?? document.title,
        body: edit.body,
        tags: edit.tags,
        anchor: edit.anchor,
        isTodo: edit.isTodo,
        isDone: edit.isDone,
        remindAt: edit.remindAt,
        expiresAt: edit.expiresAt,
      };
      const res = await rpc("notes.save", { draft });
      void clearDraft(draftId);
      setNote(res.note);
      setNoteId(res.note.id);
      setBaseline(edit);
      setRestored(false);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1200);
      useStore.getState().announce("Note saved");
      return true;
    } catch (e) {
      setError(
        e instanceof RpcError || e instanceof Error ? e.message : "Could not save the note.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  }, [edit, saving, keyError, noteId, note, draftId]);

  const doDelete = async () => {
    if (!noteId) return;
    try {
      await rpc("notes.delete", { id: noteId });
      void clearDraft(draftId);
      const id = noteId;
      closeEditor();
      useStore.getState().showToast("Note deleted", {
        label: "Undo",
        run: () => {
          void rpc("notes.undelete", { id }).then(() =>
            useStore.getState().announce("Note restored"),
          );
        },
      });
      useStore.getState().announce("Note deleted");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the note.");
      setConfirm("none");
    }
  };

  const requestClose = () => {
    if (dirty) setConfirm("discard");
    else {
      void clearDraft(draftId);
      closeEditor();
    }
  };

  const discard = () => {
    void clearDraft(draftId);
    closeEditor();
  };

  // ---- formatting ----
  const format = (action: Parameters<typeof applyFormat>[0]) => {
    const t = ta.current;
    if (!t || mode !== "write") return;
    applyEdit(t, applyFormat(action, t.value, t.selectionStart, t.selectionEnd));
  };

  const onTextKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const a = actionForKey(e.nativeEvent);
    if (a) {
      e.preventDefault();
      format(a);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const t = e.currentTarget;
      if (t.selectionStart === t.selectionEnd) {
        const r = continueList(t.value, t.selectionStart);
        if (r) {
          e.preventDefault();
          applyEdit(t, r);
        }
      }
    }
  };

  const onCardKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === "Enter") {
      e.preventDefault();
      void save();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      setMode((m) => (m === "write" ? "preview" : "write"));
    } else if (e.key === "Escape") {
      if ((e.target as HTMLElement).tagName === "SELECT") return;
      e.preventDefault();
      e.stopPropagation();
      if (confirm !== "none") setConfirm("none");
      else requestClose();
    } else if (e.key === "Tab") {
      const root = card.current;
      if (!root) return;
      const items = [
        ...root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => el.offsetParent !== null || el === document.activeElement);
      const first = items[0];
      const last = items[items.length - 1];
      const active = (root.getRootNode() as ShadowRoot).activeElement;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  };

  // ---- placement ----
  const selRect =
    seed.kind === "selection" && isNew
      ? lastRect(seed.range)
      : noteId && edit?.anchor
        ? lastRect(anchors.rangeOf(noteId))
        : null;
  const textNote = !!edit?.anchor;
  void layoutTick;
  let placement = placeCard({
    vw: window.innerWidth,
    vh: window.innerHeight,
    button,
    selection: textNote ? selRect : null,
    estimatedHeight: 520,
  });
  const offscreen =
    textNote && (!selRect || selRect.bottom < 0 || selRect.top > window.innerHeight);
  if (offscreen && dirty && lastPlacement.current) placement = lastPlacement.current;
  else lastPlacement.current = placement;

  // clean editor closes when its anchor stays out of view for > 1s
  useEffect(() => {
    if (!offscreen || dirty) {
      offscreenSince.current = null;
      return;
    }
    offscreenSince.current ??= Date.now();
    const t = setTimeout(() => {
      if (offscreenSince.current && Date.now() - offscreenSince.current >= 1000) closeEditor();
    }, 1050);
    return () => clearTimeout(t);
  }, [offscreen, dirty, closeEditor, layoutTick]);

  if (loading || !edit || !baseline) return null;

  const modeInfo = MODE_OPTIONS.find((m) => m.value === edit.matchMode);
  const status = noteId ? anchorStatus[noteId] : undefined;
  const orphaned = !!edit.anchor && status === "orphaned" && !isNew;
  const title = edit.anchor
    ? "Note on selected text"
    : edit.matchMode === "domain"
      ? "Note for this domain"
      : edit.matchMode === "pathPrefix" || edit.matchMode === "wildcard"
        ? "Note for matching pages"
        : "Note for this page";
  const expired = isExpired(edit.expiresAt);
  const narrow = placement.width < 400;
  const stamp = note
    ? `Created ${formatDate(note.createdAt)} · Edited ${formatRelativeTime(note.updatedAt)}`
    : "Not saved yet";

  const jump = () => {
    const r = noteId ? anchors.rangeOf(noteId) : null;
    r?.startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const setMatchMode = (m: MatchMode) => {
    patch({ matchMode: m, matchKey: keyForMode(m, location.href, edit.matchKey) });
    setKeyDraft(null);
  };

  const addTags = (raw: string) => {
    const parts = raw
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (!parts.length) return;
    patch({ tags: [...new Set([...edit.tags, ...parts])].slice(0, 20) });
  };

  const style =
    placement.mode === "sheet"
      ? {
          left: 0,
          right: 0,
          bottom: 0,
          width: "auto",
          maxHeight: placement.maxHeight,
          transformOrigin: placement.origin,
        }
      : {
          left: placement.left,
          top: placement.top,
          width: placement.width,
          maxHeight: placement.maxHeight,
          transformOrigin: placement.origin,
        };

  return (
    <div
      ref={card}
      role="dialog"
      aria-modal="false"
      aria-labelledby="wn-ed-title"
      className={`wn-card wn-editor ${placement.mode === "sheet" ? "sheet" : ""}`}
      style={style}
      onKeyDown={onCardKey}
    >
      {placement.mode === "sheet" && <div className="wn-handle" aria-hidden="true" />}
      {/* 1. header */}
      <div className="wn-ed-head">
        <StickyNote
          size={18}
          strokeWidth={1.75}
          style={{ color: "var(--wn-accent-fg)" }}
          aria-hidden="true"
        />
        <h3 id="wn-ed-title">{title}</h3>
        {dirty && <span className="wn-dirty" role="img" aria-label="Unsaved changes" />}
        <span style={{ flex: 1 }} />
        <IconButton label="Close" onClick={requestClose}>
          <X size={18} strokeWidth={1.75} />
        </IconButton>
      </div>

      <div className="wn-ed-scroll">
        {/* 2. anchored quote */}
        {edit.anchor && (
          <div className="wn-ed-sec">
            {orphaned && (
              <div
                className="wn-status"
                style={{ marginBottom: 6, justifyContent: "space-between", alignItems: "center" }}
              >
                <span className="wn-bad">
                  <Unlink size={16} strokeWidth={1.75} aria-hidden="true" /> This text is no longer
                  on the page.
                </span>
                <Button small onClick={() => patch({ anchor: null })}>
                  Keep as page note
                </Button>
              </div>
            )}
            <div className={`wn-quote ${orphaned ? "orphan" : ""}`}>
              <q title={edit.anchor.quote.exact}>{edit.anchor.quote.exact}</q>
            </div>
            {!orphaned && noteId && status === "anchored" && (
              <div style={{ marginTop: 6 }}>
                <button type="button" className="wn-link wn-sm" onClick={jump}>
                  Jump to text
                </button>
              </div>
            )}
            {orphaned && (
              <div style={{ marginTop: 6, display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="wn-link wn-sm"
                  onClick={() => {
                    const r = currentSelectionRange();
                    const res = r ? captureAnchor(r) : null;
                    if (res && "anchor" in res) patch({ anchor: res.anchor });
                    else useStore.getState().showToast("Select the text on the page first.");
                  }}
                >
                  Re-attach to selection
                </button>
              </div>
            )}
          </div>
        )}

        {/* 3. toolbar */}
        <div className="wn-toolbar">
          <Segmented
            label="Editor mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: "write", label: "Write" },
              { value: "preview", label: "Preview" },
            ]}
          />
          <Toolbar disabled={mode === "preview"} narrow={narrow} onAction={format} />
        </div>

        {/* 4. body */}
        <div className="wn-ed-body">
          {restored && (
            <div className="wn-sm wn-muted" style={{ marginBottom: 8 }}>
              Restored unsaved changes.{" "}
              <button
                type="button"
                className="wn-link"
                onClick={() => {
                  setEdit(baseline);
                  setRestored(false);
                  void clearDraft(draftId);
                }}
              >
                Discard
              </button>
            </div>
          )}
          {mode === "write" ? (
            <textarea
              ref={ta}
              className="wn-textarea"
              value={edit.body}
              placeholder="Write a note. Markdown works."
              aria-label="Note text"
              spellCheck
              onChange={(e) => patch({ body: e.target.value })}
              onKeyDown={onTextKey}
              style={{ minHeight: 160 }}
            />
          ) : edit.body.trim() ? (
            <MarkdownView
              source={edit.body}
              onToggleTask={(i) => patch({ body: toggleTask(edit.body, i) })}
            />
          ) : (
            <div className="wn-muted">Nothing to preview yet.</div>
          )}
        </div>

        {/* 5. where it shows */}
        <div className="wn-ed-sec" style={{ borderTop: "1px solid var(--wn-line)" }}>
          <span className="wn-label" id="wn-shows-on">
            Shows on
          </span>
          <Select
            aria-labelledby="wn-shows-on"
            value={edit.matchMode}
            onChange={(e) => setMatchMode(e.target.value as MatchMode)}
          >
            {MODE_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
          <input
            className={`wn-input mono ${keyError ? "invalid" : ""}`}
            style={{ marginTop: 8 }}
            aria-label="Address this note shows on"
            aria-invalid={!!keyError}
            spellCheck={false}
            value={keyDraft ?? edit.matchKey}
            onChange={(e) => {
              setKeyDraft(e.target.value);
              patch({ matchKey: e.target.value });
            }}
            onBlur={() => {
              patch({ matchKey: normalizeKeyInput(edit.matchMode, edit.matchKey) });
              setKeyDraft(null);
            }}
          />
          <div className="wn-help">
            {keyError ? (
              <span className="wn-bad">
                <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" /> {keyError}
              </span>
            ) : (
              <>
                <span>{modeInfo?.help}</span>
                {matchesPage ? (
                  <span className="wn-ok" style={{ whiteSpace: "nowrap" }}>
                    <Check size={16} strokeWidth={1.75} aria-hidden="true" /> Matches this page
                  </span>
                ) : (
                  <span className="wn-bad" style={{ whiteSpace: "nowrap" }}>
                    <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" /> Does not match
                    this page
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        {/* 6. details */}
        <div className="wn-ed-sec wn-grid" style={{ borderTop: "1px solid var(--wn-line)" }}>
          <span className="k">Domain</span>
          <span className="wn-sm" style={{ color: "var(--wn-fg)" }}>
            {keyError ? "" : domainFromKey(edit.matchMode, edit.matchKey)}
          </span>

          <span className="k">To-do</span>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ minWidth: 52 }}>
              <Switch
                checked={edit.isTodo}
                onChange={(v) => patch({ isTodo: v, isDone: v ? edit.isDone : false })}
                label={<span className="wn-sr">To-do</span>}
              />
            </div>
            {edit.isTodo && (
              <label className="wn-cb">
                <input
                  type="checkbox"
                  checked={edit.isDone}
                  onChange={(e) => patch({ isDone: e.target.checked })}
                />
                <i className={edit.isDone ? "on" : ""}>
                  {edit.isDone && <Check size={12} strokeWidth={2.5} />}
                </i>
                Done
              </label>
            )}
          </div>

          <span className="k">Reminder</span>
          <div>
            <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <div className="wn-with-icon">
                <Bell size={16} strokeWidth={1.75} aria-hidden="true" />
                <input
                  type="datetime-local"
                  className="wn-input"
                  aria-label="Reminder"
                  value={edit.remindAt ? toDatetimeLocalValue(edit.remindAt) : ""}
                  onChange={(e) => patch({ remindAt: fromDatetimeLocalValue(e.target.value) })}
                />
              </div>
              {edit.remindAt && (
                <IconButton label="Clear reminder" onClick={() => patch({ remindAt: null })}>
                  <X size={16} strokeWidth={1.75} />
                </IconButton>
              )}
            </div>
            {edit.remindAt && Date.parse(edit.remindAt) <= Date.now() && (
              <div className="wn-sm wn-muted">This time has passed.</div>
            )}
          </div>

          <span className="k">Expires</span>
          <div>
            <Select
              aria-label="Expires"
              value={expiryChoice}
              onChange={(e) => {
                const v = e.target.value as ExpiryChoice;
                setExpiryChoice(v);
                if (v === "never") patch({ expiresAt: null });
                else if (v === "custom")
                  patch({
                    expiresAt:
                      edit.expiresAt ??
                      endOfDayIso(toDateValue(new Date(Date.now() + 7 * 86400000).toISOString())),
                  });
                else {
                  const p = expiryPresets().find((x) => x.id === v);
                  if (p) patch({ expiresAt: p.value });
                }
              }}
            >
              <option value="never">Never</option>
              <option value="1d">In 1 day</option>
              <option value="1w">In 1 week</option>
              <option value="1m">In 1 month</option>
              <option value="custom">Custom date</option>
            </Select>
            {expiryChoice === "custom" && (
              <input
                type="date"
                className="wn-input"
                style={{ marginTop: 8 }}
                aria-label="Expiry date"
                value={edit.expiresAt ? toDateValue(edit.expiresAt) : ""}
                onChange={(e) => patch({ expiresAt: endOfDayIso(e.target.value) })}
              />
            )}
            {edit.expiresAt && (
              <div className={`wn-sm ${expired ? "wn-bad" : "wn-muted"}`}>
                {expired ? "Expired on " : "Expires on "}
                {formatDate(edit.expiresAt)}
              </div>
            )}
          </div>

          <span className="k">Tags</span>
          <div className="wn-tags">
            {edit.tags.map((t) => (
              <span key={t} className="wn-chip">
                {t}
                <button
                  type="button"
                  aria-label={`Remove tag ${t}`}
                  onClick={() => patch({ tags: edit.tags.filter((x) => x !== t) })}
                >
                  <X size={12} strokeWidth={2} />
                </button>
              </span>
            ))}
            <input
              className="wn-tag-input"
              aria-label="Add tag"
              placeholder={edit.tags.length ? "" : "Add tag"}
              value={tagInput}
              onChange={(e) => {
                const v = e.target.value;
                if (v.includes(",")) {
                  addTags(v);
                  setTagInput("");
                } else setTagInput(v);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addTags(tagInput);
                  setTagInput("");
                } else if (e.key === "Backspace" && !tagInput && edit.tags.length) {
                  patch({ tags: edit.tags.slice(0, -1) });
                }
              }}
              onBlur={() => {
                addTags(tagInput);
                setTagInput("");
              }}
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="wn-sm wn-bad" role="alert" style={{ padding: "6px 16px" }}>
          <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" /> {error}
        </div>
      )}

      {/* 7. footer */}
      <div className="wn-ed-foot">
        {confirm === "delete" ? (
          <>
            <span style={{ flex: 1 }}>Delete this note?</span>
            <Button onClick={() => setConfirm("none")}>Cancel</Button>
            <Button variant="danger-fill" onClick={doDelete}>
              Delete
            </Button>
          </>
        ) : confirm === "discard" ? (
          <>
            <span style={{ flex: 1 }}>Discard changes?</span>
            <Button autoFocus onClick={() => setConfirm("none")}>
              Keep editing
            </Button>
            <Button variant="danger-fill" onClick={discard}>
              Discard
            </Button>
          </>
        ) : (
          <>
            {!isNew && (
              <Button variant="danger" onClick={() => setConfirm("delete")}>
                <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" /> Delete
              </Button>
            )}
            <span
              className="wn-stamp"
              title={note ? `Created ${note.createdAt} · Edited ${note.updatedAt}` : undefined}
            >
              {stamp}
            </span>
            <Button
              variant="primary"
              disabled={!dirty || !!keyError || saving}
              onClick={() => void save()}
              title={`Save ${navigator.platform.includes("Mac") ? "⌘" : "Ctrl+"}Enter`}
            >
              {saving ? (
                "Saving…"
              ) : savedFlash ? (
                <>
                  <Check size={16} strokeWidth={2} aria-hidden="true" /> Saved
                </>
              ) : (
                "Save"
              )}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function emptyState(mode: MatchMode, key: string, anchor: TextAnchor | null): EditState {
  return {
    body: "",
    matchMode: mode,
    matchKey: key,
    isTodo: false,
    isDone: false,
    remindAt: null,
    expiresAt: null,
    tags: [],
    anchor,
  };
}
