/** Detect SPA URL changes: Navigation API, popstate, hashchange, and a 1s poll as a fallback. */
export function watchUrl(onChange: (url: string) => void): () => void {
  let last = location.href;
  const check = () => {
    if (location.href !== last) {
      last = location.href;
      onChange(last);
    }
  };
  const nav = (window as unknown as { navigation?: EventTarget }).navigation;
  nav?.addEventListener("navigatesuccess", check);
  window.addEventListener("popstate", check);
  window.addEventListener("hashchange", check);
  const timer = setInterval(check, 1000);
  return () => {
    nav?.removeEventListener("navigatesuccess", check);
    window.removeEventListener("popstate", check);
    window.removeEventListener("hashchange", check);
    clearInterval(timer);
  };
}
