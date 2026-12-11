import type { TabMessage } from "../lib/messages.ts";

/** Send a message to every http(s) tab, ignoring tabs without our content script. */
export async function broadcast(msg: TabMessage): Promise<void> {
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  await Promise.all(
    tabs.map((t) =>
      t.id === undefined ? undefined : chrome.tabs.sendMessage(t.id, msg).catch(() => {}),
    ),
  );
}

export function notifyChanged(ids: string[], reason: "sync" | "local" | "expiry" | "import"): void {
  void broadcast({ type: "notes.changed", ids, reason });
}
