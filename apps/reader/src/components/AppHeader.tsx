import { Check, ChevronDown, Copy, KeyRound, Monitor, Moon, Search, Sun, X } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { cn } from "../lib/cn";
import { shortGuid } from "../lib/guid";
import type { ThemePref } from "../lib/theme";
import { DebouncedInput } from "./DebouncedInput";
import { useToast } from "./toast";
import { IconButton, Segmented } from "./ui";
import { Wordmark } from "./Wordmark";

const THEME_OPTIONS = [
  { value: "system", aria: "System theme", label: <Monitor size={16} strokeWidth={1.75} /> },
  { value: "light", aria: "Light theme", label: <Sun size={16} strokeWidth={1.75} /> },
  { value: "dark", aria: "Dark theme", label: <Moon size={16} strokeWidth={1.75} /> },
] as const;

export function AppHeader({
  userId,
  q,
  onSearch,
  searchRef,
  theme,
  onTheme,
  onSwitch,
  onForget,
}: {
  userId: string;
  q: string;
  onSearch: (q: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  theme: ThemePref;
  onTheme: (t: ThemePref) => void;
  onSwitch: () => void;
  onForget: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const search = (extra?: string) => (
    <div className={cn("relative flex-1", extra)}>
      <Search
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
      />
      <DebouncedInput
        inputRef={searchRef}
        type="search"
        value={q}
        onCommit={onSearch}
        placeholder="Search all notes"
        aria-label="Search all notes"
        autoComplete="off"
        className="pl-9 [&::-webkit-search-cancel-button]:appearance-none"
      />
      {!q && (
        <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded-[4px] border border-line px-1.5 font-sans text-sm leading-5 text-faint min-[720px]:block">
          /
        </kbd>
      )}
    </div>
  );

  async function copyId() {
    setMenuOpen(false);
    try {
      await navigator.clipboard.writeText(userId);
      toast("ID copied");
    } catch {
      toast("Could not copy the ID");
    }
  }

  if (mobileSearch) {
    return (
      <header className="z-10 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
        {search("max-w-none")}
        <IconButton aria-label="Close search" onClick={() => setMobileSearch(false)}>
          <X size={18} strokeWidth={1.75} />
        </IconButton>
      </header>
    );
  }

  return (
    <header className="z-10 flex h-14 shrink-0 items-center gap-6 border-b border-line bg-surface pr-4 pl-5 max-[719px]:gap-3 max-[719px]:pr-2 max-[719px]:pl-3">
      <Wordmark />
      <div className="hidden max-w-120 flex-1 min-[720px]:flex">{search()}</div>
      <div className="ml-auto flex items-center gap-3 max-[719px]:gap-1">
        <IconButton
          aria-label="Search"
          className="min-[720px]:hidden"
          onClick={() => {
            setMobileSearch(true);
            requestAnimationFrame(() => searchRef.current?.focus());
          }}
        >
          <Search size={18} strokeWidth={1.75} />
        </IconButton>
        <Segmented
          label="Theme"
          value={theme}
          options={THEME_OPTIONS}
          onChange={onTheme}
          className="max-[719px]:hidden [&_button]:w-8 [&_button]:flex-none [&_button]:px-0"
        />
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Sync ID menu"
            onClick={() => setMenuOpen((o) => !o)}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-line bg-surface px-2.5 transition-colors duration-(--duration-fast) hover:bg-surface-2"
          >
            <KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className="font-mono text-sm text-muted max-[719px]:hidden">
              {shortGuid(userId)}
            </span>
            <ChevronDown size={16} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
          </button>
          {menuOpen && (
            <div
              role="menu"
              className="absolute top-full right-0 z-60 mt-1.5 w-60 rounded-lg bg-surface p-1.5 shadow-pop"
            >
              <div className="px-2.5 pt-1.5 pb-2 font-mono text-sm break-all text-muted">
                {userId}
              </div>
              <MenuItem onClick={copyId} icon={<Copy size={16} strokeWidth={1.75} />}>
                Copy ID
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setMenuOpen(false);
                  onSwitch();
                }}
              >
                Switch ID…
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setMenuOpen(false);
                  onForget();
                }}
              >
                Forget ID on this device
              </MenuItem>
              <div className="mt-1 border-t border-line pt-1.5 min-[720px]:hidden">
                <div className="px-2.5 pb-1 text-sm font-semibold">Theme</div>
                {THEME_OPTIONS.map((t) => (
                  <MenuItem
                    key={t.value}
                    onClick={() => onTheme(t.value)}
                    icon={theme === t.value ? <Check size={16} strokeWidth={2} /> : t.label}
                  >
                    {t.aria.replace(" theme", "")}
                  </MenuItem>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function MenuItem({
  onClick,
  icon,
  children,
}: {
  onClick: () => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex h-9 w-full items-center gap-2 rounded-sm px-2.5 text-left text-base hover:bg-surface-2"
    >
      <span className="grid w-4 place-items-center text-muted">{icon}</span>
      {children}
    </button>
  );
}
