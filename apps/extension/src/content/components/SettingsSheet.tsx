import { X } from "lucide-react";
import { useCallback } from "react";
import { type ExtSettings, savePosition, saveSettings } from "../../lib/settings.ts";
import { IconButton } from "../../ui/controls.tsx";
import { SettingsForm } from "../../ui/SettingsForm.tsx";
import { useStore } from "../store.ts";

export function SettingsSheet() {
  const settings = useStore((s) => s.settings);
  const syncState = useStore((s) => s.syncState);
  const host = useStore((s) => s.host);
  const showToast = useStore((s) => s.showToast);

  const patch = useCallback((p: Partial<ExtSettings>) => {
    const s = useStore.getState();
    s.set({ settings: { ...s.settings, ...p } });
    void saveSettings(p);
  }, []);

  const resetPosition = () => {
    const s = useStore.getState();
    if (s.settings.positionScope === "global") patch({ globalButtonPosition: null });
    else {
      const next = { ...s.positions };
      delete next[s.host];
      s.set({ positions: next });
      void savePosition(s.host, null);
    }
    s.showToast("Button position reset");
  };

  return (
    <div
      className="wn-sheet"
      role="dialog"
      aria-labelledby="wn-set-title"
      aria-modal="false"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          useStore.getState().openSheet(null);
        }
      }}
    >
      <div className="wn-sh-head">
        <h3 id="wn-set-title">Settings</h3>
        <IconButton label="Close" onClick={() => useStore.getState().openSheet(null)}>
          <X size={18} strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="wn-sheet-scroll">
        <SettingsForm
          variant="sheet"
          settings={settings}
          syncState={syncState}
          host={host}
          onPatch={patch}
          notify={showToast}
          onResetPosition={resetPosition}
        />
      </div>
    </div>
  );
}
