import { ANCHOR_CONTEXT_CHARS, MAX_ANCHOR_EXACT_CHARS, type TextAnchor } from "@wn/shared";
import { buildTextIndex, HOST_TAG, pointToOffset, type TextIndex } from "./text-index.ts";

export type CaptureResult = { anchor: TextAnchor } | { error: string };

export const TOO_LONG = "Selection too long to attach (max 2000 characters)";

export function isInsideHost(node: Node | null): boolean {
  const el =
    node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : (node?.parentElement ?? null);
  if (!el) return false;
  if (el.closest(HOST_TAG)) return true;
  // a node inside the shadow tree reports the host through getRootNode()
  const root = node?.getRootNode?.();
  return !!root && root instanceof ShadowRoot && root.host.tagName.toLowerCase() === HOST_TAG;
}

/** Selection range -> TextAnchor (section 5.2). */
export function captureAnchor(range: Range, index: TextIndex = buildTextIndex()): CaptureResult {
  let start = pointToOffset(index, range.startContainer, range.startOffset);
  let end = pointToOffset(index, range.endContainer, range.endOffset);
  const { text } = index;
  while (start < end && /\s/.test(text[start] as string)) start++;
  while (end > start && /\s/.test(text[end - 1] as string)) end--;
  if (end - start < 1) return { error: "Select some text first." };
  if (end - start > MAX_ANCHOR_EXACT_CHARS) return { error: TOO_LONG };
  return {
    anchor: {
      v: 1,
      quote: {
        exact: text.slice(start, end),
        prefix: text.slice(Math.max(0, start - ANCHOR_CONTEXT_CHARS), start),
        suffix: text.slice(end, end + ANCHOR_CONTEXT_CHARS),
      },
      position: { start, end },
      textLength: text.length,
    },
  };
}
