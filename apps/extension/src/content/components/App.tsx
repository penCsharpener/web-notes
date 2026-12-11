import { useEffect } from "react";
import { useStore } from "../store.ts";
import { AllNotesSheet } from "./AllNotesSheet.tsx";
import { AnchorLayer } from "./AnchorLayer.tsx";
import { FloatingButton } from "./FloatingButton.tsx";
import { NoteEditor } from "./NoteEditor.tsx";
import { SelectionPill } from "./SelectionPill.tsx";
import { SettingsSheet } from "./SettingsSheet.tsx";
import { Toast } from "./Toast.tsx";

export function App() {
  const ready = useStore((s) => s.ready);
  const editor = useStore((s) => s.editor);
  const sheet = useStore((s) => s.sheet);
  const hidden = useStore((s) => s.settings.disabledHosts.includes(s.host));
  const fullscreen = useStore((s) => s.fullscreen);
  const announcement = useStore((s) => s.announcement);

  // global Esc: closes the top-most layer when focus is outside our UI
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const s = useStore.getState();
      if (s.sheet) s.openSheet(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (!ready) return null;
  return (
    <>
      <div className="wn-layer">
        {!hidden && !fullscreen && <AnchorLayer />}
        {!hidden && !fullscreen && <FloatingButton />}
        <SelectionPill />
        {editor && <NoteEditor key={editor.key} state={editor} />}
        {sheet === "all" && <AllNotesSheet />}
        {sheet === "settings" && <SettingsSheet />}
        <Toast />
      </div>
      <div className="wn-sr" aria-live="polite" role="status">
        {announcement}
      </div>
    </>
  );
}
