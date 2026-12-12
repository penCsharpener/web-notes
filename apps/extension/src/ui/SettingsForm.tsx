import {
  CLIENT_VERSION,
  DEFAULT_PROFILE,
  formatRelativeTime,
  type MatchMode,
  type Note,
  normalizeProfile,
  type ProfileCount,
  type SyncState,
} from "@wn/shared";
import { Check, Copy, ExternalLink, RefreshCw, TriangleAlert, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { rpc } from "../lib/messages.ts";
import {
  type ExtSettings,
  normalizeServerUrl,
  parseGuid,
  validateServerUrl,
} from "../lib/settings.ts";
import { Button, Disclosure, IconButton, Segmented, Select, Switch } from "./controls.tsx";
import { MODE_OPTIONS } from "./note-ui.ts";

export interface SettingsFormProps {
  variant: "sheet" | "page";
  settings: ExtSettings;
  syncState: SyncState | null;
  onPatch: (p: Partial<ExtSettings>) => void;
  notify: (text: string, action?: { label: string; run: () => void }) => void;
  /** sheet only: the current host, for the "Show on <host>" switch */
  host?: string;
  /** called after the button position was reset */
  onResetPosition?: () => void;
  focusSync?: boolean;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="wn-set-grp">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

const INTERVALS = [
  { v: 0, label: "Off (manual only)" },
  { v: 1, label: "1 minute" },
  { v: 5, label: "5 minutes" },
  { v: 15, label: "15 minutes" },
  { v: 30, label: "30 minutes" },
  { v: 60, label: "1 hour" },
];

export function SettingsForm(p: SettingsFormProps) {
  const { settings } = p;
  const syncRef = useRef<HTMLInputElement>(null);
  // bumped after a successful connection test so the profile list reloads
  const [connected, setConnected] = useState(0);
  useEffect(() => {
    if (p.focusSync) syncRef.current?.focus();
  }, [p.focusSync]);

  return (
    <div className="wn-set">
      <SyncIdSection {...p} />
      <ServerSection {...p} inputRef={syncRef} onConnected={() => setConnected((c) => c + 1)} />
      {p.variant === "page" && <ProfileSection {...p} reloadKey={connected} />}
      <SyncSection {...p} />
      <ButtonSection {...p} />
      <Section title="Appearance">
        <div className="wn-label" id="wn-theme-label" style={{ marginBottom: 0 }}>
          Theme
        </div>
        <Segmented
          label="Theme"
          value={settings.theme}
          onChange={(v) => p.onPatch({ theme: v })}
          options={[
            { value: "system", label: "System" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
          full
        />
      </Section>
      {p.variant === "page" && <NotesSection {...p} />}
      {p.variant === "page" && <DataSection {...p} />}
      {p.variant === "page" && <AboutSection />}
      {p.variant === "sheet" && (
        <div
          className="wn-sh-foot"
          style={{ margin: "0 -16px -16px", borderTop: "1px solid var(--wn-line)" }}
        >
          <span>
            Website Notes {CLIENT_VERSION}
            {settings.profile !== DEFAULT_PROFILE && ` · Profile: ${settings.profile}`}
          </span>
          <button type="button" className="wn-link" onClick={() => void rpc("ui.openOptions", {})}>
            All settings{" "}
            <ExternalLink
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              style={{ verticalAlign: "-3px" }}
            />
          </button>
        </div>
      )}
    </div>
  );
}

// --- Sync ID ---------------------------------------------------------------------------------
function SyncIdSection({ settings, onPatch, notify }: SettingsFormProps) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [discard, setDiscard] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const parsed = parseGuid(value);
  let validation: string | null = null;
  if (value.trim()) {
    if (!parsed)
      validation = "That is not a valid ID. It looks like 8-4-4-4-12 hexadecimal characters.";
    else if (parsed === settings.userId) validation = "This is already your ID.";
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(settings.userId);
    } catch {
      /* clipboard may be blocked on some pages */
    }
    setCopied(true);
    notify("Copied");
    setTimeout(() => setCopied(false), 1500);
  };

  const link = async () => {
    if (!parsed) return;
    setBusy(true);
    setErr(null);
    try {
      await rpc("account.switch", { userId: parsed, mode: discard ? "discard" : "merge" });
      onPatch({ userId: parsed });
      const st = await rpc("sync.now", {});
      const total = (await rpc("notes.search", { filter: { pageSize: 1 } })).total;
      if (st.status === "ok") notify(`Linked. Synced ${total} notes.`);
      else notify("Linked. Sync is not finished, see the sync status.");
      setOpen(false);
      setValue("");
      setConfirm(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not switch the ID.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Sync ID">
      <div className="wn-sm wn-muted">
        This ID links your notes across browsers and the Notes Reader. Keep it private: anyone with
        it can read your notes.
      </div>
      <div className="wn-inrow">
        <input
          className="wn-input mono ro"
          readOnly
          value={settings.userId}
          aria-label="Sync ID"
          onFocus={(e) => e.currentTarget.select()}
        />
        <IconButton label={copied ? "Copied" : "Copy ID"} onClick={() => void copy()}>
          {copied ? <Check size={18} strokeWidth={1.75} /> : <Copy size={18} strokeWidth={1.75} />}
        </IconButton>
      </div>
      <Disclosure open={open} onToggle={() => setOpen((o) => !o)}>
        Use an ID from another browser
      </Disclosure>
      {open && (
        <div className="wn-grp-inner">
          <input
            className={`wn-input mono ${validation ? "invalid" : ""}`}
            placeholder="00000000-0000-0000-0000-000000000000"
            aria-label="ID from another browser"
            aria-invalid={!!validation}
            spellCheck={false}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setConfirm(false);
            }}
          />
          {validation && (
            <div className="wn-bad wn-sm">
              <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" /> {validation}
            </div>
          )}
          <div className="wn-status">
            <TriangleAlert
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              style={{ color: "var(--wn-danger)", marginTop: 1 }}
            />
            <span>
              {discard
                ? "Notes in this browser will be removed and replaced with the notes of the new ID."
                : "Notes in this browser that have not been synced will be uploaded to the new ID. The current ID stops syncing here."}
            </span>
          </div>
          <Switch
            checked={discard}
            onChange={setDiscard}
            label="Discard local notes on this device instead"
          />
          {err && <div className="wn-bad wn-sm">{err}</div>}
          {confirm ? (
            <div className="wn-inrow">
              <span style={{ flex: 1 }}>Switch to this ID?</span>
              <Button onClick={() => setConfirm(false)}>Cancel</Button>
              <Button variant="primary" disabled={busy} onClick={() => void link()}>
                {busy ? "Switching…" : "Switch ID"}
              </Button>
            </div>
          ) : (
            <Button
              variant="secondary"
              disabled={!parsed || !!validation}
              onClick={() => setConfirm(true)}
            >
              Link this browser
            </Button>
          )}
        </div>
      )}
    </Section>
  );
}

// --- Server ----------------------------------------------------------------------------------
function ServerSection({
  settings,
  onPatch,
  variant,
  inputRef,
  onConnected,
}: SettingsFormProps & {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onConnected: () => void;
}) {
  const [url, setUrl] = useState(settings.serverUrl);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<
    { ok: true; text: string } | { ok: false; text: string } | null
  >(null);
  useEffect(() => setUrl(settings.serverUrl), [settings.serverUrl]);
  const error = validateServerUrl(url);

  const commit = () => {
    if (!error && normalizeServerUrl(url) !== settings.serverUrl)
      onPatch({ serverUrl: normalizeServerUrl(url) });
  };

  const test = async () => {
    if (error || !url.trim()) return;
    setTesting(true);
    setResult(null);
    try {
      const r = await rpc("server.test", { serverUrl: normalizeServerUrl(url) });
      if (r.ok) {
        const bits = [
          `Connected. Server version ${r.serverVersion ?? "unknown"}, ${r.latencyMs ?? 0} ms.`,
        ];
        bits.push(r.userKnown ? "ID known." : "ID new on server.");
        setResult({ ok: true, text: bits.join(" ") });
        onConnected();
      } else
        setResult({
          ok: false,
          text: r.error ?? "Could not reach the server. Check the address and your connection.",
        });
    } catch (e) {
      setResult({
        ok: false,
        text: e instanceof Error ? e.message : "Could not reach the server.",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Section title="Server">
      <div style={{ display: "flex", alignItems: "end", justifyContent: "space-between", gap: 8 }}>
        <label className="wn-label" htmlFor="wn-server" style={{ margin: 0 }}>
          Server URL
        </label>
        <Button
          variant="secondary"
          small
          disabled={testing || !url.trim() || !!error}
          onClick={() => void test()}
        >
          Test connection
        </Button>
      </div>
      <input
        ref={inputRef}
        id="wn-server"
        className={`wn-input ${error ? "invalid" : ""}`}
        type="url"
        placeholder="https://notes.example.com"
        aria-invalid={!!error}
        spellCheck={false}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
      {error && (
        <div className="wn-bad wn-sm">
          <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" /> {error}
        </div>
      )}
      {testing && (
        <div className="wn-status wn-muted" role="status">
          <RefreshCw className="wn-spin" size={16} strokeWidth={1.75} aria-hidden="true" /> Testing…
        </div>
      )}
      {result && (
        <div className={`wn-status ${result.ok ? "wn-ok" : "wn-bad"}`} role="status">
          {result.ok ? (
            <Check size={16} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
          )}
          {result.text}
        </div>
      )}
      {variant === "page" && (
        <>
          <label className="wn-label" htmlFor="wn-reader" style={{ margin: "8px 0 0" }}>
            Reader address (optional)
          </label>
          <input
            id="wn-reader"
            className="wn-input"
            type="url"
            placeholder="http://notes.vpn:5081"
            defaultValue={settings.readerUrl}
            key={settings.readerUrl}
            onBlur={(e) => onPatch({ readerUrl: normalizeServerUrl(e.target.value) })}
          />
          <div className="wn-sm wn-muted">
            Used by the Open Notes Reader link. Empty means the server URL.
          </div>
        </>
      )}
    </Section>
  );
}

// --- Profile (page) --------------------------------------------------------------------------
const NEW_PROFILE = "+new"; // "+" never occurs in a profile name
const PROFILE_RULE = "Use 1 to 50 lowercase letters, digits, - or _.";

/** Server list plus the configured profile (even when the server does not list it or is offline). */
export function profileOptions(items: ProfileCount[] | null, current: string): ProfileCount[] {
  const out = [...(items ?? [])];
  if (!out.some((x) => x.profile === current)) out.unshift({ profile: current, count: -1 });
  return out;
}

function ProfileSection({
  settings,
  onPatch,
  notify,
  reloadKey,
}: SettingsFormProps & { reloadKey: number }) {
  const [items, setItems] = useState<ProfileCount[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { serverUrl, profile } = settings;

  // reloadKey: reload after a successful "Test connection"
  useEffect(() => {
    if (!serverUrl) {
      setItems(null);
      setLoadErr(null);
      return;
    }
    let live = true;
    rpc("profiles.list", { serverUrl })
      .then((r) => {
        if (!live) return;
        setItems(r.items);
        setLoadErr(null);
      })
      .catch(() => {
        if (live)
          setLoadErr("Could not load the profiles from the server. You can keep using this one.");
      });
    return () => {
      live = false;
    };
  }, [serverUrl, reloadKey]);

  const create = async () => {
    const n = normalizeProfile(name);
    if (!n) {
      setErr(PROFILE_RULE);
      return;
    }
    setErr(null);
    if (serverUrl) {
      setBusy(true);
      try {
        const r = await rpc("profiles.create", { name: n, serverUrl });
        setItems((cur) =>
          cur && !cur.some((x) => x.profile === r.profile)
            ? [...cur, { profile: r.profile, count: 0 }]
            : cur,
        );
      } catch (e) {
        setErr(
          `Could not create the profile: ${e instanceof Error ? e.message : "the server did not answer."}`,
        );
        return;
      } finally {
        setBusy(false);
      }
    }
    // without a server the profile only exists here until its first note syncs
    setAdding(false);
    setName("");
    if (n !== profile) {
      onPatch({ profile: n });
      notify(`Switched to profile ${n}`);
    }
  };

  return (
    <Section title="Profile">
      <label className="wn-label" htmlFor="wn-profile" style={{ margin: 0 }}>
        Profile of this browser
      </label>
      <Select
        id="wn-profile"
        value={adding ? NEW_PROFILE : profile}
        onChange={(e) => {
          const v = e.target.value;
          setErr(null);
          if (v === NEW_PROFILE) {
            setAdding(true);
            return;
          }
          setAdding(false);
          if (v !== profile) {
            onPatch({ profile: v });
            notify(`Switched to profile ${v}`);
          }
        }}
      >
        {profileOptions(items, profile).map((x) => (
          <option key={x.profile} value={x.profile}>
            {x.count >= 0 ? `${x.profile} (${x.count})` : x.profile}
          </option>
        ))}
        <option value={NEW_PROFILE}>New profile…</option>
      </Select>
      {adding && (
        <div className="wn-inrow">
          <input
            className={`wn-input ${err ? "invalid" : ""}`}
            placeholder="e.g. work"
            aria-label="New profile name"
            aria-invalid={!!err}
            spellCheck={false}
            maxLength={60}
            // biome-ignore lint/a11y/noAutofocus: the field appears on an explicit "New profile…" choice
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErr(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
              else if (e.key === "Escape") {
                setAdding(false);
                setErr(null);
              }
            }}
          />
          <Button variant="secondary" disabled={busy || !name.trim()} onClick={() => void create()}>
            {busy ? "Creating…" : "Create"}
          </Button>
          <Button
            onClick={() => {
              setAdding(false);
              setErr(null);
              setName("");
            }}
          >
            Cancel
          </Button>
        </div>
      )}
      {err && (
        <div className="wn-bad wn-sm" role="status">
          <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" /> {err}
        </div>
      )}
      {loadErr && <div className="wn-sm wn-muted">{loadErr}</div>}
      <div className="wn-sm wn-muted">
        Notes of other profiles stay on the server and are not synced to this browser.
      </div>
    </Section>
  );
}

// --- Sync ------------------------------------------------------------------------------------
function SyncSection({ settings, syncState, onPatch }: SettingsFormProps) {
  const [syncing, setSyncing] = useState(false);
  const [details, setDetails] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const interval = settings.syncEnabled ? settings.syncIntervalMin : 0;
  const busy = syncing || syncState?.status === "syncing";

  const run = async () => {
    setSyncing(true);
    try {
      await rpc("sync.now", {});
    } finally {
      setSyncing(false);
    }
  };

  const st = syncState;
  let status: ReactNode;
  if (!settings.serverUrl) status = <span className="wn-muted">Enter a server URL to sync.</span>;
  else if (!st || st.status === "never") status = <span className="wn-muted">Not synced yet</span>;
  else if (st.status === "error" || st.status === "offline") {
    status = (
      <span className="wn-bad" style={{ display: "block" }}>
        Last sync failed {st.lastAttemptAt ? formatRelativeTime(st.lastAttemptAt, now) : ""}
        {st.lastError ? `: ${st.lastError}` : "."}
      </span>
    );
  } else if (st.status === "disabled") status = <span className="wn-muted">Sync is off.</span>;
  else if (st.status === "busy")
    status = <span className="wn-muted">Another sync is running. Try again in a moment.</span>;
  else
    status = (
      <span className="wn-muted">
        Last synced {st.lastSyncAt ? formatRelativeTime(st.lastSyncAt, now) : "just now"}
      </span>
    );

  return (
    <Section title="Sync">
      <label className="wn-label" htmlFor="wn-interval" style={{ margin: 0 }}>
        Sync every
      </label>
      <Select
        id="wn-interval"
        value={interval}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (v === 0) onPatch({ syncEnabled: false });
          else onPatch({ syncEnabled: true, syncIntervalMin: v as ExtSettings["syncIntervalMin"] });
        }}
      >
        {INTERVALS.map((i) => (
          <option key={i.v} value={i.v}>
            {i.label}
          </option>
        ))}
      </Select>
      <div>
        <Button variant="primary" disabled={busy || !settings.serverUrl} onClick={() => void run()}>
          <RefreshCw
            size={16}
            strokeWidth={1.75}
            className={busy ? "wn-spin" : ""}
            aria-hidden="true"
          />
          {busy ? "Syncing…" : "Sync now"}
        </Button>
      </div>
      <div className="wn-sm" role="status">
        {status}
        {st && st.pendingCount > 0 && (
          <div className="wn-muted">
            {st.pendingCount === 1
              ? "1 change waiting to sync"
              : `${st.pendingCount} changes waiting to sync`}
          </div>
        )}
        {st && st.rejectedCount > 0 && (
          <div className="wn-bad">
            {st.rejectedCount} {st.rejectedCount === 1 ? "note was" : "notes were"} rejected by the
            server.
          </div>
        )}
      </div>
      {st?.lastError && (st.status === "error" || st.status === "offline") && (
        <div>
          <Button small onClick={() => setDetails((d) => !d)}>
            Details
          </Button>
          {details && <pre className="wn-pre wn-mono">{st.lastError}</pre>}
        </div>
      )}
    </Section>
  );
}

// --- Button ----------------------------------------------------------------------------------
function ButtonSection({ settings, onPatch, host, onResetPosition, notify }: SettingsFormProps) {
  const [showHidden, setShowHidden] = useState(false);
  const hidden = host ? settings.disabledHosts.includes(host) : false;
  return (
    <Section title="Button">
      {host && (
        <Switch
          checked={!hidden}
          label={`Show on ${host}`}
          onChange={(show) => {
            const list = new Set(settings.disabledHosts);
            if (show) list.delete(host);
            else list.add(host);
            onPatch({ disabledHosts: [...list] });
            if (!show) {
              notify(`Hidden on ${host}. Turn it back on from the toolbar icon.`, {
                label: "Undo",
                run: () =>
                  onPatch({ disabledHosts: settings.disabledHosts.filter((h) => h !== host) }),
              });
            }
          }}
        />
      )}
      <Switch
        checked={settings.showNoteCount}
        label="Show note count"
        onChange={(v) => onPatch({ showNoteCount: v })}
      />
      <Switch
        checked={settings.snapToEdges}
        label="Snap to edges"
        onChange={(v) => onPatch({ snapToEdges: v })}
      />
      <Switch
        checked={settings.showAddOnSelection}
        label="Show Add note on text selection"
        onChange={(v) => onPatch({ showAddOnSelection: v })}
      />
      <Switch
        checked={settings.fadeWhenIdle}
        label="Fade when idle"
        onChange={(v) => onPatch({ fadeWhenIdle: v })}
      />
      <Switch
        checked={settings.positionScope === "perSite"}
        label="Remember position per site"
        onChange={(v) => onPatch({ positionScope: v ? "perSite" : "global" })}
      />
      <div>
        <Button variant="secondary" onClick={onResetPosition}>
          Reset button position
        </Button>
      </div>
      <div>
        <button
          type="button"
          className="wn-link"
          onClick={() => setShowHidden((s) => !s)}
          aria-expanded={showHidden}
        >
          Manage hidden sites ({settings.disabledHosts.length})
        </button>
      </div>
      {showHidden && (
        <ul className="wn-hidden-list">
          {settings.disabledHosts.length === 0 && (
            <li className="wn-muted wn-sm">No hidden sites.</li>
          )}
          {settings.disabledHosts.map((h) => (
            <li key={h}>
              <span className="wn-mono">{h}</span>
              <IconButton
                label={`Show on ${h}`}
                onClick={() =>
                  onPatch({ disabledHosts: settings.disabledHosts.filter((x) => x !== h) })
                }
              >
                <X size={16} strokeWidth={1.75} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// --- Notes (page) ----------------------------------------------------------------------------
function NotesSection({ settings, onPatch }: SettingsFormProps) {
  return (
    <Section title="Notes">
      <label className="wn-label" htmlFor="wn-defmode" style={{ margin: 0 }}>
        Default match for new notes
      </label>
      <Select
        id="wn-defmode"
        value={settings.defaultMatchMode}
        onChange={(e) => onPatch({ defaultMatchMode: e.target.value as MatchMode })}
      >
        {MODE_OPTIONS.map((m) => (
          <option key={m.value} value={m.value}>
            {m.label}
          </option>
        ))}
      </Select>
      <Switch
        checked={settings.autoCleanExpired}
        label="Auto-remove expired notes after 7 days"
        onChange={(v) => onPatch({ autoCleanExpired: v })}
      />
      <Switch
        checked={settings.showReminders}
        label="Show reminder notifications on this device"
        onChange={(v) => onPatch({ showReminders: v })}
      />
    </Section>
  );
}

// --- Data (page) -----------------------------------------------------------------------------
export function exportFileName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `website-notes-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
}

/** Accepts `[...]` or `{ notes: [...] }`; returns notes that look valid. */
export function parseImport(text: string): Note[] {
  const data: unknown = JSON.parse(text);
  const arr = Array.isArray(data) ? data : (data as { notes?: unknown })?.notes;
  if (!Array.isArray(arr)) throw new Error("This file does not contain notes.");
  return arr.filter(
    (n): n is Note =>
      !!n &&
      typeof n === "object" &&
      typeof n.id === "string" &&
      typeof n.matchMode === "string" &&
      typeof n.matchKey === "string" &&
      typeof n.body === "string",
  );
}

function DataSection({ notify }: SettingsFormProps) {
  const file = useRef<HTMLInputElement>(null);
  const [danger, setDanger] = useState(false);
  const [typed, setTyped] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const doExport = async () => {
    const { notes } = await rpc("notes.export", {});
    const blob = new Blob(
      [
        JSON.stringify(
          { app: "website-notes", version: 1, exportedAt: new Date().toISOString(), notes },
          null,
          2,
        ),
      ],
      {
        type: "application/json",
      },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = exportFileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const doImport = async (f: File) => {
    try {
      const notes = parseImport(await f.text());
      const r = await rpc("notes.import", { notes });
      setMsg({
        ok: true,
        text: `Imported ${r.imported} of ${notes.length} notes.${r.rejected ? ` Skipped ${r.rejected} invalid.` : ""}`,
      });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Could not import this file." });
    }
  };

  return (
    <Section title="Data">
      <div className="wn-inrow">
        <Button variant="secondary" onClick={() => void doExport()}>
          Export notes (JSON)
        </Button>
        <Button variant="secondary" onClick={() => file.current?.click()}>
          Import notes (JSON)
        </Button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void doImport(f);
            e.target.value = "";
          }}
        />
      </div>
      {msg && (
        <div className={`wn-status ${msg.ok ? "wn-ok" : "wn-bad"}`} role="status">
          {msg.text}
        </div>
      )}
      <div className="wn-danger-zone">
        <b>Delete all local notes</b>
        <div className="wn-sm wn-muted">
          This marks every note of this profile as deleted. The deletion syncs to your server.
        </div>
        {!danger ? (
          <div>
            <Button variant="danger" onClick={() => setDanger(true)}>
              Delete all notes…
            </Button>
          </div>
        ) : (
          <div className="wn-inrow">
            <input
              className="wn-input"
              placeholder="Type DELETE to confirm"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              aria-label="Type DELETE to confirm"
            />
            <Button
              variant="danger-fill"
              disabled={typed !== "DELETE"}
              onClick={async () => {
                const r = await rpc("notes.deleteAll", {});
                setDanger(false);
                setTyped("");
                notify(`Deleted ${r.count} notes.`);
              }}
            >
              Delete
            </Button>
            <Button onClick={() => setDanger(false)}>Cancel</Button>
          </div>
        )}
      </div>
    </Section>
  );
}

// --- About (page) ----------------------------------------------------------------------------
function AboutSection() {
  const rows: [string, string][] = [
    ["Alt+Shift+M", "New note on this page (uses the selection if any)"],
    ["Alt+Shift+N", "Show all notes"],
    ["Ctrl+Enter", "Save the note in the editor"],
    ["Ctrl+Shift+P", "Switch between Write and Preview"],
    ["Ctrl+B / I / K / E", "Bold, italic, link, inline code"],
    ["Esc", "Close the editor, sheet or ring"],
  ];
  return (
    <Section title="About">
      <div>Website Notes {CLIENT_VERSION}</div>
      <dl className="wn-shortcuts">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="wn-mono">{k}</dt>
            <dd className="wn-sm wn-muted">{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <Button
          variant="secondary"
          onClick={() => void chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}
        >
          Change shortcuts
        </Button>
      </div>
    </Section>
  );
}
