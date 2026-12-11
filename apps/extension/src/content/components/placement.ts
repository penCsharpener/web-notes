/** Editor card placement (docs/UI.md 5.3). Pure so it can be tested. */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Placement {
  mode: "sheet" | "card";
  left: number;
  top: number;
  width: number;
  /** max height of the card */
  maxHeight: number;
  /** transform-origin for the enter animation */
  origin: string;
}

const MARGIN = 12;
const GAP_BUTTON = 12;
const GAP_SELECTION = 8;

export interface PlaceInput {
  vw: number;
  vh: number;
  /** center of the floating button (anchor for page/domain notes) */
  button: { x: number; y: number };
  /** last line rect of the selection (text notes) */
  selection?: Rect | null;
  /** best guess of the card height (for flipping decisions) */
  estimatedHeight?: number;
}

export function placeCard(i: PlaceInput): Placement {
  const { vw, vh } = i;
  if (vw < 480) {
    return {
      mode: "sheet",
      left: 0,
      top: 0,
      width: vw,
      maxHeight: vh * 0.88,
      origin: "bottom center",
    };
  }
  const limit = Math.min(680, vh - 2 * MARGIN);
  const est = Math.min(i.estimatedHeight ?? 460, limit);
  if (i.selection) {
    const width = Math.min(380, vw - 2 * MARGIN);
    const r = i.selection;
    const below = vh - r.bottom - GAP_SELECTION - MARGIN;
    const above = r.top - GAP_SELECTION - MARGIN;
    const flip = below < est && above > below;
    const room = Math.max(160, flip ? above : below);
    const maxHeight = Math.min(limit, room);
    const h = Math.min(est, maxHeight);
    const top = flip ? r.top - GAP_SELECTION - h : r.bottom + GAP_SELECTION;
    return {
      mode: "card",
      width,
      maxHeight,
      left: clamp(r.right - 18, MARGIN, vw - width - MARGIN),
      top: clamp(top, MARGIN, Math.max(MARGIN, vh - h - MARGIN)),
      origin: flip ? "bottom left" : "top left",
    };
  }
  const width = Math.min(420, vw - 2 * MARGIN);
  const bx = i.button.x;
  const by = i.button.y;
  const above = by > vh / 2;
  // vertical: card sits on the interior side with a 12px gap to the 52px button
  const room = above ? by - 26 - GAP_BUTTON - MARGIN : vh - (by + 26) - GAP_BUTTON - MARGIN;
  const maxHeight = Math.max(200, Math.min(limit, room));
  const h = Math.min(est, maxHeight);
  const top = above ? by - 26 - GAP_BUTTON - h : by + 26 + GAP_BUTTON;
  // horizontal: align to the button's edge nearest the viewport edge
  const rightSide = bx > vw / 2;
  const left = rightSide ? bx + 26 - width : bx - 26;
  return {
    mode: "card",
    width,
    maxHeight,
    left: clamp(left, MARGIN, vw - width - MARGIN),
    top: clamp(top, MARGIN, Math.max(MARGIN, vh - h - MARGIN)),
    origin: `${above ? "bottom" : "top"} ${rightSide ? "right" : "left"}`,
  };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
