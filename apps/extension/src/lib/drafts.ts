/** Unsaved editor text survives accidental navigation (chrome.storage.session, docs/UI.md 5.3). */
export interface DraftSnapshot {
  body: string;
  matchMode: string;
  matchKey: string;
  isTodo: boolean;
  isDone: boolean;
  remindAt: string | null;
  expiresAt: string | null;
  tags: string[];
  anchorRemoved: boolean;
  at: number;
}

const key = (id: string): string => `wn.draft.${id}`;

export async function loadDraft(id: string): Promise<DraftSnapshot | null> {
  try {
    const v = (await chrome.storage.session.get(key(id)))[key(id)] as DraftSnapshot | undefined;
    return v ?? null;
  } catch {
    return null;
  }
}

export async function saveDraft(id: string, d: DraftSnapshot): Promise<void> {
  try {
    await chrome.storage.session.set({ [key(id)]: d });
  } catch {
    /* session storage not available: drafts are best effort */
  }
}

export async function clearDraft(id: string): Promise<void> {
  try {
    await chrome.storage.session.remove(key(id));
  } catch {
    /* ignore */
  }
}
