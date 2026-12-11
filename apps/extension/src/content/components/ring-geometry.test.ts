import { describe, expect, test } from "bun:test";
import {
  clampCenter,
  cycleIndex,
  fanCenterAngle,
  iconPosition,
  layoutButton,
  polar,
  RING_INNER,
  RING_OUTER,
  sectorPath,
  segmentsFor,
  snapPosition,
  tooltipPosition,
  totalSweep,
} from "./ring-geometry.ts";

const VP = { width: 1000, height: 800 };

describe("fan orientation", () => {
  test("bottom-right button opens up-left (225)", () => {
    expect(fanCenterAngle({ x: 950, y: 750 }, VP)).toBe(225);
  });
  test("right edge, vertically centered, opens left (180)", () => {
    expect(fanCenterAngle({ x: 974, y: 400 }, VP)).toBe(180);
  });
  test("top-left corner opens down-right (45)", () => {
    expect(fanCenterAngle({ x: 38, y: 38 }, VP)).toBe(45);
  });
  test("always a multiple of 15", () => {
    for (const p of [
      { x: 100, y: 300 },
      { x: 900, y: 120 },
      { x: 640, y: 777 },
    ]) {
      expect(fanCenterAngle(p, VP) % 15).toBe(0);
    }
  });
});

describe("segments", () => {
  test("three segments of 44 degrees with 6 degree gaps, total 144", () => {
    const segs = segmentsFor(180);
    expect(segs.map((s) => s.end - s.start)).toEqual([44, 44, 44]);
    expect(segs[1]?.start).toBeCloseTo((segs[0]?.end ?? 0) + 6);
    expect(segs[2]?.start).toBeCloseTo((segs[1]?.end ?? 0) + 6);
    expect((segs[2]?.end ?? 0) - (segs[0]?.start ?? 0)).toBe(totalSweep());
    expect(totalSweep()).toBe(144);
  });
  test("clockwise order domain, all, settings and the middle one is the fan center", () => {
    const segs = segmentsFor(225);
    expect(segs.map((s) => s.id)).toEqual(["domain", "all", "settings"]);
    expect(segs[1]?.center).toBe(225);
    expect(segs[0]?.center).toBe(175);
    expect(segs[2]?.center).toBe(275);
  });
  test("sector path is an annulus between 34 and 78", () => {
    const d = sectorPath(0, 0, { start: 0, end: 44 }, { rounded: false });
    expect(d).toContain(`A${RING_OUTER} ${RING_OUTER} 0 0 1`);
    expect(d).toContain(`A${RING_INNER} ${RING_INNER} 0 0 0`);
    expect(d.startsWith("M78 0")).toBe(true);
  });
  test("icons sit on the 56px mid radius", () => {
    const p = iconPosition(10, 20, { center: 90 });
    expect(p.x).toBeCloseTo(10);
    expect(p.y).toBeCloseTo(76);
  });
  test("tooltip is 8px beyond the outer edge", () => {
    const t = tooltipPosition(0, 0, { center: 0 });
    expect(t.x).toBeCloseTo(86);
    expect(t.align).toBe("left");
  });
  test("keyboard cycling wraps", () => {
    expect(cycleIndex(2, 1)).toBe(0);
    expect(cycleIndex(0, -1)).toBe(2);
  });
});

describe("fan stays on screen from every corner (inside the viewport)", () => {
  const margin = 0; // spec: worst-case overshoot stays inside the 38px button-center margin
  for (const [name, c] of Object.entries({
    topLeft: { x: 38, y: 38 },
    topRight: { x: 962, y: 38 },
    bottomLeft: { x: 38, y: 762 },
    bottomRight: { x: 962, y: 762 },
    leftMid: { x: 38, y: 400 },
  })) {
    test(name, () => {
      const fan = fanCenterAngle(c, VP);
      for (const seg of segmentsFor(fan)) {
        for (const r of [RING_INNER, RING_OUTER]) {
          for (let a = seg.start; a <= seg.end; a += 4) {
            const p = polar(c.x, c.y, r, a);
            expect(p.x).toBeGreaterThanOrEqual(margin - 1);
            expect(p.x).toBeLessThanOrEqual(VP.width - margin + 1);
            expect(p.y).toBeGreaterThanOrEqual(margin - 1);
            expect(p.y).toBeLessThanOrEqual(VP.height - margin + 1);
          }
        }
      }
    });
  }
});

describe("button layout", () => {
  test("default is bottom-right, 24px from the edges", () => {
    expect(layoutButton(null, 1000, 800)).toEqual({ x: 1000 - 24 - 26, y: 800 - 24 - 26 });
  });
  test("edges inset 12px", () => {
    expect(layoutButton({ edge: "left", xRatio: 0, yRatio: 0.5 }, 1000, 800)).toEqual({
      x: 38,
      y: 400,
    });
    expect(layoutButton({ edge: "right", xRatio: 1, yRatio: 0.5 }, 1000, 800).x).toBe(962);
  });
  test("clamps inside the viewport with a 12px margin", () => {
    expect(clampCenter({ x: -50, y: 9999 }, 1000, 800)).toEqual({ x: 38, y: 762 });
  });
  test("snaps within 48px of an edge when enabled", () => {
    expect(snapPosition({ x: 45, y: 300 }, 1000, 800, true).edge).toBe("left");
    expect(snapPosition({ x: 955, y: 300 }, 1000, 800, true).edge).toBe("right");
    expect(snapPosition({ x: 500, y: 300 }, 1000, 800, true).edge).toBeNull();
    expect(snapPosition({ x: 45, y: 300 }, 1000, 800, false).edge).toBeNull();
  });
});
