import DOMPurify from "dompurify";
import { marked } from "marked";

marked.setOptions({ gfm: true, breaks: true });

type Purifier = typeof DOMPurify;
let purifier: Purifier = DOMPurify;
const hooked = new WeakSet<object>();

/** Use another DOMPurify instance (tests create one bound to a jsdom window). */
export function setMarkdownPurifier(p: Purifier): void {
  purifier = p;
}

function ensureHook(): void {
  if (hooked.has(purifier)) return;
  hooked.add(purifier);
  purifier.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A" && node.hasAttribute("href")) {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Render markdown (GFM, line breaks) to sanitized HTML. Needs a DOM (window).
 * Without DOM support the sanitizer cannot run, so the raw text is HTML-escaped instead (never unsanitized HTML).
 */
export function renderMarkdown(src: string): string {
  if (!purifier.isSupported) return escapeHtml(src);
  ensureHook();
  const html = marked.parse(src, { gfm: true, breaks: true, async: false });
  return purifier.sanitize(html, { USE_PROFILES: { html: true } });
}

/** Strip markdown syntax to plain text (single line, whitespace collapsed). */
function stripMarkdown(src: string): string {
  return src
    .replace(/```[^\n]*\n?/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>+\s?/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/^\s*([-*_])(?:\s*\1){2,}\s*$/gm, "")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=$|[\s).,;:!?])/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export const TITLE_MAX_CHARS = 80;

/** Title of a note: first non-empty body line without markdown, else the page title. */
export function deriveTitle(note: { body: string; pageTitle?: string }): string {
  for (const line of note.body.split(/\r?\n/)) {
    const plain = stripMarkdown(line);
    if (plain) return truncate(plain, TITLE_MAX_CHARS);
  }
  const page = note.pageTitle?.trim();
  return page ? truncate(page, TITLE_MAX_CHARS) : "Untitled note";
}

/** Plain-text snippet of a markdown body, at most `max` characters. */
export function toPlainSnippet(body: string, max = 140): string {
  return truncate(stripMarkdown(body), max);
}
