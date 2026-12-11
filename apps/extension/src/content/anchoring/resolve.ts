import type { TextAnchor } from "@wn/shared";
import search from "approx-string-match";
import type { TextIndex } from "./text-index.ts";

export interface Span {
  start: number;
  end: number;
}

const CONTEXT = 32;
const MAX_OCCURRENCES = 1000;

function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}
function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

function contextScore(
  text: string,
  start: number,
  end: number,
  prefix: string,
  suffix: string,
): number {
  const ps = commonSuffix(text.slice(Math.max(0, start - CONTEXT), start), prefix);
  const ss = commonPrefix(text.slice(end, end + CONTEXT), suffix);
  return ps + ss;
}

/** Stage 1 (and 2 on normalized text): all occurrences of `exact`, best by context and proximity. */
function findExact(
  text: string,
  exact: string,
  prefix: string,
  suffix: string,
  posStart: number,
): Span | null {
  if (!exact) return null;
  let best: Span | null = null;
  let bestScore = -1;
  let from = 0;
  for (let n = 0; n < MAX_OCCURRENCES; n++) {
    const o = text.indexOf(exact, from);
    if (o === -1) break;
    const end = o + exact.length;
    const pos = 1 - Math.min(1, Math.abs(o - posStart) / Math.max(1, text.length));
    const score = contextScore(text, o, end, prefix, suffix) + 8 * pos;
    if (score > bestScore) {
      bestScore = score;
      best = { start: o, end };
    }
    from = o + 1;
  }
  return best;
}

export interface Normalized {
  text: string;
  /** original start offset for each normalized char */
  starts: number[];
  /** original end offset (exclusive) for each normalized char */
  ends: number[];
}

/** Collapse runs of whitespace into one space, remembering the original offsets. */
export function normalizeWithMap(text: string): Normalized {
  const out: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i] as string)) {
      let j = i;
      while (j < text.length && /\s/.test(text[j] as string)) j++;
      out.push(" ");
      starts.push(i);
      ends.push(j);
      i = j;
    } else {
      out.push(text[i] as string);
      starts.push(i);
      ends.push(i + 1);
      i++;
    }
  }
  return { text: out.join(""), starts, ends };
}

export const normalizeText = (s: string): string => s.replace(/\s+/g, " ");

/** Resolve an anchor against the current text (section 5.3). Returns null when orphaned. */
export function resolveAnchor(anchor: TextAnchor, index: Pick<TextIndex, "text">): Span | null {
  const { text } = index;
  const { exact, prefix, suffix } = anchor.quote;
  const posStart = anchor.position.start;

  // 1. exact
  const s1 = findExact(text, exact, prefix, suffix, posStart);
  if (s1) return s1;

  // 2. whitespace-normalized
  const norm = normalizeWithMap(text);
  const nExact = normalizeText(exact).trim();
  if (nExact) {
    const s2 = findExact(norm.text, nExact, normalizeText(prefix), normalizeText(suffix), posStart);
    if (s2 && s2.end > s2.start) {
      return { start: norm.starts[s2.start] as number, end: norm.ends[s2.end - 1] as number };
    }
  }

  // 3. position
  const { start, end } = anchor.position;
  if (end <= text.length && start < end) {
    const here = normalizeText(text.slice(start, end)).trim().toLowerCase();
    if (here === normalizeText(exact).trim().toLowerCase()) return { start, end };
  }

  // 4. fuzzy
  if (exact.length >= 8 && exact.length <= 512 && text.length <= 3_000_000) {
    const maxErrors = Math.floor(exact.length * 0.15);
    let matches: ReturnType<typeof search> = [];
    try {
      matches = search(text, exact, maxErrors);
    } catch {
      matches = [];
    }
    let best: Span | null = null;
    let bestErr = Number.POSITIVE_INFINITY;
    let bestScore = -1;
    for (const m of matches) {
      const score = contextScore(text, m.start, m.end, prefix, suffix);
      if (m.errors < bestErr || (m.errors === bestErr && score > bestScore)) {
        bestErr = m.errors;
        bestScore = score;
        best = { start: m.start, end: m.end };
      }
    }
    if (best) return best;
  }
  return null;
}
