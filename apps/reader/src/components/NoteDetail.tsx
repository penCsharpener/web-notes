import {
  actionForKey,
  applyEdit,
  applyFormat,
  continueList,
  deriveTitle,
  type FormatAction,
  formatDate,
  formatDateTime,
  formatRelativeTime,
  isExpired,
  type MatchMode,
  type Note,
  renderMarkdown,
} from "@wn/shared";
import {
  Bell,
  BellRing,
  ChevronLeft,
  Copy,
  ExternalLink,
  Hourglass,
  Pencil,
  SquareCheck,
  Tag,
  TextQuote,
  Trash2,
  UserRound,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { type useNote, useProfiles, useUpdateNote } from "../api/hooks";
import { cn } from "../lib/cn";
import {
  bodyError,
  isChanged,
  type NoteEdit,
  parseTags,
  resolveNewProfile,
} from "../lib/edit-note";
import { showProfileBadge } from "../lib/profiles";
import { FormatToolbar, useNarrow } from "./FormatToolbar";
import { keyLabel } from "./NoteCard";
import { useToast } from "./toast";
import { Button, Checkbox, IconButton, Segmented, Select, TextInput } from "./ui";

const MODE_LABEL: Record<MatchMode, string> = {
  exact: "Exact URL",
  ignoreQuery: "Ignore query",
  pathPrefix: "Path prefix",
  domain: "Whole domain",
  wildcard: "Wildcard",
};

/** Select value for "New profile…"; not a valid profile name, so it never collides. */
const NEW_PROFILE = "+new";

const HEADING_LINE = /^\s{0,3}#{1,6}\s+\S/;

/** If the body starts with a heading, that heading is the title and is not repeated in the body. */
export function bodyWithoutTitleHeading(body: string): string {
  const lines = body.split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim() !== "");
  if (i >= 0 && HEADING_LINE.test(lines[i] ?? "")) return lines.slice(i + 1).join("\n");
  return body;
}

