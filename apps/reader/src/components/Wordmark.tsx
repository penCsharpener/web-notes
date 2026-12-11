import { StickyNote } from "lucide-react";

export function Wordmark() {
  return (
    <div className="flex items-center gap-2.5 text-lg font-bold tracking-[-0.01em] whitespace-nowrap">
      <span className="grid size-7 place-items-center rounded-sm bg-note-400 text-note-900 shadow-[inset_0_0_0_1px_rgb(42_33_0/0.18)]">
        <StickyNote size={20} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <span>Website Notes</span>
    </div>
  );
}
