export const HOST_TAG = "website-notes-root";

const SKIP = `script,style,noscript,template,textarea,select,${HOST_TAG}`;

export interface TextIndex {
  text: string;
  nodes: Text[];
  /** starts[i] = offset of nodes[i] in text */
  starts: number[];
  /** reverse lookup */
  lookup: Map<Text, number>;
}

export interface DomPoint {
  node: Node;
  offset: number;
}

/** Concatenate the text of all visible-ish text nodes under root (no separators). */
export function buildTextIndex(root: Node = document.body): TextIndex {
  const nodes: Text[] = [];
  const starts: number[] = [];
  const lookup = new Map<Text, number>();
  const parts: string[] = [];
  let pos = 0;
  if (root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const t = n as Text;
        if (t.data.length === 0) return NodeFilter.FILTER_REJECT;
        const parent = t.parentElement;
        if (parent?.closest(SKIP)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n as Text;
      lookup.set(t, nodes.length);
      nodes.push(t);
      starts.push(pos);
      parts.push(t.data);
      pos += t.data.length;
    }
  }
  return { text: parts.join(""), nodes, starts, lookup };
}

/** Index of the last node whose start is <= offset (binary search); -1 for an empty index. */
function nodeIndexAt(index: TextIndex, offset: number): number {
  let lo = 0;
  let hi = index.nodes.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((index.starts[mid] as number) <= offset) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Map a text offset to a DOM point. `side` decides which node wins on a boundary. */
export function offsetToPoint(
  index: TextIndex,
  offset: number,
  side: "start" | "end" = "start",
): DomPoint | null {
  if (!index.nodes.length) return null;
  const off = Math.max(0, Math.min(offset, index.text.length));
  let i = nodeIndexAt(index, off);
  if (i < 0) i = 0;
  const node = index.nodes[i] as Text;
  let local = off - (index.starts[i] as number);
  if (side === "end" && local === 0 && i > 0) {
    const prev = index.nodes[i - 1] as Text;
    return { node: prev, offset: prev.data.length };
  }
  if (local > node.data.length) {
    // offset in the last node's tail
    local = node.data.length;
  }
  return { node, offset: local };
}

/** First index node that is at or after the DOM boundary (container, offset). */
function firstNodeAtOrAfter(index: TextIndex, container: Node, offset: number): number {
  const child = container.childNodes[offset] ?? null;
  const after = (n: Text): boolean => {
    if (child)
      return (
        child === n ||
        child.contains(n) ||
        !!(child.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)
      );
    return (
      !container.contains(n) &&
      !!(container.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
  };
  let lo = 0;
  let hi = index.nodes.length - 1;
  let ans = index.nodes.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (after(index.nodes[mid] as Text)) {
      ans = mid;
      hi = mid - 1;
    } else lo = mid + 1;
  }
  return ans;
}

/** Map a DOM boundary point to a text offset. */
export function pointToOffset(index: TextIndex, node: Node, offset: number): number {
  if (node.nodeType === Node.TEXT_NODE) {
    const i = index.lookup.get(node as Text);
    if (i !== undefined)
      return (index.starts[i] as number) + Math.min(offset, (node as Text).data.length);
  }
  const i = firstNodeAtOrAfter(index, node, node.nodeType === Node.TEXT_NODE ? 0 : offset);
  if (i >= index.nodes.length) return index.text.length;
  return index.starts[i] as number;
}

export function rangeFromOffsets(index: TextIndex, start: number, end: number): Range | null {
  const a = offsetToPoint(index, start, "start");
  const b = offsetToPoint(index, end, "end");
  if (!a || !b) return null;
  const r = document.createRange();
  try {
    r.setStart(a.node, a.offset);
    r.setEnd(b.node, b.offset);
  } catch {
    return null;
  }
  return r;
}
