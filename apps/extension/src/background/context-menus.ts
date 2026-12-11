export function createContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "wn-note-selection",
      title: "Add note to selected text",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "wn-note-page",
      title: "Add note for this page",
      contexts: ["page"],
    });
    chrome.contextMenus.create({
      id: "wn-note-site",
      title: "Add site-wide note",
      contexts: ["page"],
    });
  });
}

const KINDS: Record<string, "page" | "selection" | "site"> = {
  "wn-note-selection": "selection",
  "wn-note-page": "page",
  "wn-note-site": "site",
};

export function onContextMenuClicked(
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab,
): void {
  const kind = KINDS[String(info.menuItemId)];
  if (kind && tab?.id !== undefined) {
    chrome.tabs.sendMessage(tab.id, { type: "ui.newNote", kind }).catch(() => {});
  }
}
