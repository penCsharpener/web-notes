/** Pure geometry for the ring (docs/UI.md 5.2). Angles are SVG degrees: 0 = right, 90 = down. */

export const BUTTON_RADIUS = 26;
export const RING_INNER = 34;
export const RING_OUTER = 78;
export const RING_ICON_RADIUS = 56;
export const SEGMENT_SWEEP = 44;
export const SEGMENT_GAP = 6;
export const RING_SIZE = 172;
export const EDGE_MARGIN = 12;
/** Inset per side so a 4px round-join stroke keeps the visual sweep at 44 degrees. */
export const ROUND_INSET_DEG = 1.5;
export const ROUND_STROKE = 4;

export type SegmentId = "domain" | "all" | "settings";
export const SEGMENT_ORDER: SegmentId[] = ["domain", "all", "settings"];

export interface Point {
  x: number;
  y: number;
}

export function normalizeDeg(a: number): number {
  return ((a % 360) + 360) % 360;
}

export function polar(cx: number, cy: number, r: number, deg: number): Point {
  const a = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

/** Direction from the button toward the viewport center, rounded to the nearest 15 degrees. */
export function fanCenterAngle(button: Point, viewport: { width: number; height: number }): number {
  const dx = viewport.width / 2 - button.x;
  const dy = viewport.height / 2 - button.y;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return 270;
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  return normalizeDeg(Math.round(deg / 15) * 15);
}

export interface Segment {
  id: SegmentId;
  index: number;
  /** center angle */
  center: number;
  /** nominal start/end angle (before the rounding inset) */
  start: number;
  end: number;
}

/** Three segments, clockwise on screen (increasing angle), centered on `fan`. */
export function segmentsFor(fan: number): Segment[] {
  const pitch = SEGMENT_SWEEP + SEGMENT_GAP;
  return SEGMENT_ORDER.map((id, index) => {
    const center = normalizeDeg(fan + (index - 1) * pitch);
    return {
      id,
      index,
      center,
      start: fan + (index - 1) * pitch - SEGMENT_SWEEP / 2,
      end: fan + (index - 1) * pitch + SEGMENT_SWEEP / 2,
    };
  });
}

export function totalSweep(): number {
  return SEGMENT_SWEEP * 3 + SEGMENT_GAP * 2;
}

const f = (n: number): string => (Math.round(n * 100) / 100).toString();

/** Annular sector path (SVG arc), with the inset needed for the rounded-corner stroke trick. */
export function sectorPath(
  cx: number,
  cy: number,
  seg: Pick<Segment, "start" | "end">,
  opts: { rounded?: boolean } = {},
): string {
  const inset = opts.rounded === false ? 0 : ROUND_INSET_DEG;
  const radial = opts.rounded === false ? 0 : ROUND_STROKE / 2;
  const a0 = seg.start + inset;
  const a1 = seg.end - inset;
  const r0 = RING_INNER + radial;
  const r1 = RING_OUTER - radial;
  const p1 = polar(cx, cy, r1, a0);
  const p2 = polar(cx, cy, r1, a1);
  const p3 = polar(cx, cy, r0, a1);
  const p4 = polar(cx, cy, r0, a0);
  return `M${f(p1.x)} ${f(p1.y)}A${r1} ${r1} 0 0 1 ${f(p2.x)} ${f(p2.y)}L${f(p3.x)} ${f(p3.y)}A${r0} ${r0} 0 0 0 ${f(p4.x)} ${f(p4.y)}Z`;
}

export function iconPosition(cx: number, cy: number, seg: Pick<Segment, "center">): Point {
  return polar(cx, cy, RING_ICON_RADIUS, seg.center);
}

/** Tooltip anchor: 8px beyond the outer edge along the segment's center angle. */
export function tooltipPosition(
  cx: number,
  cy: number,
  seg: Pick<Segment, "center">,
): Point & { align: "left" | "right" | "center" } {
  const p = polar(cx, cy, RING_OUTER + 8, seg.center);
  const c = Math.cos((seg.center * Math.PI) / 180);
  return { ...p, align: c > 0.35 ? "left" : c < -0.35 ? "right" : "center" };
}

/** Rotate focus through segments (Right/Down = +1 = clockwise). */
export function cycleIndex(current: number, delta: 1 | -1): number {
  return (current + delta + 3) % 3;
}

// --- Button placement ---

export interface ButtonPos {
  edge: "left" | "right" | null;
  xRatio: number;
  yRatio: number;
}

export const DEFAULT_INSET = 24;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Clamp a button center so the 52px button stays inside the viewport with a 12px margin. */
export function clampCenter(p: Point, vw: number, vh: number): Point {
  const m = EDGE_MARGIN + BUTTON_RADIUS;
  return { x: clamp(p.x, m, Math.max(m, vw - m)), y: clamp(p.y, m, Math.max(m, vh - m)) };
}

/** Button center for a stored position (null = default bottom-right, 24px from the edges). */
export function layoutButton(pos: ButtonPos | null, vw: number, vh: number): Point {
  if (!pos)
    return clampCenter(
      { x: vw - DEFAULT_INSET - BUTTON_RADIUS, y: vh - DEFAULT_INSET - BUTTON_RADIUS },
      vw,
      vh,
    );
  const m = EDGE_MARGIN + BUTTON_RADIUS;
  const x = pos.edge === "left" ? m : pos.edge === "right" ? vw - m : pos.xRatio * vw;
  return clampCenter({ x, y: pos.yRatio * vh }, vw, vh);
}

/** After a drag: snap to an edge if the center is within 48px of it (and snapping is enabled). */
export function snapPosition(center: Point, vw: number, vh: number, snap: boolean): ButtonPos {
  const c = clampCenter(center, vw, vh);
  let edge: ButtonPos["edge"] = null;
  if (snap) {
    if (c.x <= 48) edge = "left";
    else if (c.x >= vw - 48) edge = "right";
  }
  return { edge, xRatio: c.x / vw, yRatio: c.y / vh };
}
