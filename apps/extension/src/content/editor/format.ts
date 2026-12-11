/** Pure markdown transforms for the toolbar (docs/UI.md 5.3, DESIGN.md 10.4). */

export interface EditResult {
  text: string;
  selStart: number;
  selEnd: number;
}

export type FormatAction =
  | "bold"
  | "italic"
  | "heading"
  | "list"
  | "checklist"
  | "link"
  | "code"
  | "quote";

const URL_RE = /^(https?:\/\/|www\.)\S+$/i;

/** Expand [start,end) to whole lines. Returns line start and line end (exclusive of the newline). */
function lineRange(text: string, start: number, end: number): [number, number] {
  const ls = text.lastIndexOf("\n", start - 1) + 1;
  // a selection ending right after a newline does not include the next line
  const effectiveEnd = end > start && text[end - 1] === "\n" ? end - 1 : end;
  let le = text.indexOf("\n", effectiveEnd);
  if (le === -1) le = text.length;
  return [ls, le];
}

function wrap(text: string, s: number, e: number, mark: string, placeholder: string): EditResult {
  const n = mark.length;
  if (s === e) {
    // wrapped caret? toggle off
    if (text.slice(s - n, s) === mark && text.slice(e, e + n) === mark) {
      return { text: text.slice(0, s - n) + text.slice(e + n), selStart: s - n, selEnd: s - n };
    }
    const ins = mark + placeholder + mark;
    return {
      text: text.slice(0, s) + ins + text.slice(e),
      selStart: s + n,
      selEnd: s + n + placeholder.length,
    };
  }
  const sel = text.slice(s, e);
  // markers inside the selection
  if (sel.length >= 2 * n && sel.startsWith(mark) && sel.endsWith(mark)) {
    const inner = sel.slice(n, sel.length - n);
    return {
      text: text.slice(0, s) + inner + text.slice(e),
      selStart: s,
      selEnd: s + inner.length,
    };
  }
  // markers right outside the selection
  if (text.slice(s - n, s) === mark && text.slice(e, e + n) === mark) {
    return { text: text.slice(0, s - n) + sel + text.slice(e + n), selStart: s - n, selEnd: e - n };
  }
  return {
    text: `${text.slice(0, s)}${mark}${sel}${mark}${text.slice(e)}`,
    selStart: s + n,
    selEnd: e + n,
  };
}

function mapLines(
  text: string,
  s: number,
  e: number,
  fn: (lines: string[]) => string[],
): EditResult {
  const [ls, le] = lineRange(text, s, e);
  const lines = text.slice(ls, le).split("\n");
  const out = fn(lines).join("\n");
  const next = text.slice(0, ls) + out + text.slice(le);
  return { text: next, selStart: ls, selEnd: ls + out.length };
}

const LIST_RE = /^(\s*)[-*+]\s+(?!\[[ xX]\]\s)/;
const CHECK_RE = /^(\s*)[-*+]\s+\[[ xX]\]\s+/;

function toggleList(text: string, s: number, e: number): EditResult {
  return mapLines(text, s, e, (lines) => {
    const nonEmpty = lines.filter((l) => l.trim() !== "");
    const allList = nonEmpty.length > 0 && nonEmpty.every((l) => LIST_RE.test(l));
    return lines.map((l) => {
      if (l.trim() === "") return l;
      if (allList) return l.replace(LIST_RE, "$1");
      if (CHECK_RE.test(l)) return l.replace(CHECK_RE, "$1- ");
      return LIST_RE.test(l) ? l : `- ${l}`;
    });
  });
}

function toggleChecklist(text: string, s: number, e: number): EditResult {
  return mapLines(text, s, e, (lines) => {
    const nonEmpty = lines.filter((l) => l.trim() !== "");
    const allCheck = nonEmpty.length > 0 && nonEmpty.every((l) => CHECK_RE.test(l));
    return lines.map((l) => {
      if (l.trim() === "") return l;
      if (allCheck) return l.replace(CHECK_RE, "$1");
      if (CHECK_RE.test(l)) return l;
      if (LIST_RE.test(l)) return l.replace(LIST_RE, "$1- [ ] ");
      return `- [ ] ${l}`;
    });
  });
}

function toggleQuote(text: string, s: number, e: number): EditResult {
  return mapLines(text, s, e, (lines) => {
    const nonEmpty = lines.filter((l) => l.trim() !== "");
    const all = nonEmpty.length > 0 && nonEmpty.every((l) => /^>\s?/.test(l));
    return lines.map((l) => {
      if (l.trim() === "") return l;
      return all ? l.replace(/^>\s?/, "") : `> ${l}`;
    });
  });
}

