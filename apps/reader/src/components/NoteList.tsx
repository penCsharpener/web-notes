import type { Note, SortOrder } from "@wn/shared";
import { Fragment, useMemo } from "react";
import { ApiError } from "../api/client";
import type { useNotes } from "../api/hooks";
import { type Filter, hasAnyFilter, PAGE_SIZE } from "../lib/filters";
import { groupLabel } from "../lib/time";
import { NoteCard } from "./NoteCard";
import { Pagination } from "./Pagination";
import { Button, Select } from "./ui";

type NotesQuery = ReturnType<typeof useNotes>;

const SORT_OPTIONS: Array<{ value: SortOrder; label: string }> = [
  { value: "updated_desc", label: "Recently updated" },
  { value: "updated_asc", label: "Least recently updated" },
  { value: "created_desc", label: "Recently created" },
  { value: "remind_asc", label: "Reminder soonest" },
  { value: "relevance", label: "Best match" },
];

function groupKey(sort: SortOrder, n: Note): string | null {
  if (sort === "updated_desc" || sort === "updated_asc") return groupLabel(n.updatedAt);
  if (sort === "created_desc") return groupLabel(n.createdAt);
  return null;
}

export function NoteList({
  query,
  filter,
  manyProfiles,
  selectedId,
  onSelect,
  onSort,
  onPage,
  onReset,
}: {
  query: NotesQuery;
  filter: Filter;
  /** More than one profile exists: every card shows its profile. */
  manyProfiles: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onSort: (s: SortOrder) => void;
  onPage: (p: number) => void;
  onReset: () => void;
}) {
  const items = query.data?.items;
  const now = Date.now();

  const groups = useMemo(() => {
    const out: Array<{ label: string | null; notes: Note[] }> = [];
    for (const n of items ?? []) {
      const label = groupKey(filter.sort, n);
      const last = out[out.length - 1];
      if (last && last.label === label) last.notes.push(n);
      else out.push({ label, notes: [n] });
    }
    return out;
  }, [items, filter.sort]);

  const total = query.data?.total ?? 0;

  return (
    <section
      aria-label="Notes"
      aria-busy={query.isFetching}
      className="h-full overflow-y-auto border-r border-line bg-surface max-[719px]:border-r-0"
    >
      <div className="sticky top-0 z-2 flex h-12 items-center justify-between gap-3 border-b border-line bg-surface px-4">
        <b className="text-sm font-semibold whitespace-nowrap tabular-nums" aria-live="polite">
          {query.data ? `${total} ${total === 1 ? "note" : "notes"}` : "Notes"}
        </b>
        <Select
          small
          aria-label="Sort"
          value={filter.sort}
          onChange={(e) => onSort(e.target.value as SortOrder)}
          className="w-auto"
        >
          {SORT_OPTIONS.filter((o) => o.value !== "relevance" || filter.q.trim()).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </div>

      {query.isPending && (
        <div aria-hidden="true">
          {SKELETON_KEYS.map((k) => (
            <div key={k} className="border-b border-line px-4 py-3">
              <div className="mb-2 h-4 w-3/5 rounded-sm bg-surface-2" />
              <div className="mb-2 h-3.5 w-full rounded-sm bg-surface-2" />
              <div className="h-3.5 w-2/5 rounded-sm bg-surface-2" />
            </div>
          ))}
        </div>
      )}

      {query.isError && query.data && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-line bg-surface-2 px-4 py-2 text-sm text-danger"
        >
          <span>Could not refresh notes. Showing the last loaded results.</span>
          <Button variant="ghost" onClick={() => query.refetch()}>
            Try again
          </Button>
        </div>
      )}

      {query.isError && !query.data && (
        <Message
          title="Could not load notes"
          body={
            query.error instanceof ApiError && query.error.status === 404
              ? "This ID has no notes on the server yet."
              : "Check your connection and try again."
          }
        >
          <Button onClick={() => query.refetch()}>Try again</Button>
        </Message>
      )}

      {query.data && total === 0 && (
        <Message
          title={hasAnyFilter(filter) ? "No notes match these filters" : "No notes yet"}
          body={
            hasAnyFilter(filter)
              ? undefined
              : "Notes you write with the extension appear here after the next sync."
          }
        >
          {hasAnyFilter(filter) && (
            <Button variant="ghost" onClick={onReset}>
              Reset filters
            </Button>
          )}
        </Message>
      )}

      {groups.map((g, i) => (
        <Fragment key={`${g.label}-${g.notes[0]?.id ?? i}`}>
          {g.label && (
            <div className="sticky top-12 z-1 flex h-8 items-center border-b border-line bg-surface px-4 text-sm font-semibold text-muted">
              {g.label}
              <span className="ml-1.5 font-normal tabular-nums">{g.notes.length}</span>
            </div>
          )}
          {g.notes.map((n) => (
            <NoteCard
              key={n.id}
              note={n}
              now={now}
              manyProfiles={manyProfiles}
              selected={n.id === selectedId}
              onSelect={() => onSelect(n.id)}
            />
          ))}
        </Fragment>
      ))}

      {query.data && total > 0 && (
        <Pagination page={filter.page} pageSize={PAGE_SIZE} total={total} onPage={onPage} />
      )}
    </section>
  );
}

const SKELETON_KEYS = ["a", "b", "c", "d", "e", "f", "g", "h"];

function Message({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-1 px-6 py-12 text-center">
      <p className="m-0 font-semibold">{title}</p>
      {body && <p className="m-0 mb-3 text-sm text-muted">{body}</p>}
      {children}
    </div>
  );
}
