import { FORMAT_TOOLS, type FormatAction } from "@wn/shared";
import {
  Bold,
  Code,
  Heading,
  Italic,
  Link,
  List,
  ListChecks,
  MoreHorizontal,
  TextQuote,
} from "lucide-react";
import { type RefObject, useEffect, useState } from "react";
import { IconButton, Tooltip } from "./ui";

const ICONS: Record<FormatAction, typeof Bold> = {
  bold: Bold,
  italic: Italic,
  heading: Heading,
  list: List,
  checklist: ListChecks,
  link: Link,
  code: Code,
  quote: TextQuote,
};

/** True while the element is narrower than `px` (the editor collapses optional tools then). */
export function useNarrow(ref: RefObject<HTMLElement | null>, px: number): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setNarrow(entry.contentRect.width < px);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, px]);
  return narrow;
}

export function FormatToolbar({
  disabled,
  narrow,
  onAction,
}: {
  disabled: boolean;
  narrow: boolean;
  onAction: (a: FormatAction) => void;
}) {
  const [more, setMore] = useState(false);
  const shown = FORMAT_TOOLS.filter((t) => !narrow || !t.optional || more);
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5">
      {shown.map((t) => {
        const Icon = ICONS[t.action];
        return (
          <Tooltip key={t.action} label={t.label} shortcut={t.shortcut}>
            <IconButton
              toolbar
              aria-label={t.label}
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onAction(t.action)}
            >
              <Icon size={16} strokeWidth={1.75} />
            </IconButton>
          </Tooltip>
        );
      })}
      {narrow && (
        <Tooltip label="More formatting">
          <IconButton
            toolbar
            active={more}
            aria-label="More formatting"
            aria-expanded={more}
            disabled={disabled}
            onClick={() => setMore((m) => !m)}
          >
            <MoreHorizontal size={16} strokeWidth={1.75} />
          </IconButton>
        </Tooltip>
      )}
    </div>
  );
}
