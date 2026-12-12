import { SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNote, useNotes, useProfiles } from "../api/hooks";
import { activeFilterCount, type Filter, patchFilter, resetFilters } from "../lib/filters";
import { hasManyProfiles } from "../lib/profiles";
import type { ThemePref } from "../lib/theme";
import { useUrlState } from "../lib/url-state";
import { AppHeader } from "./AppHeader";
import { FilterSidebar } from "./FilterSidebar";
import { NoteDetail } from "./NoteDetail";
import { NoteList } from "./NoteList";
import { Button, IconButton } from "./ui";

function summarize(f: Filter): string {
  const parts: string[] = [];
  parts.push(
    f.expiry === "all"
      ? "All notes"
      : f.expiry === "active"
        ? "Active notes"
        : `${f.expiry[0]?.toUpperCase()}${f.expiry.slice(1)} notes`,
  );
  if (f.profile) parts.push(`profile ${f.profile}`);
  if (f.domain) parts.push(f.domain);
  if (f.todo !== "all") parts.push("to-do");
  if (f.reminder !== "all") parts.push("reminder");
  if (f.tags.length) parts.push(f.tags.map((t) => `#${t}`).join(" "));
  return parts.join(", ");
}

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "SELECT" ||
    el.tagName === "TEXTAREA" ||
    el.isContentEditable
  );
}

export function NotesPage({
  userId,
  theme,
  onTheme,
  onSwitch,
  onForget,
}: {
  userId: string;
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  onSwitch: () => void;
  onForget: () => void;
}) {
  const { filter, noteId, setFilter, selectNote } = useUrlState();
  const notes = useNotes(userId, filter);
  const items = notes.data?.items;
  const fromList = items?.find((n) => n.id === noteId);
  const note = useNote(userId, noteId, fromList);
  const manyProfiles = hasManyProfiles(useProfiles(userId).data?.items);
  const [drawer, setDrawer] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const filtersBtnRef = useRef<HTMLButtonElement>(null);

  const change = useCallback(
    (patch: Partial<Filter>) => setFilter(patchFilter(filter, patch)),
    [filter, setFilter],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to top whenever another note opens
  useEffect(() => {
    paneRef.current?.scrollTo({ top: 0 });
  }, [noteId]);

  // Keyboard: "/" focuses search, j/k or arrows move the selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      const down = e.key === "j" || e.key === "ArrowDown";
      const up = e.key === "k" || e.key === "ArrowUp";
      if (!(down || up) || !items?.length) return;
      if ((e.target as HTMLElement).closest("[role=radiogroup],[role=menu]")) return;
      e.preventDefault();
      const i = items.findIndex((n) => n.id === noteId);
      const next = items[i < 0 ? 0 : Math.min(items.length - 1, Math.max(0, i + (down ? 1 : -1)))];
      if (next) {
        selectNote(next.id, { replace: true });
        requestAnimationFrame(() =>
          document
            .querySelector(`[data-note-id="${next.id}"]`)
            ?.scrollIntoView({ block: "nearest" }),
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, noteId, selectNote]);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawer(false);
        filtersBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  const mobileDetail = noteId !== null;
  const active = activeFilterCount(filter);

  return (
    <div className="flex h-dvh flex-col bg-canvas">
      <AppHeader
        userId={userId}
        q={filter.q}
        onSearch={(q) => change({ q })}
        searchRef={searchRef}
        theme={theme}
        onTheme={onTheme}
        onSwitch={onSwitch}
        onForget={onForget}
      />
      {!mobileDetail && (
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 min-[1100px]:hidden">
          <Button
            ref={filtersBtnRef}
            variant="ghost"
            small
            aria-haspopup="dialog"
            onClick={() => setDrawer(true)}
          >
            <SlidersHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
            {active > 0 ? `Filters (${active})` : "Filters"}
          </Button>
          <span className="min-w-0 truncate text-sm text-muted">{summarize(filter)}</span>
        </div>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-1 min-[720px]:grid-cols-[340px_minmax(0,1fr)] min-[1100px]:grid-cols-[264px_380px_minmax(0,1fr)]">
        <aside
          aria-label="Filters"
          className="hidden overflow-y-auto border-r border-line bg-canvas min-[1100px]:block"
        >
          <FilterSidebar
            userId={userId}
            filter={filter}
            onChange={change}
            onReset={(f) => setFilter(f)}
          />
        </aside>
        <div className={mobileDetail ? "min-h-0 max-[719px]:hidden" : "min-h-0"}>
          <NoteList
            query={notes}
            filter={filter}
            manyProfiles={manyProfiles}
            selectedId={noteId}
            onSelect={(id) => selectNote(id)}
            onSort={(sort) => change({ sort })}
            onPage={(page) => change({ page })}
            onReset={() => setFilter(resetFilters(filter))}
          />
        </div>
        <div
          ref={paneRef}
          className={
            mobileDetail
              ? "min-h-0 overflow-y-auto bg-surface"
              : "min-h-0 overflow-y-auto bg-surface max-[719px]:hidden"
          }
        >
          <NoteDetail
            userId={userId}
            noteId={noteId}
            query={note}
            manyProfiles={manyProfiles}
            onBack={() => selectNote(null, { replace: true })}
          />
        </div>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-40 flex">
          <div
            className="absolute inset-0 bg-ink-950/50"
            aria-hidden="true"
            onClick={() => setDrawer(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Filters"
            className="relative flex h-full w-[min(320px,calc(100vw-48px))] flex-col bg-canvas shadow-float"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface pr-2 pl-4">
              <span className="text-lg font-semibold">Filters</span>
              <IconButton
                autoFocus
                aria-label="Close filters"
                onClick={() => {
                  setDrawer(false);
                  filtersBtnRef.current?.focus();
                }}
              >
                <X size={18} strokeWidth={1.75} />
              </IconButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <FilterSidebar
                userId={userId}
                filter={filter}
                onChange={change}
                onReset={(f) => setFilter(f)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
