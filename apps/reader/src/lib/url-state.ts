import { useCallback, useMemo, useSyncExternalStore } from "react";
import { type Filter, filterToParams, parseFilter } from "./filters";

const EVENT = "wn:urlchange";

function subscribe(cb: () => void): () => void {
  window.addEventListener("popstate", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener(EVENT, cb);
  };
}

const getSearch = () => window.location.search;

export interface UrlState {
  filter: Filter;
  noteId: string | null;
  /** Replace the filter in the URL (history entry is replaced so typing does not pile up entries). */
  setFilter: (f: Filter) => void;
  /** Select a note (pushes a history entry so Back closes it on small screens). */
  selectNote: (id: string | null, opts?: { replace?: boolean }) => void;
}

function write(params: URLSearchParams, replace: boolean): void {
  const s = params.toString();
  const url = `${window.location.pathname}${s ? `?${s}` : ""}`;
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  window.dispatchEvent(new Event(EVENT));
}

/** Filter and selected note live in the query string; there is no router. */
export function useUrlState(): UrlState {
  const search = useSyncExternalStore(subscribe, getSearch, () => "");
  const filter = useMemo(() => parseFilter(new URLSearchParams(search)), [search]);
  const noteId = useMemo(() => new URLSearchParams(search).get("note"), [search]);

  const setFilter = useCallback((f: Filter) => {
    const next = filterToParams(f);
    const note = new URLSearchParams(window.location.search).get("note");
    if (note) next.set("note", note);
    write(next, true);
  }, []);

  const selectNote = useCallback((id: string | null, opts?: { replace?: boolean }) => {
    const next = new URLSearchParams(window.location.search);
    if (id) next.set("note", id);
    else next.delete("note");
    write(next, opts?.replace ?? false);
  }, []);

  return { filter, noteId, setFilter, selectNote };
}
