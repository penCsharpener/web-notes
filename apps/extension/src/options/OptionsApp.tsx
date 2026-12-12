import type { SyncState } from "@wn/shared";
import { useCallback, useEffect, useState } from "react";
import { rpc } from "../lib/messages.ts";
import {
  type ExtSettings,
  loadSettings,
  POSITIONS_KEY,
  SETTINGS_KEY,
  SYNC_STATE_KEY,
  savePosition,
  saveSettings,
} from "../lib/settings.ts";
import { SettingsForm } from "../ui/SettingsForm.tsx";

export function OptionsApp() {
  const [settings, setSettings] = useState<ExtSettings | null>(null);
  const [sync, setSync] = useState<SyncState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const onboarding = new URLSearchParams(location.search).has("onboarding");

  useEffect(() => {
    void loadSettings().then(setSettings);
    void rpc("sync.state", {})
      .then(setSync)
      .catch(() => {});
    const on = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local") return;
      if (c[SETTINGS_KEY]) void loadSettings().then(setSettings);
      if (c[SYNC_STATE_KEY])
        void rpc("sync.state", {})
          .then(setSync)
          .catch(() => {});
    };
    chrome.storage.onChanged.addListener(on);
    return () => chrome.storage.onChanged.removeListener(on);
  }, []);

  useEffect(() => {
    if (!settings) return;
    const dark = settings.theme;
    if (dark === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", dark);
  }, [settings]);

  const patch = useCallback((p: Partial<ExtSettings>) => {
    setSettings((s) => (s ? { ...s, ...p } : s));
    void saveSettings(p);
  }, []);
  const notify = useCallback((t: string) => {
    setToast(t);
    setTimeout(() => setToast(null), 4000);
  }, []);

  if (!settings) return null;
  return (
    <div className="wn-page">
      <h1>Website Notes</h1>
      <div className="wn-sm wn-muted">Settings · Profile: {settings.profile}</div>
      {onboarding && (
        <div className="wn-banner" role="status">
          Welcome! Your notes work offline right away. To sync, enter your server URL.
        </div>
      )}
      <div className="wn-page-card">
        <SettingsForm
          variant="page"
          settings={settings}
          syncState={sync}
          onPatch={patch}
          notify={notify}
          focusSync={onboarding}
          onResetPosition={() => {
            patch({ globalButtonPosition: null });
            void chrome.storage.local.remove(POSITIONS_KEY);
            void savePosition("", null);
            notify("Button position reset");
          }}
        />
      </div>
      {toast && (
        <div className="wn-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
