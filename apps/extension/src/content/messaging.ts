import type { TabMessage } from "../lib/messages.ts";

export type TabHandler = (msg: TabMessage) => void;

/** Subscribe to background -> tab messages. Returns an unsubscribe function. */
export function listenToBackground(handler: TabHandler): () => void {
  const fn = (msg: unknown) => {
    const m = msg as TabMessage | null;
    if (
      m &&
      typeof m.type === "string" &&
      (m.type.startsWith("ui.") || m.type === "notes.changed")
    ) {
      handler(m);
    }
    return false;
  };
  chrome.runtime.onMessage.addListener(fn);
  return () => chrome.runtime.onMessage.removeListener(fn);
}

/** After an extension reload/update the old content script loses its context. */
export function contextAlive(): boolean {
  try {
    return !!chrome.runtime?.id;
  } catch {
    return false;
  }
}
