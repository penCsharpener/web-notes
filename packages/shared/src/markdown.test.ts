import { describe, expect, test } from "bun:test";
import createDOMPurify from "dompurify";
import { JSDOM } from "jsdom";
import { deriveTitle, renderMarkdown, setMarkdownPurifier, toPlainSnippet } from "./markdown";

// happy-dom's NodeIterator stops after the first removed node, which breaks DOMPurify; use jsdom.
setMarkdownPurifier(createDOMPurify(new JSDOM("").window as unknown as Window & typeof globalThis));

describe("renderMarkdown without DOM support", () => {
  test("falls back to escaped text instead of unsanitized HTML", () => {
    const real = createDOMPurify(new JSDOM("").window as unknown as Window & typeof globalThis);
    const unsupported = { isSupported: false } as unknown as typeof real;
    setMarkdownPurifier(unsupported);
    try {
      const out = renderMarkdown('<img src=x onerror="alert(1)"> **b**');
      expect(out).not.toContain("<img");
      expect(out).toContain("&lt;img");
      expect(out).toContain("&quot;");
    } finally {
      setMarkdownPurifier(real);
    }
  });
});

describe("renderMarkdown", () => {
  test("renders GFM basics", () => {
    const html = renderMarkdown(
      "# Title\n\n**bold** and `code`\n\n| a | b |\n|---|---|\n| 1 | 2 |",
    );
    expect(html).toContain("<h1");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain("<table>");
  });

  test("breaks: true turns newlines into <br>", () => {
    expect(renderMarkdown("a\nb")).toContain("<br>");
  });

  test("task lists render checkboxes", () => {
    const html = renderMarkdown("- [ ] open\n- [x] done");
    expect(html.match(/type="checkbox"/g)?.length).toBe(2);
    expect(html).toContain("checked");
  });

  test("links get target=_blank and rel", () => {
    const html = renderMarkdown("[x](https://example.com)");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  test("sanitizes scripts, handlers and javascript: urls", () => {
    const html = renderMarkdown(
      '<script>alert(1)</script><img src=x onerror="alert(1)">\n\n[j](javascript:alert(1))',
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
  });

  test("empty input", () => {
    expect(renderMarkdown("")).toBe("");
  });
});

describe("deriveTitle", () => {
  test("first non-empty line, markdown stripped", () => {
    expect(deriveTitle({ body: "\n\n## Hello **world**\nmore", pageTitle: "P" })).toBe(
      "Hello world",
    );
    expect(deriveTitle({ body: "- [ ] buy [milk](http://x)", pageTitle: "P" })).toBe("buy milk");
    expect(deriveTitle({ body: "> quoted `code`" })).toBe("quoted code");
  });
  test("falls back to page title then Untitled", () => {
    expect(deriveTitle({ body: "  \n ", pageTitle: " Page " })).toBe("Page");
    expect(deriveTitle({ body: "", pageTitle: "" })).toBe("Untitled note");
    expect(deriveTitle({ body: "" })).toBe("Untitled note");
  });
  test("truncates to 80 chars", () => {
    const t = deriveTitle({ body: "x".repeat(200) });
    expect(t.length).toBe(80);
    expect(t.endsWith("…")).toBe(true);
  });
});

describe("toPlainSnippet", () => {
  test("strips markdown and collapses whitespace", () => {
    expect(toPlainSnippet("# Head\n\n- one\n- **two**\n\n```js\ncode\n```")).toBe(
      "Head one two code",
    );
    expect(toPlainSnippet("![alt](u.png) and [link](http://x) <b>tag</b>")).toBe(
      "alt and link tag",
    );
  });
  test("truncates with ellipsis", () => {
    const s = toPlainSnippet("word ".repeat(100), 20);
    expect(s.length).toBeLessThanOrEqual(20);
    expect(s.endsWith("…")).toBe(true);
  });
  test("default max is 140", () => {
    expect(toPlainSnippet("a".repeat(500)).length).toBe(140);
  });
  test("short text unchanged", () => {
    expect(toPlainSnippet("hello")).toBe("hello");
  });
});
