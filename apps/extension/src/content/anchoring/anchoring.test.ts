import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { TextAnchor } from "@wn/shared";
import { captureAnchor } from "./capture.ts";
import { resolveAnchor } from "./resolve.ts";
import { buildTextIndex, offsetToPoint, pointToOffset, rangeFromOffsets } from "./text-index.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

function setBody(html: string): void {
  document.body.innerHTML = html;
}

function selectText(needle: string, occurrence = 0): Range {
  const idx = buildTextIndex();
  let from = -1;
  let at = -1;
  for (let i = 0; i <= occurrence; i++) {
    at = idx.text.indexOf(needle, from + 1);
    from = at;
  }
  const r = rangeFromOffsets(idx, at, at + needle.length);
  if (!r) throw new Error("no range");
  return r;
}

function anchorFor(needle: string, occurrence = 0): TextAnchor {
  const res = captureAnchor(selectText(needle, occurrence));
  if ("error" in res) throw new Error(res.error);
  return res.anchor;
}

const resolveText = (a: TextAnchor): string | null => {
  const idx = buildTextIndex();
  const s = resolveAnchor(a, idx);
  return s ? idx.text.slice(s.start, s.end) : null;
};

const BASE = `<p>The quick brown fox jumps over the lazy dog.</p><p>Another paragraph about retries and backoff policies.</p>`;

describe("text index", () => {
  test("concatenates text nodes and skips script/style/host", () => {
    setBody(
      `<p>Hello <b>big</b> world</p><script>var x = 1</script><style>p{}</style><website-notes-root>skip</website-notes-root>`,
    );
    expect(buildTextIndex().text).toBe("Hello big world");
  });

  test("offset <-> point round trips", () => {
    setBody("<p>ab<b>cd</b>ef</p>");
    const idx = buildTextIndex();
    const p = offsetToPoint(idx, 3, "start");
    expect(p?.node.textContent).toBe("cd");
    expect(p?.offset).toBe(1);
    expect(pointToOffset(idx, p?.node as Node, p?.offset as number)).toBe(3);
    // boundary: end side prefers previous node
    const e = offsetToPoint(idx, 2, "end");
    expect(e?.node.textContent).toBe("ab");
    expect(e?.offset).toBe(2);
  });

  test("element container boundaries map to the following text", () => {
    setBody("<div><p>one</p><p>two</p></div>");
    const idx = buildTextIndex();
    const div = document.querySelector("div") as Element;
    expect(pointToOffset(idx, div, 1)).toBe(3); // before the second <p>
    expect(pointToOffset(idx, div, 2)).toBe(6); // after everything
  });
});

describe("capture", () => {
  test("captures exact, prefix, suffix, position", () => {
    setBody(BASE);
    const a = anchorFor("brown fox");
    expect(a.quote.exact).toBe("brown fox");
    expect(a.quote.prefix).toBe("The quick ");
    expect(a.quote.suffix.startsWith(" jumps")).toBe(true);
    expect(a.position.end - a.position.start).toBe(9);
    expect(a.v).toBe(1);
  });

  test("trims whitespace and rejects empty or too long selections", () => {
    setBody("<p>  padded  </p>");
    const idx = buildTextIndex();
    const r = rangeFromOffsets(idx, 0, idx.text.length) as Range;
    const res = captureAnchor(r, idx);
    expect("anchor" in res && res.anchor.quote.exact).toBe("padded");
    setBody(`<p>${"x".repeat(2500)}</p>`);
    const idx2 = buildTextIndex();
    const long = captureAnchor(rangeFromOffsets(idx2, 0, 2500) as Range, idx2);
    expect("error" in long && long.error).toContain("2000");
  });
});

describe("resolve", () => {
  test("identical DOM", () => {
    setBody(BASE);
    const a = anchorFor("lazy dog");
    expect(resolveText(a)).toBe("lazy dog");
  });

  test("text wrapped in extra spans", () => {
    setBody(BASE);
    const a = anchorFor("brown fox jumps");
    setBody(
      `<p>The <span>quick</span> <em><span>brown</span> fox</em> jumps over the lazy dog.</p><p>Another paragraph about retries and backoff policies.</p>`,
    );
    expect(resolveText(a)).toBe("brown fox jumps");
  });

  test("duplicate occurrence: prefix and suffix decide", () => {
    setBody("<p>alpha target omega</p><p>beta target gamma</p><p>delta target sigma</p>");
    const a = anchorFor("target", 1);
    // shift positions: add a paragraph in front so position alone would be wrong
    setBody(
      "<p>intro intro intro intro intro intro intro</p><p>alpha target omega</p><p>beta target gamma</p><p>delta target sigma</p>",
    );
    const idx = buildTextIndex();
    const s = resolveAnchor(a, idx);
    expect(s).not.toBeNull();
    expect(idx.text.slice(s?.end, (s?.end ?? 0) + 6)).toBe(" gamma");
  });

  test("whitespace changes", () => {
    setBody("<p>Retry with exponential   backoff and jitter.</p>");
    const a = anchorFor("exponential   backoff");
    setBody("<p>Retry with exponential backoff and jitter.</p>");
    expect(resolveText(a)).toBe("exponential backoff");
    setBody("<p>Retry with exponential\n      backoff and jitter.</p>");
    expect(resolveText(a)).toBe("exponential\n      backoff");
  });

  test("one changed word resolves fuzzily", () => {
    setBody(
      "<p>The service retries failed requests with exponential backoff before giving up.</p>",
    );
    const a = anchorFor("retries failed requests with exponential backoff");
    setBody(
      "<p>The service retries broken requests with exponential backoff before giving up.</p>",
    );
    const txt = resolveText(a);
    expect(txt).not.toBeNull();
    expect(txt).toContain("requests with exponential backoff");
  });

  test("removed text resolves to null", () => {
    setBody(BASE);
    const a = anchorFor("lazy dog");
    setBody("<p>Completely different content about gardening and tomatoes.</p>");
    expect(resolveText(a)).toBeNull();
  });

  test("position stage matches case-insensitively", () => {
    setBody("<p>Hello World of notes</p>");
    const a = anchorFor("Hello World");
    setBody("<p>HELLO WORLD of notes</p>");
    expect(resolveText(a)?.toLowerCase()).toBe("hello world");
  });
});
