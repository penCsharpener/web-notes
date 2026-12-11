import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { GuidGate } from "./components/GuidGate";
import { NotesPage } from "./components/NotesPage";
import { ToastProvider } from "./components/toast";
import { applyTheme, loadTheme, saveTheme, type ThemePref } from "./lib/theme";
import { clearUserId, loadUserId, saveUserId } from "./lib/user";

export function App() {
  const qc = useQueryClient();
  const [userId, setUserId] = useState<string | null>(() => loadUserId());
  const [switching, setSwitching] = useState(false);
  const [theme, setTheme] = useState<ThemePref>(() => loadTheme());

  const onTheme = useCallback((t: ThemePref) => {
    setTheme(t);
    saveTheme(t);
  }, []);

  // Keep the document attribute in sync (the inline script in index.html sets it before first paint).
  applyTheme(theme);

  const open = useCallback(
    (id: string, remember: boolean) => {
      saveUserId(id, remember);
      qc.clear();
      // A GUID never stays in the URL; drop note/filter params that belonged to another ID.
      window.history.replaceState(null, "", window.location.pathname);
      setUserId(id);
      setSwitching(false);
    },
    [qc],
  );

  const forget = useCallback(() => {
    clearUserId();
    qc.clear();
    window.history.replaceState(null, "", window.location.pathname);
    setUserId(null);
    setSwitching(false);
  }, [qc]);

  return (
    <ToastProvider>
      {userId && !switching ? (
        <NotesPage
          userId={userId}
          theme={theme}
          onTheme={onTheme}
          onSwitch={() => setSwitching(true)}
          onForget={forget}
        />
      ) : (
        <GuidGate onOpen={open} onCancel={userId ? () => setSwitching(false) : undefined} />
      )}
    </ToastProvider>
  );
}
