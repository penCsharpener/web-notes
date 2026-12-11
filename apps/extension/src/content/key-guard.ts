const TYPES = ["keydown", "keyup", "keypress"] as const;

/**
 * Keep page shortcuts (GitHub "s", YouTube "k", ...) from firing while typing in our UI.
 * A window capture listener stops events that originate inside `host` before the page sees them.
 * Our own handlers (React inside the shadow root) still get the key: a non-composed copy is
 * dispatched on the original target, which travels only inside the shadow tree.
 */
export function installKeyGuard(host: Element): () => void {
  const onKey = (e: Event) => {
    if (!(e instanceof KeyboardEvent) || !e.composedPath().includes(host)) return;
    e.stopPropagation();
    const target = e.composedPath()[0];
    if (!target || !(target instanceof Node)) return;
    const copy = new KeyboardEvent(e.type, {
      key: e.key,
      code: e.code,
      location: e.location,
      repeat: e.repeat,
      isComposing: e.isComposing,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      bubbles: true,
      composed: false,
      cancelable: e.cancelable,
    });
    target.dispatchEvent(copy);
    if (copy.defaultPrevented) e.preventDefault();
  };
  for (const t of TYPES) window.addEventListener(t, onKey, true);
  return () => {
    for (const t of TYPES) window.removeEventListener(t, onKey, true);
  };
}
