import { StickyNote } from "lucide-react";
import { newSelectionNote } from "../actions.ts";
import { useStore } from "../store.ts";

/** "Add note" pill above a text selection (docs/UI.md 5.4). */
export function SelectionPill() {
  const pill = useStore((s) => s.pill);
  const enabled = useStore((s) => s.settings.showAddOnSelection);
  if (!pill || !enabled) return null;
  return (
    <button
      type="button"
      className="wn-pill"
      style={{
        left: Math.max(8, Math.min(pill.x - 40, window.innerWidth - 120)),
        top: Math.max(8, pill.y),
      }}
      onPointerDown={(e) => e.preventDefault()}
      onClick={(e) => newSelectionNote(pill.range, e.currentTarget)}
    >
      <StickyNote size={16} strokeWidth={1.75} aria-hidden="true" /> Add note
    </button>
  );
}
