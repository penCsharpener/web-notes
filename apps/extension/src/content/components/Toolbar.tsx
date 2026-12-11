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
import { useState } from "react";
import { IconButton } from "../../ui/controls.tsx";
import type { FormatAction } from "../editor/format.ts";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? "⌘" : "Ctrl+";
const alt = isMac ? "⌥" : "Alt+";
const shift = isMac ? "⇧" : "Shift+";

export const TOOLS: {
  action: FormatAction;
  label: string;
  shortcut: string;
  icon: typeof Bold;
  /** collapses into the overflow row on narrow cards */
  optional?: boolean;
}[] = [
  { action: "bold", label: "Bold", shortcut: `${mod}B`, icon: Bold },
  { action: "italic", label: "Italic", shortcut: `${mod}I`, icon: Italic },
  { action: "heading", label: "Heading", shortcut: `${mod}${alt}2`, icon: Heading },
  { action: "list", label: "Bullet list", shortcut: `${mod}${shift}8`, icon: List },
  { action: "checklist", label: "Checklist", shortcut: `${mod}${shift}9`, icon: ListChecks },
  { action: "link", label: "Link", shortcut: `${mod}K`, icon: Link, optional: true },
  { action: "code", label: "Inline code", shortcut: `${mod}E`, icon: Code, optional: true },
  { action: "quote", label: "Quote", shortcut: `${mod}${shift}.`, icon: TextQuote, optional: true },
];

/** Map a keydown to a format action (uses `code` so Shift-digit layouts work). */
export function actionForKey(e: {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): FormatAction | null {
  const m = isMac ? e.metaKey : e.ctrlKey;
  if (!m) return null;
  const k = e.key.toLowerCase();
  if (!e.shiftKey && !e.altKey) {
    if (k === "b") return "bold";
    if (k === "i") return "italic";
    if (k === "k") return "link";
    if (k === "e") return "code";
  }
  if (e.altKey && !e.shiftKey && e.code === "Digit2") return "heading";
  if (e.shiftKey && !e.altKey) {
    if (e.code === "Digit8") return "list";
    if (e.code === "Digit9") return "checklist";
    if (e.code === "Period") return "quote";
  }
  return null;
}

export function Toolbar({
  disabled,
  narrow,
  onAction,
}: {
  disabled: boolean;
  narrow: boolean;
  onAction: (a: FormatAction) => void;
}) {
  const [more, setMore] = useState(false);
  const shown = TOOLS.filter((t) => !narrow || !t.optional || more);
  return (
    <div className="wn-tools" role="toolbar" aria-label="Formatting">
      {shown.map((t) => {
        const Icon = t.icon;
        return (
          <IconButton
            key={t.action}
            toolbar
            label={t.label}
            shortcut={t.shortcut}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onAction(t.action)}
          >
            <Icon size={16} strokeWidth={1.75} />
          </IconButton>
        );
      })}
      {narrow && (
        <IconButton
          toolbar
          label="More formatting"
          active={more}
          aria-expanded={more}
          disabled={disabled}
          onClick={() => setMore((m) => !m)}
        >
          <MoreHorizontal size={16} strokeWidth={1.75} />
        </IconButton>
      )}
    </div>
  );
}
