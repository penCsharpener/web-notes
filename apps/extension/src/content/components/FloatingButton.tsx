import { normalizeUrl } from "@wn/shared";
import { StickyNote } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent as RPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { type ButtonPos, savePosition, saveSettings } from "../../lib/settings.ts";
import { newSiteNote, openAllNotes, primaryAction } from "../actions.ts";
import { useStore } from "../store.ts";
import { Ring } from "./Ring.tsx";
import {
  BUTTON_RADIUS,
  clampCenter,
  fanCenterAngle,
  layoutButton,
  type Point,
  type SegmentId,
  snapPosition,
} from "./ring-geometry.ts";

const HOVER_OPEN_MS = 280;
const CLOSE_MS = 400;
const LONG_PRESS_MS = 450;
const DRAG_PX = 5;

export function useButtonPosition(): ButtonPos | null {
  const settings = useStore((s) => s.settings);
  const positions = useStore((s) => s.positions);
  const host = useStore((s) => s.host);
  return settings.positionScope === "global"
    ? settings.globalButtonPosition
    : (positions[host] ?? null);
}

/** Current button center, shared by the editor placement logic. */
export function useButtonCenter(): Point {
  const pos = useButtonPosition();
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return layoutButton(pos, vp.w, vp.h);
}

export function FloatingButton() {
  const pageNotes = useStore((s) => s.pageNotes);
  const anchorStatus = useStore((s) => s.anchorStatus);
  const settings = useStore((s) => s.settings);
  const syncState = useStore((s) => s.syncState);
  const host = useStore((s) => s.host);
  const url = useStore((s) => s.url);
  const editorOpen = useStore((s) => !!s.editor);
  const sheetOpen = useStore((s) => !!s.sheet);

  const pos = useButtonPosition();
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [drag, setDrag] = useState<Point | null>(null);
  const [pressed, setPressed] = useState(false);
  const [ringOpen, setRingOpen] = useState(false);
  const [ringFocusFirst, setRingFocusFirst] = useState(false);
  const [idle, setIdle] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [showTip, setShowTip] = useState(false);

  const btn = useRef<HTMLButtonElement>(null);
  const start = useRef<{
    x: number;
    y: number;
    id: number;
    type: string;
    moved: boolean;
    long: boolean;
  } | null>(null);
  const timers = useRef<{
    open?: ReturnType<typeof setTimeout>;
    close?: ReturnType<typeof setTimeout>;
    long?: ReturnType<typeof setTimeout>;
    tip?: ReturnType<typeof setTimeout>;
    idle?: ReturnType<typeof setTimeout>;
    announce?: ReturnType<typeof setTimeout>;
  }>({});
  const livePos = useRef<ButtonPos | null>(pos);
  livePos.current = pos;

  // viewport tracking
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  // idle fade
  const poke = useCallback(() => {
    setIdle(false);
    clearTimeout(timers.current.idle);
    timers.current.idle = setTimeout(() => setIdle(true), 3000);
  }, []);
  useEffect(() => {
    poke();
    return () => clearTimeout(timers.current.idle);
  }, [poke]);

  const center = drag ?? layoutButton(pos, vp.w, vp.h);

  const closeRing = useCallback((refocus = false) => {
    clearTimeout(timers.current.open);
    clearTimeout(timers.current.close);
    setRingOpen(false);
    setRingFocusFirst(false);
    if (refocus) btn.current?.focus();
  }, []);

  const scheduleClose = useCallback(() => {
    clearTimeout(timers.current.close);
    timers.current.close = setTimeout(() => closeRing(false), CLOSE_MS);
  }, [closeRing]);

  const cancelClose = useCallback(() => clearTimeout(timers.current.close), []);

  useEffect(() => {
    if (!ringOpen) return;
    const onDown = (e: PointerEvent) => {
      const path = e.composedPath();
      if (!path.some((n) => n === btn.current || (n as Element).classList?.contains?.("wn-ring")))
        closeRing(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [ringOpen, closeRing]);

  useEffect(() => {
    if (editorOpen || sheetOpen) closeRing(false);
  }, [editorOpen, sheetOpen, closeRing]);

  const persist = useCallback(
    (p: ButtonPos) => {
      const s = useStore.getState();
      if (s.settings.positionScope === "global") {
        void saveSettings({ globalButtonPosition: p });
        s.set({ settings: { ...s.settings, globalButtonPosition: p } });
      } else {
        void savePosition(host, p);
        s.set({ positions: { ...s.positions, [host]: p } });
      }
    },
    [host],
  );

  const onPointerDown = (e: RPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); // keep the page selection
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = {
      x: e.clientX,
      y: e.clientY,
      id: e.pointerId,
      type: e.pointerType,
      moved: false,
      long: false,
    };
    setPressed(true);
    clearTimeout(timers.current.open);
    if (e.pointerType !== "mouse") {
      timers.current.long = setTimeout(() => {
        if (start.current && !start.current.moved) {
          start.current.long = true;
          setRingOpen(true);
        }
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) > DRAG_PX) {
      s.moved = true;
      clearTimeout(timers.current.long);
      closeRing(false);
      setShowTip(false);
    }
    if (s.moved)
      setDrag(clampCenter({ x: e.clientX, y: e.clientY }, window.innerWidth, window.innerHeight));
  };

  const onPointerUp = (e: RPointerEvent<HTMLButtonElement>) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    clearTimeout(timers.current.long);
    start.current = null;
    setPressed(false);
    if (s.moved) {
      const c = clampCenter({ x: e.clientX, y: e.clientY }, window.innerWidth, window.innerHeight);
      setDrag(null);
      persist(
        snapPosition(
          c,
          window.innerWidth,
          window.innerHeight,
          useStore.getState().settings.snapToEdges,
        ),
      );
    } else if (!s.long) {
      closeRing(false);
      primaryAction(btn.current);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.altKey && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const step = e.shiftKey ? 64 : 16;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      const cur = layoutButton(livePos.current, window.innerWidth, window.innerHeight);
      const next = clampCenter(
        { x: cur.x + dx, y: cur.y + dy },
        window.innerWidth,
        window.innerHeight,
      );
      const p: ButtonPos = {
        edge: null,
        xRatio: next.x / window.innerWidth,
        yRatio: next.y / window.innerHeight,
      };
      livePos.current = p;
      useStore
        .getState()
        .set(
          settings.positionScope === "global"
            ? { settings: { ...settings, globalButtonPosition: p } }
            : { positions: { ...useStore.getState().positions, [host]: p } },
        );
      clearTimeout(timers.current.announce);
      timers.current.announce = setTimeout(() => {
        persist(snapPosition(next, window.innerWidth, window.innerHeight, settings.snapToEdges));
        useStore.getState().announce("Button moved");
      }, 600);
      return;
    }
    if (e.key.startsWith("Arrow") || (e.key === "F10" && e.shiftKey)) {
      e.preventDefault();
      setRingFocusFirst(true);
      setRingOpen(true);
    } else if (e.key === "Escape" && ringOpen) {
      e.preventDefault();
      closeRing(true);
    }
  };

  const onEnter = () => {
    setHovered(true);
    poke();
    cancelClose();
    if (
      !ringOpen &&
      !start.current?.moved &&
      window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      clearTimeout(timers.current.open);
      timers.current.open = setTimeout(() => setRingOpen(true), HOVER_OPEN_MS);
    }
    clearTimeout(timers.current.tip);
    timers.current.tip = setTimeout(() => setShowTip(true), 500);
  };
  const onLeave = () => {
    setHovered(false);
    clearTimeout(timers.current.open);
    clearTimeout(timers.current.tip);
    setShowTip(false);
    if (ringOpen) scheduleClose();
  };

  const select = (id: SegmentId, opener: HTMLElement | null) => {
    closeRing(false);
    if (id === "domain") newSiteNote(opener);
    else if (id === "all") openAllNotes(useStore.getState().pageNotes.length ? "page" : "all");
    else useStore.getState().openSheet("settings");
  };

  const count = pageNotes.length;
  const orphans = pageNotes.some((n) => anchorStatus[n.id] === "orphaned");
  const label = `Website Notes, ${count === 0 ? "no notes" : count === 1 ? "1 note" : `${count} notes`} on this page`;
  const syncError = syncState?.status === "error";
  const dragging = drag !== null;
  const fan = fanCenterAngle(center, { width: vp.w, height: vp.h });
  const hasDomainNote = pageNotes.some(
    (n) => n.matchMode === "domain" && n.matchKey === hostFromUrl(url),
  );
  const labels: Record<SegmentId, string> = {
    domain: hasDomainNote ? "Open note for this domain" : "Add note for this domain",
    all: "All my notes",
    settings: "Settings",
  };
  const faded = settings.fadeWhenIdle && idle && !hovered && !ringOpen && !dragging;
  if (sheetOpen) return null;

  return (
    <div
      className="wn-fab-root"
      style={{ left: center.x, top: center.y }}
      onPointerEnter={() => cancelClose()}
    >
      {ringOpen && !dragging && (
        <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }}>
          <Ring
            fan={fan}
            labels={labels}
            focusFirst={ringFocusFirst}
            onSelect={select}
            onClose={closeRing}
            onEnter={cancelClose}
            onLeave={scheduleClose}
          />
        </div>
      )}
      <button
        ref={btn}
        type="button"
        className={`wn-fab ${dragging ? "dragging" : ""} ${pressed && !dragging ? "pressed" : ""}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={ringOpen}
        style={{
          width: BUTTON_RADIUS * 2,
          height: BUTTON_RADIUS * 2,
          marginLeft: -BUTTON_RADIUS,
          marginTop: -BUTTON_RADIUS,
          opacity: faded ? 0.65 : 1,
          transition: dragging ? "none" : undefined,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          start.current = null;
          setPressed(false);
          setDrag(null);
        }}
        onPointerEnter={onEnter}
        onPointerLeave={onLeave}
        onFocus={poke}
        onKeyDown={onKeyDown}
        onClick={(e) => {
          // keyboard activation only (pointer clicks are handled on pointerup)
          if (e.detail === 0) primaryAction(btn.current);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setRingOpen((o) => !o);
        }}
      >
        <StickyNote size={22} strokeWidth={2} aria-hidden="true" />
        {settings.showNoteCount && count > 0 && (
          <span className="wn-badge" aria-hidden="true">
            {count > 99 ? "99+" : count}
          </span>
        )}
        {syncError && <span className="wn-dot danger" aria-hidden="true" />}
        {!syncError && orphans && <span className="wn-dot amber" aria-hidden="true" />}
      </button>
      {showTip && !ringOpen && !dragging && (
        <span className="wn-tip wn-fab-tip">
          {syncError ? "Sync failed. Open settings for details." : "Notes for this page"}
        </span>
      )}
    </div>
  );
}

function hostFromUrl(url: string): string {
  return normalizeUrl(url)?.host ?? "";
}
