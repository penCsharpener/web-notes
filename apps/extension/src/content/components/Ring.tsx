import { Globe, NotebookText, Settings2 } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  cycleIndex,
  iconPosition,
  RING_SIZE,
  ROUND_STROKE,
  type SegmentId,
  sectorPath,
  segmentsFor,
  tooltipPosition,
} from "./ring-geometry.ts";

const ICONS = { domain: Globe, all: NotebookText, settings: Settings2 } as const;

export function Ring({
  fan,
  labels,
  focusFirst,
  onSelect,
  onClose,
  onEnter,
  onLeave,
}: {
  fan: number;
  labels: Record<SegmentId, string>;
  /** keyboard open: focus segment 2 */
  focusFirst: boolean;
  onSelect: (id: SegmentId, opener: HTMLElement | null) => void;
  /** close request; `refocus` = return focus to the button */
  onClose: (refocus: boolean) => void;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const c = RING_SIZE / 2;
  const segs = segmentsFor(fan);
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState(1);
  const refs = useRef<(SVGGElement | null)[]>([]);

  useEffect(() => {
    if (focusFirst) refs.current[1]?.focus();
  }, [focusFirst]);

  const move = (to: number) => {
    setFocus(to);
    refs.current[to]?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        e.preventDefault();
        move(cycleIndex(focus, 1));
        break;
      case "ArrowLeft":
      case "ArrowUp":
        e.preventDefault();
        move(cycleIndex(focus, -1));
        break;
      case "Enter":
      case " ": {
        e.preventDefault();
        const seg = segs[focus];
        if (seg) onSelect(seg.id, refs.current[focus] as unknown as HTMLElement);
        break;
      }
      case "Escape":
      case "Tab":
        e.preventDefault();
        e.stopPropagation();
        onClose(true);
        break;
    }
  };

  return (
    <div
      className="wn-ring"
      role="menu"
      aria-label="Website Notes actions"
      onKeyDown={onKey}
      style={{ width: RING_SIZE, height: RING_SIZE }}
    >
      <svg
        width={RING_SIZE}
        height={RING_SIZE}
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
        focusable="false"
      >
        {segs.map((seg, i) => {
          const Icon = ICONS[seg.id];
          const ip = iconPosition(c, c, seg);
          const tip = tooltipPosition(c, c, seg);
          const hot = hover === i;
          return (
            <g
              key={seg.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              role="menuitem"
              aria-label={labels[seg.id]}
              tabIndex={i === focus ? 0 : -1}
              className={`seg ${hot ? "hot" : ""}`}
              style={{ ["--i" as string]: i }}
              onPointerEnter={() => {
                setHover(i);
                onEnter();
              }}
              onPointerLeave={() => {
                setHover(null);
                onLeave();
              }}
              onFocus={() => setFocus(i)}
              onClick={(e) => onSelect(seg.id, e.currentTarget as unknown as HTMLElement)}
            >
              <path className="edge" d={sectorPath(c, c, seg)} strokeWidth={ROUND_STROKE + 1} />
              <path className="fill" d={sectorPath(c, c, seg)} strokeWidth={ROUND_STROKE} />
              <Icon x={ip.x - 11} y={ip.y - 11} size={22} strokeWidth={2} className="ico" />
              {(hover === i || (hover === null && focus === i && focusFirst)) && (
                <foreignObject
                  x={
                    tip.align === "right"
                      ? tip.x - 220
                      : tip.align === "center"
                        ? tip.x - 110
                        : tip.x
                  }
                  y={tip.y - 14}
                  width={220}
                  height={28}
                  style={{ overflow: "visible", pointerEvents: "none" }}
                >
                  <div
                    className="wn-tip-wrap"
                    style={{
                      textAlign:
                        tip.align === "right"
                          ? "right"
                          : tip.align === "center"
                            ? "center"
                            : "left",
                    }}
                  >
                    <span className="wn-tip">{labels[seg.id]}</span>
                  </div>
                </foreignObject>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