function safeHref(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

type NoteQuery = ReturnType<typeof useNote>;

export function NoteDetail({
  userId,
  noteId,
  query,
  manyProfiles = false,
  onBack,
}: {
  userId: string;
  noteId: string | null;
  query: NoteQuery;
  /** More than one profile exists: the metadata always names the note's profile. */
  manyProfiles?: boolean;
  onBack: () => void;
}) {
  if (!noteId) {
    return (
      <div className="grid h-full place-items-center p-6 text-center text-muted">
        Select a note to read it.
      </div>
    );
  }
  const note = query.data;
  return (
    <div>
      <div className="px-3 pt-2 min-[720px]:hidden">
        <Button variant="ghost" small onClick={onBack} className="-ml-1">
          <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          Notes
        </Button>
      </div>
      {note ? (
        <NoteView key={note.id} note={note} userId={userId} manyProfiles={manyProfiles} />
      ) : query.isError ? (
        <div className="px-10 py-12 max-[719px]:px-5">
          <p className="m-0 font-semibold">
            {query.error instanceof ApiError && query.error.status === 404
              ? "This note no longer exists"
              : "Could not load this note"}
          </p>
          <p className="mt-1 mb-3 text-sm text-muted">Check your connection and try again.</p>
          <Button onClick={() => query.refetch()}>Try again</Button>
        </div>
      ) : (
        <div className="px-10 py-8 max-[719px]:px-5" aria-hidden="true">
          <div className="mb-3 h-8 w-2/3 rounded-sm bg-surface-2" />
          <div className="mb-2 h-4 w-1/2 rounded-sm bg-surface-2" />
          <div className="h-4 w-1/3 rounded-sm bg-surface-2" />
        </div>
      )}
    </div>
  );
}

function NoteView({
  note,
  userId,
  manyProfiles,
}: {
  note: Note;
  userId: string;
  manyProfiles: boolean;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const title = deriveTitle(note);
  const html = useMemo(() => renderMarkdown(bodyWithoutTitleHeading(note.body)), [note.body]);
  const href = safeHref(note.url);
  const key = keyLabel(note);
  const deleted = note.deletedAt !== null;
  const now = Date.now();
  const remindDue = note.remindAt !== null && Date.parse(note.remindAt) <= now && !note.isDone;
  const expired = isExpired(note.expiresAt, now);

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied`);
    } catch {
      toast(`Could not copy the ${what.toLowerCase()}`);
    }
  }

  return (
    <article
      aria-label="Note"
      className="max-w-[72ch] px-10 pt-8 pb-16 max-[1099px]:px-7 max-[1099px]:pt-6 max-[719px]:px-5"
    >
      <h1
        className={cn(
          "m-0 mb-3 text-display font-semibold [overflow-wrap:anywhere]",
          deleted && "line-through decoration-1",
        )}
      >
        {title}
      </h1>

      <div className="flex flex-col gap-1 text-sm">
        <div>
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-accent-fg hover:underline hover:underline-offset-2"
            >
              {note.domain === "*" ? "Any site" : note.domain}
              <ExternalLink size={16} strokeWidth={1.75} aria-hidden="true" />
            </a>
          ) : (
            <span className="font-medium">{note.domain}</span>
          )}{" "}
          <span className="text-muted">· {MODE_LABEL[note.matchMode]}</span>
        </div>
        <div className="flex items-center gap-1 text-muted [overflow-wrap:anywhere]">
          <span className={cn(key.mono && "font-mono")}>{key.text}</span>
          <IconButton
            small
            aria-label="Copy address"
            onClick={() => copy(note.matchKey, "Address")}
          >
            <Copy size={16} strokeWidth={1.75} />
          </IconButton>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-muted tabular-nums">
        <span title={formatDateTime(note.createdAt)}>Created {formatDateTime(note.createdAt)}</span>
        <span title={formatDateTime(note.updatedAt)}>
          Edited {formatRelativeTime(note.updatedAt)}
        </span>
        {showProfileBadge(note.profile, manyProfiles) && (
          <Fact tone="muted" icon={<UserRound size={16} strokeWidth={1.75} aria-hidden="true" />}>
            Profile {note.profile}
          </Fact>
        )}
        {deleted && note.deletedAt && (
          <Fact tone="danger" icon={<Trash2 size={16} strokeWidth={1.75} />}>
            Deleted {formatDate(note.deletedAt)}
          </Fact>
        )}
        {note.isTodo && (
          <Fact
            tone={note.isDone ? "success" : "fg"}
            icon={<SquareCheck size={16} strokeWidth={1.75} />}
          >
            {note.isDone ? "To-do, done" : "To-do"}
          </Fact>
        )}
        {note.remindAt && (
          <Fact
            tone={remindDue ? "danger" : "muted"}
            icon={
              remindDue ? (
                <BellRing size={16} strokeWidth={1.75} />
              ) : (
                <Bell size={16} strokeWidth={1.75} />
              )
            }
          >
            Reminder {formatDateTime(note.remindAt)}
          </Fact>
        )}
        {note.expiresAt && (
          <Fact
            tone={expired ? "danger" : "muted"}
            icon={<Hourglass size={16} strokeWidth={1.75} />}
          >
            {expired ? "Expired" : "Expires"} {formatDate(note.expiresAt)}
          </Fact>
        )}
        <span>Version {note.version}</span>
      </div>

      {note.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <Tag size={16} strokeWidth={1.75} className="text-muted" aria-label="Tags" />
          {note.tags.map((t) => (
            <span key={t} className="rounded-full bg-surface-2 px-2.5 text-sm text-muted">
              {t}
            </span>
          ))}
        </div>
      )}

      {note.anchor && (
        <blockquote className="mx-0 mt-5 mb-0 rounded-sm border-l-[3px] border-note-400 bg-accent-soft px-3 py-2 text-sm italic">
          <span className="mb-0.5 flex items-center gap-1.5 text-muted not-italic">
            <TextQuote size={16} strokeWidth={1.75} aria-hidden="true" />
            Text anchor
          </span>
          {note.anchor.quote.exact}
        </blockquote>
      )}

      <div className="mt-4 flex gap-2">
        <Button small onClick={() => copy(note.body, "Markdown")}>
          <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
          Copy markdown
        </Button>
        {!deleted && !editing && (
          <Button small onClick={() => setEditing(true)}>
            <Pencil size={16} strokeWidth={1.75} aria-hidden="true" />
            Edit
          </Button>
        )}
        {href && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-[30px] items-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-2.5 text-sm font-medium transition-colors duration-(--duration-fast) hover:bg-surface-hover"
          >
            <ExternalLink size={16} strokeWidth={1.75} aria-hidden="true" />
            Open page
          </a>
        )}
      </div>

      <hr className="my-6 h-px border-0 bg-line" />
      {editing && !deleted ? (
        <NoteEditor note={note} userId={userId} onClose={() => setEditing(false)} />
      ) : (
        // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized by renderMarkdown (DOMPurify)
        <div className="wn-prose" dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </article>
  );
}

function Fact({
  icon,
  tone,
  children,
}: {
  icon: React.ReactNode;
  tone: "fg" | "muted" | "danger" | "success";
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5",
        tone === "fg" && "text-fg",
        tone === "danger" && "text-danger",
        tone === "success" && "text-success",
      )}
    >
      {icon}
      {children}
    </span>
  );
}

function NoteEditor({
  note,
  userId,
  onClose,
}: {
  note: Note;
  userId: string;
  onClose: () => void;
}) {
  const update = useUpdateNote(userId);
  const toast = useToast();
  const profiles = useProfiles(userId);
  const profileOptions = [
    ...new Set([note.profile, ...(profiles.data?.items ?? []).map((p) => p.profile)]),
  ];
  const [body, setBody] = useState(note.body);
  const [tagsText, setTagsText] = useState(note.tags.join(", "));
  const [profileChoice, setProfileChoice] = useState(note.profile);
  const [newProfileText, setNewProfileText] = useState("");
  const [isTodo, setIsTodo] = useState(note.isTodo);
  const [isDone, setIsDone] = useState(note.isDone);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  /** caret kept across Write/Preview, since the textarea unmounts in preview */
  const selection = useRef<[number, number] | null>(null);
  const narrow = useNarrow(boxRef, 480);
  const id = useId();

  const parsed = parseTags(tagsText);
  const bodyErr = bodyError(body);
  const creatingProfile = profileChoice === NEW_PROFILE;
  const newProfile = creatingProfile ? resolveNewProfile(newProfileText) : null;
  const profile = creatingProfile ? newProfile?.profile : profileChoice;
  const edit: NoteEdit = {
    body,
    tags: parsed.tags,
    isTodo,
    isDone,
    profile: profile ?? note.profile,
  };
  const changed = isChanged(note, edit);
  const canSave = changed && !parsed.error && !bodyErr && profile != null && !update.isPending;
  const previewHtml = useMemo(() => (mode === "preview" ? renderMarkdown(body) : ""), [mode, body]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  // After a Write/Preview switch: restore the caret, and move focus into the new pane when the
  // old one had it (it unmounted, so focus fell back to the body).
  const firstMode = useRef(true);
  useEffect(() => {
    if (firstMode.current) {
      firstMode.current = false;
      return;
    }
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (mode === "write") {
      const el = textareaRef.current;
      if (!el) return;
      if (selection.current) el.setSelectionRange(...selection.current);
      if (lost) el.focus();
    } else if (lost) {
      previewRef.current?.focus();
    }
  }, [mode]);

  useEffect(() => {
    if (!changed) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [changed]);

  function save() {
    if (!canSave) return;
    update.mutate(
      { note, edit },
      {
        onSuccess: () => {
          if (edit.profile !== note.profile) toast(`Moved to profile ${edit.profile}`);
          onClose();
        },
      },
    );
  }

  function cancel() {
    if (update.isPending) return;
    if (changed && !window.confirm("Discard your changes to this note?")) return;
    onClose();
  }

  function switchMode(next: "write" | "preview") {
    const el = textareaRef.current;
    if (el) selection.current = [el.selectionStart, el.selectionEnd];
    setMode(next);
  }

  function format(action: FormatAction) {
    const el = textareaRef.current;
    if (!el || mode !== "write") return;
    applyEdit(el, applyFormat(action, el.value, el.selectionStart, el.selectionEnd));
  }

  function onTextKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    const a = actionForKey(e.nativeEvent);
    if (a) {
      e.preventDefault();
      format(a);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const el = e.currentTarget;
      if (el.selectionStart === el.selectionEnd) {
        const r = continueList(el.value, el.selectionStart);
        if (r) {
          e.preventDefault();
          applyEdit(el, r);
        }
      }
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Enter" && mod) {
      e.preventDefault();
      save();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      switchMode(mode === "write" ? "preview" : "write");
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  }

  return (
    <form
      aria-label="Edit note"
      className="flex flex-col gap-4"
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-body`} className="text-sm font-medium">
          Note
        </label>
        <div
          ref={boxRef}
          className={cn(
            "overflow-hidden rounded-md border bg-surface outline-offset-2 outline-focus has-[textarea:focus-visible]:outline-2",
            bodyErr
              ? "border-danger"
              : "border-line-strong hover:border-ink-400 has-[textarea:focus-visible]:border-fg",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2 py-1.5 pr-3 pl-4">
            <Segmented
              label="Editor mode"
              value={mode}
              onChange={switchMode}
              options={[
                { value: "write", label: "Write" },
                { value: "preview", label: "Preview" },
              ]}
            />
            <FormatToolbar disabled={mode === "preview"} narrow={narrow} onAction={format} />
          </div>
          {mode === "write" ? (
            <textarea
              id={`${id}-body`}
              ref={textareaRef}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={onTextKey}
              spellCheck
              aria-invalid={bodyErr !== null}
              aria-describedby={`${id}-body-hint`}
              placeholder="Write a note. Markdown works."
              className="box-border block min-h-60 w-full resize-y border-0 bg-transparent px-4 py-3.5 text-base leading-[1.55] text-fg [field-sizing:content] placeholder:text-faint focus-visible:outline-none"
            />
          ) : (
            <section
              ref={previewRef}
              tabIndex={-1}
              aria-label="Preview"
              className="min-h-60 px-4 py-3.5 focus-visible:outline-none"
            >
              {body.trim() ? (
                <div
                  className="wn-prose"
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized by renderMarkdown (DOMPurify)
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              ) : (
                <p className="m-0 text-muted">Nothing to preview yet.</p>
              )}
            </section>
          )}
        </div>
        <p
          id={`${id}-body-hint`}
          className={cn("m-0 text-sm", bodyErr ? "text-danger" : "text-muted")}
        >
          {bodyErr ?? "Markdown. Ctrl+Enter saves, Escape cancels."}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-tags`} className="text-sm font-medium">
          Tags
        </label>
        <TextInput
          id={`${id}-tags`}
          small
          value={tagsText}
          onChange={(e) => setTagsText(e.target.value)}
          placeholder="work, read-later"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={parsed.error !== null}
          aria-describedby={`${id}-tags-hint`}
        />
        <p
          id={`${id}-tags-hint`}
          className={cn("m-0 text-sm", parsed.error ? "text-danger" : "text-muted")}
        >
          {parsed.error ?? "Separate tags with commas or spaces."}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-profile`} className="text-sm font-medium">
          Profile
        </label>
        <Select
          small
          id={`${id}-profile`}
          value={profileChoice}
          onChange={(e) => setProfileChoice(e.target.value)}
        >
          {profileOptions.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
          <option value={NEW_PROFILE}>New profile…</option>
        </Select>
        {creatingProfile && (
          <TextInput
            small
            aria-label="New profile name"
            value={newProfileText}
            onChange={(e) => setNewProfileText(e.target.value)}
            placeholder="work"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            aria-invalid={newProfile?.error != null}
            aria-describedby={`${id}-profile-hint`}
          />
        )}
        <p
          id={`${id}-profile-hint`}
          className={cn("m-0 text-sm", newProfile?.error ? "text-danger" : "text-muted")}
        >
          {newProfile?.error ??
            (creatingProfile
              ? "Letters, digits, _ and - only. The profile is created when you save."
              : "Saving a different profile moves the note there.")}
        </p>
      </div>

      <div className="flex flex-wrap gap-x-6">
        <Checkbox checked={isTodo} onChange={setIsTodo}>
          To-do
        </Checkbox>
        {isTodo && (
          <Checkbox checked={isDone} onChange={setIsDone}>
            Done
          </Checkbox>
        )}
      </div>

      <div className="flex gap-2">
        <Button type="submit" variant="primary" small disabled={!canSave}>
          {update.isPending ? "Saving..." : "Save"}
        </Button>
        <Button small onClick={cancel} disabled={update.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
