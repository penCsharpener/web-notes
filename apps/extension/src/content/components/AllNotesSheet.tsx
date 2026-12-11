import { deriveTitle, matches, type Note, type NoteFilter, normalizeUrl } from "@wn/shared";
import {
  Bell,
  BellRing,
  Hourglass,
  Search,
  SquareCheck,
  StickyNote,
  Unlink,
  X,
} from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { rpc } from "../../lib/messages.ts";
import { Checkbox, IconButton, Segmented } from "../../ui/controls.tsx";
import { excerpt, filterLocal, groupNotes, middleEllipsis } from "../../ui/grouping.ts";
import { isDue, isExpiredNote, isNavigable, shortTime } from "../../ui/note-ui.ts";
import { type Scope, useStore } from "../store.ts";

const MEMORY_MS = 5 * 60_000;

export function AllNotesSheet() {
  const pageNotes = useStore((s) => s.pageNotes);
  const url = useStore((s) => s.url);
  const memory = useStore((s) => s.sheetMemory);
  const anchorStatus = useStore((s) => s.anchorStatus);
  const hostname = normalizeUrl(url)?.hostname ?? location.hostname;

  const fresh = memory && Date.now() - memory.at < MEMORY_MS ? memory : null;
  const [scope, setScope] = useState<Scope>(fresh?.scope ?? (pageNotes.length ? "page" : "all"));
  const [search, setSearch] = useState(fresh?.search ?? "");
  const [todo, setTodo] = useState(fresh?.todo ?? false);
  const [reminder, setReminder] = useState(fresh?.reminder ?? false);
  const [expired, setExpired] = useState(fresh?.expired ?? false);
  const [debounced, setDebounced] = useState(search);
  const [items, setItems] = useState<Note[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [slow, setSlow] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const scrollRef = useRef(fresh?.scroll ?? 0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 120);
    return () => clearTimeout(t);
  }, [search]);

  // persist memory on unmount
  const stateRef = useRef({ scope, search, todo, reminder, expired });
  stateRef.current = { scope, search, todo, reminder, expired };
  useEffect(
    () => () => {
      useStore.getState().set({
        sheetMemory: {
          at: Date.now(),
          ...stateRef.current,
          scroll: list.current?.scrollTop ?? scrollRef.current,
        },
      });
    },
    [],
  );

  const filterForServer = useMemo<NoteFilter>(() => {
    const f: NoteFilter = {
      q: debounced.trim() || undefined,
      todo: todo ? "only" : "all",
      reminder: reminder ? "has" : "all",
      expiry: expired ? "expired" : "active",
      sort: "updated_desc",
      pageSize: 200,
    };
    if (scope === "domain") f.domain = hostname;
    return f;
  }, [debounced, todo, reminder, expired, scope, hostname]);

  const load = useCallback(async () => {
    setLoading(true);
    const slowTimer = setTimeout(() => setSlow(true), 150);
    try {
      if (scope === "page") {
        setItems(filterLocal(pageNotes, { q: debounced, todo, reminder, expired }));
      } else {
        const res = await rpc("notes.search", { filter: filterForServer });
        setItems(res.items);
      }
      const all = await rpc("notes.search", { filter: { pageSize: 1 } });
      setTotal(all.total);
    } catch {
      setItems([]);
    } finally {
      clearTimeout(slowTimer);
      setSlow(false);
      setLoading(false);
    }
  }, [scope, pageNotes, debounced, todo, reminder, expired, filterForServer]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (list.current && scrollRef.current) list.current.scrollTop = scrollRef.current;
  }, []);

  const active = !!(search || todo || reminder || expired);
  const groups = useMemo(
    () => groupNotes(items, scope, { url, hostname }),
    [items, scope, url, hostname],
  );

  const close = () => useStore.getState().openSheet(null);

  const openNote = (
    n: Note,
    e: { ctrlKey: boolean; metaKey: boolean; button?: number },
    el: HTMLElement | null,
  ) => {
    const store = useStore.getState();
    const newTab = e.ctrlKey || e.metaKey || e.button === 1;
    if (matches(n, url) && !newTab) {
      store.openSheet(null);
      store.openEditor({ kind: "existing", noteId: n.id }, null);
      return;
    }
    if (isNavigable(n)) {
      void rpc("ui.openUrl", { url: n.url, noteId: n.id, newTab });
      if (!newTab) store.openSheet(null);
      return;
    }
    store.openSheet(null);
    store.openEditor({ kind: "existing", noteId: n.id }, el);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "/" && (e.target as HTMLElement).tagName !== "INPUT") {
      e.preventDefault();
      searchBox.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const rows = [...(list.current?.querySelectorAll<HTMLElement>(".wn-row") ?? [])];
      if (!rows.length) return;
      const root = list.current?.getRootNode() as ShadowRoot;
      const i = rows.indexOf(root.activeElement as HTMLElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        rows[Math.min(rows.length - 1, i + 1)]?.focus();
      } else if (i >= 0) {
        e.preventDefault();
        if (i === 0) searchBox.current?.focus();
        else rows[i - 1]?.focus();
      }
    }
  };

  useEffect(() => {
    searchBox.current?.focus();
  }, []);

  const clear = () => {
    setSearch("");
    setTodo(false);
    setReminder(false);
    setExpired(false);
  };

  const empty = !loading && items.length === 0;

  return (
    <div
      className="wn-sheet"
      role="dialog"
      aria-labelledby="wn-all-title"
      aria-modal="false"
      onKeyDown={onKey}
    >
      <div className="wn-sh-head">
        <h3 id="wn-all-title">All notes{total !== null && <span>{total}</span>}</h3>
        <IconButton label="Close" onClick={close}>
          <X size={18} strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="wn-sh-pad">
        <div className="wn-with-icon">
          <Search size={16} strokeWidth={1.75} aria-hidden="true" />
          <input
            ref={searchBox}
            className="wn-input"
            placeholder="Search notes"
            aria-label="Search notes"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Segmented
          full
          label="Scope"
          value={scope}
          onChange={setScope}
          options={[
            { value: "page", label: "This page" },
            { value: "domain", label: "This domain" },
            { value: "all", label: "All" },
          ]}
        />
        <div className="wn-filters">
          <Checkbox checked={todo} onChange={setTodo} label="To-do" />
          <Checkbox checked={reminder} onChange={setReminder} label="Has reminder" />
          <Checkbox checked={expired} onChange={setExpired} label="Expired" />
          {active && (
            <button
              type="button"
              className="wn-btn sm"
              style={{ marginLeft: "auto" }}
              onClick={clear}
            >
              Clear
            </button>
          )}
        </div>
      </div>
      <div
        className="wn-list"
        ref={list}
        onScroll={(e) => {
          scrollRef.current = e.currentTarget.scrollTop;
        }}
      >
        {loading && slow && items.length === 0 && (
          <div aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} style={{ padding: "12px 16px", display: "grid", gap: 8 }}>
                <div className="wn-skel" style={{ width: "60%" }} />
                <div className="wn-skel" style={{ width: "90%" }} />
                <div className="wn-skel" style={{ width: "40%" }} />
              </div>
            ))}
          </div>
        )}
        {empty && <EmptyState scope={scope} active={active} hostname={hostname} onClear={clear} />}
        {groups.map((g) => (
          <section key={g.id} aria-label={g.label ?? "Notes"}>
            {g.label && (
              <div className="wn-ghead">
                {g.label}
                <span>{g.notes.length}</span>
              </div>
            )}
            {g.notes.map((n) => (
              <NoteRow
                key={n.id}
                note={n}
                orphaned={anchorStatus[n.id] === "orphaned"}
                current={matches(n, url)}
                onOpen={openNote}
              />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

function NoteRow({
  note,
  orphaned,
  onOpen,
}: {
  note: Note;
  orphaned: boolean;
  current: boolean;
  onOpen: (
    n: Note,
    e: { ctrlKey: boolean; metaKey: boolean; button?: number },
    el: HTMLElement | null,
  ) => void;
}) {
  const due = isDue(note);
  const expired = isExpiredNote(note);
  const soon =
    !!note.expiresAt && !expired && Date.parse(note.expiresAt) - Date.now() < 7 * 86_400_000;
  const parts: string[] = [];
  if (note.isTodo) parts.push(note.isDone ? "Done to-do" : "To-do");
  if (note.remindAt) parts.push(due ? "Reminder due" : "Has reminder");
  if (expired) parts.push("Expired");
  else if (soon) parts.push("Expires soon");
  if (orphaned) parts.push("Text not found");
  const ex = excerpt(note);
  return (
    <button
      type="button"
      className="wn-row"
      onClick={(e) => onOpen(note, e, e.currentTarget)}
      onAuxClick={(e) =>
        e.button === 1 &&
        onOpen(note, { ctrlKey: false, metaKey: false, button: 1 }, e.currentTarget)
      }
      aria-label={`${deriveTitle(note)}. ${parts.join(", ")}`}
    >
      <div className="wn-r1">
        <b>{deriveTitle(note)}</b>
        <span className="wn-sm wn-muted wn-tnum" title={note.updatedAt}>
          {shortTime(note.updatedAt)}
        </span>
      </div>
      {ex && <div className="wn-r2">{ex}</div>}
      <div className="wn-r3">
        {note.matchMode === "domain" ? (
          <span className="key" style={{ fontFamily: "inherit" }}>
            Whole domain
          </span>
        ) : (
          <span className="key wn-mono" title={note.matchKey}>
            {middleEllipsis(note.matchKey)}
          </span>
        )}
        <span className="icons">
          {note.isTodo && <SquareCheck size={16} strokeWidth={1.75} aria-hidden="true" />}
          {note.remindAt &&
            (due ? (
              <BellRing className="wn-due" size={16} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Bell size={16} strokeWidth={1.75} aria-hidden="true" />
            ))}
          {(expired || soon) && (
            <Hourglass
              className={expired ? "wn-due" : ""}
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}
          {orphaned && <Unlink size={16} strokeWidth={1.75} aria-hidden="true" />}
        </span>
      </div>
    </button>
  );
}

function EmptyState({
  scope,
  active,
  hostname,
  onClear,
}: {
  scope: Scope;
  active: boolean;
  hostname: string;
  onClear: () => void;
}) {
  let a = "No notes yet";
  let b = "Your notes from every site will show up here.";
  if (active) {
    a = "Nothing matches";
    b = "Try a different search or clear filters.";
  } else if (scope === "page") {
    a = "No notes on this page";
    b = "Click the yellow button to add one.";
  } else if (scope === "domain") {
    a = "No notes on this domain";
    b = `Notes you add on any page of ${hostname} show up here.`;
  }
  return (
    <div className="wn-empty">
      <StickyNote
        size={22}
        strokeWidth={1.75}
        style={{ color: "var(--wn-faint)" }}
        aria-hidden="true"
      />
      <div>{a}</div>
      <div className="wn-sm wn-muted">{b}</div>
      {active && (
        <button type="button" className="wn-btn" onClick={onClear}>
          Clear filters
        </button>
      )}
    </div>
  );
}