/** Cycle the current line: none, "## ", "### ", none. */
function cycleHeading(text: string, s: number, e: number): EditResult {
  const [ls, le] = lineRange(text, s, s);
  const line = text.slice(ls, le);
  let next: string;
  if (/^###\s/.test(line)) next = line.replace(/^###\s+/, "");
  else if (/^##\s/.test(line)) next = line.replace(/^##\s+/, "### ");
  else next = `## ${line.replace(/^#{1,6}\s+/, "")}`;
  const delta = next.length - line.length;
  return {
    text: text.slice(0, ls) + next + text.slice(le),
    selStart: Math.max(ls, s + delta),
    selEnd: Math.max(ls, e + delta),
  };
}

function link(text: string, s: number, e: number): EditResult {
  const sel = text.slice(s, e).trim();
  if (sel && URL_RE.test(sel)) {
    const label = "link text";
    const ins = `[${label}](${sel})`;
    return {
      text: text.slice(0, s) + ins + text.slice(e),
      selStart: s + 1,
      selEnd: s + 1 + label.length,
    };
  }
  const label = text.slice(s, e);
  const ins = `[${label}](https://)`;
  const urlStart = s + label.length + 3;
  return {
    text: text.slice(0, s) + ins + text.slice(e),
    selStart: urlStart,
    selEnd: urlStart + "https://".length,
  };
}

function code(text: string, s: number, e: number): EditResult {
  const sel = text.slice(s, e);
  if (sel.includes("\n")) {
    const fenced = /^```\n[\s\S]*\n```$/.test(sel);
    if (fenced) {
      const inner = sel.slice(4, sel.length - 4);
      return {
        text: text.slice(0, s) + inner + text.slice(e),
        selStart: s,
        selEnd: s + inner.length,
      };
    }
    const ins = `\`\`\`\n${sel}\n\`\`\``;
    return { text: text.slice(0, s) + ins + text.slice(e), selStart: s, selEnd: s + ins.length };
  }
  return wrap(text, s, e, "`", "code");
}

export function applyFormat(
  action: FormatAction,
  text: string,
  selStart: number,
  selEnd: number,
): EditResult {
  const s = Math.min(selStart, selEnd);
  const e = Math.max(selStart, selEnd);
  switch (action) {
    case "bold":
      return wrap(text, s, e, "**", "bold text");
    case "italic":
      return wrap(text, s, e, "_", "italic text");
    case "heading":
      return cycleHeading(text, s, e);
    case "list":
      return toggleList(text, s, e);
    case "checklist":
      return toggleChecklist(text, s, e);
    case "link":
      return link(text, s, e);
    case "code":
      return code(text, s, e);
    case "quote":
      return toggleQuote(text, s, e);
  }
}

/**
 * Enter on a list line: continue the marker (`- `, `- [ ] `, `n. ` incremented); Enter on an empty
 * item removes the marker. Returns null when the line is not a list item (default behaviour).
 */
export function continueList(text: string, caret: number): EditResult | null {
  const ls = text.lastIndexOf("\n", caret - 1) + 1;
  const before = text.slice(ls, caret);
  const m = /^(\s*)(?:([-*+])(\s+\[[ xX]\])?|(\d+)([.)]))\s+(.*)$/.exec(before);
  if (!m) return null;
  const [, indent = "", bullet, check, num, dot, content = ""] = m;
  if (content.trim() === "") {
    // empty item: remove the marker
    return {
      text: text.slice(0, ls) + indent.replace(/\S/g, "") + text.slice(caret),
      selStart: ls + indent.length,
      selEnd: ls + indent.length,
    };
  }
  let marker: string;
  if (num !== undefined) marker = `${indent}${Number(num) + 1}${dot} `;
  else if (check) marker = `${indent}${bullet} [ ] `;
  else marker = `${indent}${bullet} `;
  const ins = `\n${marker}`;
  return {
    text: text.slice(0, caret) + ins + text.slice(caret),
    selStart: caret + ins.length,
    selEnd: caret + ins.length,
  };
}

/** Toggle the n-th task checkbox (`- [ ]` / `- [x]`) in markdown source. */
export function toggleTask(src: string, index: number): string {
  let i = -1;
  return src.replace(
    /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/gm,
    (all, pre: string, mark: string) => {
      i++;
      if (i !== index) return all;
      return `${pre}[${mark === " " ? "x" : " "}]`;
    },
  );
}
