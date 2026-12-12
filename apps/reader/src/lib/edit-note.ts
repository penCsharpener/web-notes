import { MAX_PROFILE_CHARS, type Note, normalizeProfile } from "@wn/shared";

/** Server limits (apps/api Contracts/NoteValidation.cs). */
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 50;
export const MAX_BODY_LENGTH = 200_000;
const TAG_RX = /^[\p{Ll}\p{Lo}\p{N}_-]+$/u;

export interface NoteEdit {
  body: string;
  tags: string[];
  isTodo: boolean;
  isDone: boolean;
  profile: string;
}

export interface ParsedTags {
  tags: string[];
  /** First problem found, or null when every tag is valid. */
  error: string | null;
}

/** Split comma/space separated input, trim, lowercase, dedupe and validate against the server rule. */
export function parseTags(input: string): ParsedTags {
  const tags: string[] = [];
  let error: string | null = null;
  for (const raw of input.split(/[\s,]+/)) {
    const t = raw.trim().toLowerCase();
    if (!t || tags.includes(t)) continue;
    if (!error && t.length > MAX_TAG_LENGTH)
      error = `Tags can be at most ${MAX_TAG_LENGTH} characters.`;
    else if (!error && !TAG_RX.test(t))
      error = `"${t}" is not a valid tag. Use letters, digits, _ and - only.`;
    tags.push(t);
  }
  if (!error && tags.length > MAX_TAGS) error = `A note can have at most ${MAX_TAGS} tags.`;
  return { tags, error };
}

export function bodyError(body: string): string | null {
  return body.length > MAX_BODY_LENGTH
    ? `The note is too long (max ${MAX_BODY_LENGTH.toLocaleString("en")} characters).`
    : null;
}

export interface ResolvedProfile {
  /** The normalised profile name, or null while the input is empty or invalid. */
  profile: string | null;
  /** Problem to show inline; null when valid or still empty. */
  error: string | null;
}

/** Validate the "New profile" text field: trim, lowercase, spaces to "-", then the server rule. */
export function resolveNewProfile(input: string): ResolvedProfile {
  if (!input.trim()) return { profile: null, error: null };
  const profile = normalizeProfile(input);
  if (profile) return { profile, error: null };
  return {
    profile: null,
    error:
      input.trim().length > MAX_PROFILE_CHARS
        ? `Profile names can be at most ${MAX_PROFILE_CHARS} characters.`
        : `"${input.trim()}" is not a valid profile name. Use letters, digits, _ and - only.`,
  };
}

/** True when the edit changes anything compared to the note. */
export function isChanged(note: Note, edit: NoteEdit): boolean {
  return (
    edit.body !== note.body ||
    edit.profile !== note.profile ||
    edit.isTodo !== note.isTodo ||
    (edit.isTodo && edit.isDone !== note.isDone) ||
    edit.tags.length !== note.tags.length ||
    edit.tags.some((t, i) => t !== note.tags[i])
  );
}

/**
 * The note to push for an edit: new body/tags/profile/todo state, version + 1, updatedAt now
 * (strictly after the previous updatedAt so last-write-wins applies), and this device as the editor.
 * All other fields are kept unchanged.
 */
export function buildEditedNote(
  note: Note,
  edit: NoteEdit,
  deviceId: string,
  now: Date = new Date(),
): Note {
  const prev = Date.parse(note.updatedAt);
  const ts = Number.isFinite(prev) && prev >= now.getTime() ? prev + 1 : now.getTime();
  return {
    ...note,
    body: edit.body,
    tags: parseTags(edit.tags.join(" ")).tags,
    isTodo: edit.isTodo,
    isDone: edit.isTodo && edit.isDone,
    profile: normalizeProfile(edit.profile) ?? note.profile,
    updatedAt: new Date(ts).toISOString(),
    version: note.version + 1,
    deviceId,
  };
}
