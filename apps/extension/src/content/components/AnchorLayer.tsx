import { deriveTitle, formatRelativeTime, type Note, toPlainSnippet } from "@wn/shared";
import { Bell, SquareCheck, StickyNote } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { MarkdownView } from "../../ui/MarkdownView.tsx";
import { anchors } from "../anchoring/controller.ts";
import { useStore } from "../store.ts";

interface IconGroup {
  key: string;
  x: number;
  y: number;
  notes: Note[];
}

function lastRect(r: Range): DOMRect | null {
  const rects = [...r.getClientRects()].filter((x) => x.width > 0 && x.height > 0);
  return rects[rects.length - 1] ?? null;
}

const ICON = 18;

export function AnchorLayer() {
  const pageNotes = useStore((s) => s.pageNotes);
  const anchorStatus = useStore((s) => s.anchorStatus);
  const layoutTick = useStore((s) => s.layoutTick);
  const [menu, setMenu] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ key: string; note: Note; x: number; y: number } | null>(
    null,
  );
  const timers = useRef<{
    in?: ReturnType<typeof setTimeout>;
    out?: ReturnType<typeof setTimeout>;
  }>({});

  // reposition on scroll/resize (rAF throttled)
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        useStore.getState().bumpLayout();
      });
    };
    window.addEventListener("scroll", tick, { capture: true, passive: true });
    window.addEventListener("resize", tick, { passive: true });
    return () => {
      window.removeEventListener("scroll", tick, { capture: true });
      window.removeEventListener("resize", tick);
      cancelAnimationFrame(raf);
    };
  }, []);

  const groups = useMemo<IconGroup[]>(() => {
    void layoutTick;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const out: IconGroup[] = [];
    for (const n of pageNotes) {
      if (anchorStatus[n.id] !== "anchored") continue;
      const range = anchors.rangeOf(n.id);
      const r = range ? lastRect(range) : null;
      if (!r || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
      const x = r.right + 2;
      const y = r.top + r.height / 2 - ICON / 2;
      const near = out.find((g) => Math.abs(g.x - x) < 20 && Math.abs(g.y - y) < 20);
      if (near) near.notes.push(n);
      else out.push({ key: n.id, x, y, notes: [n] });
    }
    return out;
  }, [pageNotes, anchorStatus, layoutTick]);

  // hover over highlighted text -> preview
  useEffect(() => {
    let raf = 0;
    const onMove = (e: MouseEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        let hit: Note | null = null;
        for (const n of useStore.getState().pageNotes) {
          const r = anchors.rangeOf(n.id);
          if (!r) continue;
          for (const rect of r.getClientRects()) {
            if (
              e.clientX >= rect.left &&
              e.clientX <= rect.right &&
              e.clientY >= rect.top &&
              e.clientY <= rect.bottom
            ) {
              hit = n;
              break;
            }
          }
          if (hit) break;
        }
        if (hit) {
          clearTimeout(timers.current.out);
          const note = hit;
          if (!timers.current.in) {
            timers.current.in = setTimeout(() => {
              timers.current.in = undefined;
              const rr = anchors.rangeOf(note.id);
              const rect = rr ? lastRect(rr) : null;
              if (rect) setPreview({ key: note.id, note, x: rect.left, y: rect.top });
              anchors.setActive([note.id]);
            }, 350);
          }
        } else {
          clearTimeout(timers.current.in);
          timers.current.in = undefined;
          if (!timers.current.out) {
            timers.current.out = setTimeout(() => {
              timers.current.out = undefined;
              setPreview(null);
              const open = useStore.getState().editor;
              if (!open) anchors.setActive([]);
            }, 250);
          }
        }
      });
    };
    document.addEventListener("mousemove", onMove, { passive: true });
    return () => {
      document.removeEventListener("mousemove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  const open = (n: Note, el?: HTMLElement) => {
    setMenu(null);
    setPreview(null);
    useStore.getState().openEditor({ kind: "existing", noteId: n.id }, el ?? null);
  };

  const showPreview = (g: IconGroup, n: Note) => {
    clearTimeout(timers.current.out);
    clearTimeout(timers.current.in);
    timers.current.in = setTimeout(() => {
      timers.current.in = undefined;
      setPreview({ key: g.key, note: n, x: g.x - 20, y: g.y });
      anchors.setActive([n.id]);
    }, 350);
  };
  const hidePreview = () => {
    clearTimeout(timers.current.in);
    timers.current.in = undefined;
    timers.current.out = setTimeout(() => {
      timers.current.out = undefined;
      setPreview(null);
      if (!useStore.getState().editor) anchors.setActive([]);
    }, 250);
  };

  return (
    <>
      {groups.map((g) => {
        const first = g.notes[0] as Note;
        const label = `Open note: ${deriveTitle(first).slice(0, 40)}`;
        return (
          <div
            key={g.key}
            style={{ position: "fixed", left: g.x, top: g.y, zIndex: 10, pointerEvents: "none" }}
          >
            <button
              type="button"
              className="wn-anchor-icon"
              aria-label={g.notes.length > 1 ? `${g.notes.length} notes on this text` : label}
              onClick={(e) =>
                g.notes.length > 1
                  ? setMenu(menu === g.key ? null : g.key)
                  : open(first, e.currentTarget)
              }
              onPointerEnter={() => showPreview(g, first)}
              onPointerLeave={hidePreview}
              onFocus={() => showPreview(g, first)}
              onBlur={hidePreview}
            >
              <StickyNote size={12} strokeWidth={2.25} aria-hidden="true" />
              {g.notes.length > 1 && <span className="wn-anchor-count">{g.notes.length}</span>}
            </button>
            {menu === g.key && (
              <div className="wn-menu" role="menu">
                {g.notes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    role="menuitem"
                    className="wn-menu-item"
                    onClick={(e) => open(n, e.currentTarget)}
                  >
                    {deriveTitle(n)}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {preview && (
        <HoverPreview
          note={preview.note}
          x={preview.x}
          y={preview.y}
          onEnter={() => clearTimeout(timers.current.out)}
          onLeave={hidePreview}
          onOpen={() => open(preview.note)}
        />
      )}
    </>
  );
}

function HoverPreview({
  note,
  x,
  y,
  onEnter,
  onLeave,
  onOpen,
}: {
  note: Note;
  x: number;
  y: number;
  onEnter: () => void;
  onLeave: () => void;
  onOpen: () => void;
}) {
  const W = 300;
  const left = Math.min(Math.max(12, x), window.innerWidth - W - 12);
  const above = y > 180;
  const lines = note.body.split("\n").slice(0, 4).join("\n");
  const due = note.remindAt && Date.parse(note.remindAt) <= Date.now();
  return (
    <div
      className="wn-preview"
      role="presentation"
      style={{
        left,
        ...(above ? { bottom: window.innerHeight - y + 8 } : { top: y + 28 }),
        width: W,
      }}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      onClick={onOpen}
    >
      <div className="wn-pv-body">
        {note.body.trim() ? (
          <MarkdownView source={lines} />
        ) : (
          <span className="wn-muted">{toPlainSnippet(note.body) || "Empty note"}</span>
        )}
      </div>
      <div className="wn-sm wn-muted wn-pv-meta">
        {note.isTodo && (
          <span>
            <SquareCheck size={16} strokeWidth={1.75} aria-hidden="true" />{" "}
            {note.isDone ? "Done" : "To-do"}
          </span>
        )}
        {note.remindAt && (
          <span className={due ? "wn-due" : ""}>
            <Bell size={16} strokeWidth={1.75} aria-hidden="true" />{" "}
            {formatRelativeTime(note.remindAt)}
          </span>
        )}
        <span>Edited {formatRelativeTime(note.updatedAt)}</span>
      </div>
    </div>
  );
}
