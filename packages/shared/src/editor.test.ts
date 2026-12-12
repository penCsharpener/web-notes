import { describe, expect, test } from "bun:test";
import { actionForKey, applyFormat, continueList, FORMAT_TOOLS, toggleTask } from "./editor";

const sel = (text: string, a: number, b = a) => ({ text, a, b });

describe("bold / italic", () => {
  test("wraps the selection", () => {
    const r = applyFormat("bold", "hello world", 0, 5);
    expect(r.text).toBe("**hello** world");
    expect(r.text.slice(r.selStart, r.selEnd)).toBe("hello");
  });
  test("toggles off when already wrapped (markers outside)", () => {
    const r = applyFormat("bold", "**hello** world", 2, 7);
    expect(r.text).toBe("hello world");
  });
  test("toggles off when the selection includes the markers", () => {
    expect(applyFormat("bold", "**hello**", 0, 9).text).toBe("hello");
  });
  test("empty selection inserts a placeholder and selects it", () => {
    const r = applyFormat("bold", "ab", 1, 1);
    expect(r.text).toBe("a**bold text**b");
    expect(r.text.slice(r.selStart, r.selEnd)).toBe("bold text");
    const i = applyFormat("italic", "", 0, 0);
    expect(i.text).toBe("_italic text_");
  });
  test("italic uses underscores", () => {
    expect(applyFormat("italic", "x", 0, 1).text).toBe("_x_");
  });
});

describe("heading", () => {
  test("cycles none -> ## -> ### -> none", () => {
    let t = "Title";
    t = applyFormat("heading", t, 2, 2).text;
    expect(t).toBe("## Title");
    t = applyFormat("heading", t, 3, 3).text;
    expect(t).toBe("### Title");
    t = applyFormat("heading", t, 3, 3).text;
    expect(t).toBe("Title");
  });
  test("only affects the current line", () => {
    expect(applyFormat("heading", "a\nb\nc", 2, 2).text).toBe("a\n## b\nc");
  });
});

describe("lists, checklist, quote", () => {
  test("list toggles on every selected line", () => {
    const on = applyFormat("list", "a\nb\nc", 0, 5);
    expect(on.text).toBe("- a\n- b\n- c");
    expect(applyFormat("list", on.text, on.selStart, on.selEnd).text).toBe("a\nb\nc");
  });
  test("checklist converts bullet lines and toggles off", () => {
    expect(applyFormat("checklist", "- a\nb", 0, 5).text).toBe("- [ ] a\n- [ ] b");
    expect(applyFormat("checklist", "- [ ] a\n- [x] b", 0, 15).text).toBe("a\nb");
  });
  test("list converts checklist lines to plain bullets", () => {
    expect(applyFormat("list", "- [ ] a", 0, 7).text).toBe("- a");
  });
  test("quote toggles", () => {
    const q = applyFormat("quote", "a\nb", 0, 3);
    expect(q.text).toBe("> a\n> b");
    expect(applyFormat("quote", q.text, 0, q.text.length).text).toBe("a\nb");
  });
  test("skips blank lines", () => {
    expect(applyFormat("list", "a\n\nb", 0, 4).text).toBe("- a\n\n- b");
  });
});

describe("link and code", () => {
  test("URL selection becomes the target and selects the label", () => {
    const r = applyFormat("link", "see https://x.dev now", 4, 17);
    expect(r.text).toBe("see [link text](https://x.dev) now");
    expect(r.text.slice(r.selStart, r.selEnd)).toBe("link text");
  });
  test("plain selection becomes the label and selects https://", () => {
    const r = applyFormat("link", "docs", 0, 4);
    expect(r.text).toBe("[docs](https://)");
    expect(r.text.slice(r.selStart, r.selEnd)).toBe("https://");
  });
  test("inline code wraps, multi-line fences", () => {
    expect(applyFormat("code", "x = 1", 0, 5).text).toBe("`x = 1`");
    expect(applyFormat("code", "a\nb", 0, 3).text).toBe("```\na\nb\n```");
  });
});

describe("Enter continues lists", () => {
  test("bullet", () => {
    const r = continueList("- one", 5);
    expect(r?.text).toBe("- one\n- ");
    expect(r?.selStart).toBe(8);
  });
  test("checklist continues unchecked", () => {
    expect(continueList("- [x] done", 10)?.text).toBe("- [x] done\n- [ ] ");
  });
  test("numbered increments", () => {
    expect(continueList("1. a", 4)?.text).toBe("1. a\n2. ");
  });
  test("empty item removes the marker", () => {
    expect(continueList("- one\n- ", 8)?.text).toBe("- one\n");
  });
  test("non-list lines return null", () => {
    expect(continueList("plain", 5)).toBeNull();
  });
});

describe("toggleTask", () => {
  test("toggles the n-th checkbox in the source", () => {
    const src = "- [ ] a\n- [x] b\n- [ ] c";
    expect(toggleTask(src, 0)).toBe("- [x] a\n- [x] b\n- [ ] c");
    expect(toggleTask(src, 1)).toBe("- [ ] a\n- [ ] b\n- [ ] c");
    expect(toggleTask(src, 2)).toBe("- [ ] a\n- [x] b\n- [x] c");
  });
});
describe("toolbar metadata and shortcuts", () => {
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const key = (key: string, code: string, mods: { shift?: boolean; alt?: boolean } = {}) => ({
    key,
    code,
    ctrlKey: !isMac,
    metaKey: isMac,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
  });

  test("tools are in toolbar order, optional ones last", () => {
    expect(FORMAT_TOOLS.map((t) => t.action)).toEqual([
      "bold",
      "italic",
      "heading",
      "list",
      "checklist",
      "link",
      "code",
      "quote",
    ]);
    expect(FORMAT_TOOLS.filter((t) => t.optional).map((t) => t.action)).toEqual([
      "link",
      "code",
      "quote",
    ]);
  });

  test("every tool's shortcut maps back to its action", () => {
    expect(actionForKey(key("b", "KeyB"))).toBe("bold");
    expect(actionForKey(key("i", "KeyI"))).toBe("italic");
    expect(actionForKey(key("©", "Digit2", { alt: true }))).toBe("heading");
    expect(actionForKey(key("*", "Digit8", { shift: true }))).toBe("list");
    expect(actionForKey(key("(", "Digit9", { shift: true }))).toBe("checklist");
    expect(actionForKey(key("k", "KeyK"))).toBe("link");
    expect(actionForKey(key("e", "KeyE"))).toBe("code");
    expect(actionForKey(key(">", "Period", { shift: true }))).toBe("quote");
  });

  test("ignores keys without the modifier and unrelated combos", () => {
    expect(actionForKey({ ...key("b", "KeyB"), ctrlKey: false, metaKey: false })).toBeNull();
    expect(actionForKey(key("Enter", "Enter"))).toBeNull();
    expect(actionForKey(key("P", "KeyP", { shift: true }))).toBeNull();
    expect(actionForKey(key("B", "KeyB", { shift: true }))).toBeNull();
  });
});
void sel;
