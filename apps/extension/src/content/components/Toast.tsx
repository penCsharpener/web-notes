import { useEffect } from "react";
import { Button } from "../../ui/controls.tsx";
import { useStore } from "../store.ts";

export function Toast() {
  const toast = useStore((s) => s.toast);
  const right = useStore((s) => s.settings.globalButtonPosition?.edge === "left");
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(
      () => useStore.getState().set({ toast: null }),
      toast.action ? 5000 : 4000,
    );
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast) return null;
  return (
    <div
      className="wn-toast"
      role="status"
      style={right ? { right: 24, left: "auto" } : { left: 24 }}
    >
      <span>{toast.text}</span>
      {toast.action && (
        <Button
          small
          className="wn-toast-action"
          onClick={() => {
            toast.action?.run();
            useStore.getState().set({ toast: null });
          }}
        >
          {toast.action.label}
        </Button>
      )}
    </div>
  );
}
