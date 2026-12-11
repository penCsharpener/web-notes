import { describe, expect, test } from "bun:test";
import { placeCard } from "./placement.ts";

describe("editor placement", () => {
  test("bottom-right button: card above, right-aligned, 12px gap", () => {
    const p = placeCard({
      vw: 1280,
      vh: 800,
      button: { x: 1280 - 50, y: 800 - 50 },
      estimatedHeight: 500,
    });
    expect(p.mode).toBe("card");
    expect(p.width).toBe(420);
    expect(p.left + p.width).toBe(1280 - 24); // aligned with the button's right edge
    expect(p.top + 500).toBe(800 - 50 - 26 - 12); // 12px above the button
    expect(p.origin).toBe("bottom right");
  });
  test("top-left button: card below and left-aligned", () => {
    const p = placeCard({ vw: 1280, vh: 800, button: { x: 38, y: 38 }, estimatedHeight: 300 });
    expect(p.left).toBe(12);
    expect(p.top).toBe(38 + 26 + 12);
  });
  test("keeps a 12px viewport margin", () => {
    const p = placeCard({ vw: 500, vh: 400, button: { x: 480, y: 380 }, estimatedHeight: 900 });
    expect(p.left).toBeGreaterThanOrEqual(12);
    expect(p.top).toBeGreaterThanOrEqual(12);
    expect(p.maxHeight).toBeLessThanOrEqual(400 - 24);
  });
  test("selection: below the line, aligned to the icon, 380px wide", () => {
    const p = placeCard({
      vw: 1280,
      vh: 800,
      button: { x: 1230, y: 750 },
      selection: { left: 300, top: 200, right: 400, bottom: 220 },
      estimatedHeight: 400,
    });
    expect(p.width).toBe(380);
    expect(p.top).toBe(228);
    expect(p.left).toBe(382);
  });
  test("selection near the bottom flips above", () => {
    const p = placeCard({
      vw: 1280,
      vh: 800,
      button: { x: 1230, y: 750 },
      selection: { left: 300, top: 700, right: 400, bottom: 720 },
      estimatedHeight: 400,
    });
    expect(p.origin).toContain("bottom");
    expect(p.top + 400).toBeLessThanOrEqual(700 - 8);
  });
  test("narrow viewport becomes a bottom sheet", () => {
    const p = placeCard({ vw: 390, vh: 800, button: { x: 340, y: 740 } });
    expect(p.mode).toBe("sheet");
    expect(p.width).toBe(390);
  });
});
