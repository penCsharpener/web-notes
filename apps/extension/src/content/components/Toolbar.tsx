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
import { useState } from "react";
import { IconButton } from "../../ui/controls.tsx";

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
  const shown = FORMAT_TOOLS.filter((t) => !narrow || !t.optional || more);
  return (
    <div className="wn-tools" role="toolbar" aria-label="Formatting">
      {shown.map((t) => {
        const Icon = ICONS[t.action];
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
