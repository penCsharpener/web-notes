# Website Notes: UI specification

Scope: the browser extension UI (injected into arbitrary pages inside a Shadow DOM) and the Notes Reader web app. Both share one token set, one icon set (lucide-react) and one component vocabulary. Architecture lives in `docs/DESIGN.md`; this file only covers what users see and touch.

Mockups: `design/mockups/extension.html`, `design/mockups/reader.html`.

---

## 1. Design direction

**A sticky note on a drafting table.** The only saturated color in the system is the note yellow the product is known by (the floating button, the primary action, the text highlight). Everything else is cool graphite ink on crisp white, or crisp white on deep ink in dark mode. No beige, no cream paper texture, no gradients.

Why this works on top of arbitrary websites:

- Extension surfaces are opaque, have a 1px hairline ring **and** a two-layer shadow, so they separate from both white and black pages.
- The yellow button reads as "my thing" on almost any page, because yellow is rare as a large solid UI fill on the web, and its ink-colored icon keeps contrast on dark pages too.
- Cool neutrals (slight blue cast) never look dirty next to the yellow, which warm grays do.

Character: quiet, tool-like, dense but calm. Typography carries hierarchy through weight and color, not size jumps. Motion is brisk and functional (open, close, follow the pointer), never decorative.

### Key decisions

| Topic                  | Decision                                                                                                                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extension font         | System UI stack. No font loading inside host pages (page CSP can block it, `@font-face` does not work from inside a shadow root, and it costs paint time on every site).                  |
| Reader font            | **Instrument Sans** (self-hosted via `@fontsource-variable/instrument-sans`, weights 400 to 700) with the same system stack as fallback, so the two apps have near-identical metrics.     |
| Monospace              | System mono stack (`ui-monospace`), used only for keys/URLs, the GUID and markdown code. No web mono font.                                                                                |
| Extension theme        | Follows `prefers-color-scheme` by default; Settings offers System / Light / Dark. It does **not** try to detect the host page's colors (unreliable, and the yellow button works on both). |
| Reader theme           | Same three-way choice, stored in `localStorage` (`wn.theme`), default System.                                                                                                             |
| Editor placement       | Floating card anchored to the button for page/domain notes; same card anchored to the selection for text notes; bottom sheet under 480px viewport width. Details in 5.3.                  |
| Lists/sheets           | All-notes and Settings open as a floating right-hand sheet inside the page (one sheet at a time).                                                                                         |
| Text highlight         | CSS Custom Highlight API (`::highlight()`), so the host DOM is never mutated. Inline icon is rendered in the extension overlay.                                                           |
| Sizes in the extension | **px, not rem.** Host pages set `html { font-size: 62.5% }` and similar; rem inside a shadow root resolves against the host document root.                                                |

---

## 2. Design tokens

### 2.1 Raw palette and Tailwind v4 `@theme`

Put this in a shared file, `packages/ui/tokens.css` (or equivalent), imported by both apps. The extension build additionally imports `extension-overrides.css` (2.4).

```css
@import "tailwindcss";

@theme {
  /* Fonts */
  --font-sans:
    "Instrument Sans Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto,
    "Helvetica Neue", Arial, "Noto Sans", sans-serif, "Apple Color Emoji", "Segoe UI Emoji";
  --font-mono:
    ui-monospace, "SF Mono", "Cascadia Mono", "Segoe UI Mono", Menlo, Consolas, "Liberation Mono",
    monospace;

  /* Note yellow (brand / accent) */
  --color-note-100: #fff6cc;
  --color-note-200: #ffeb99;
  --color-note-300: #ffdf66;
  --color-note-400: #ffd43b; /* the button, primary fill */
  --color-note-500: #f2c200; /* primary hover */
  --color-note-600: #d9a900; /* primary pressed, highlight underline */
  --color-note-700: #9c7300;
  --color-note-800: #7a5600; /* accent text/links on light surfaces (6.6:1 on white) */
  --color-note-900: #2a2100; /* ink on yellow (13:1 on note-400) */

  /* Ink (cool neutral) */
  --color-ink-0: #ffffff;
  --color-ink-25: #fafbfc;
  --color-ink-50: #f4f5f7;
  --color-ink-100: #e9ebef;
  --color-ink-200: #d5d9e0;
  --color-ink-300: #b4bac5;
  --color-ink-400: #8a919e;
  --color-ink-500: #646b78; /* muted text on white, 5.4:1 */
  --color-ink-600: #4a505b;
  --color-ink-700: #343842;
  --color-ink-800: #22252c;
  --color-ink-900: #171a20;
  --color-ink-950: #0f1115;

  /* Status (only for real state) */
  --color-red-600: #c4321f;
  --color-red-300: #ff8a75;
  --color-green-700: #1e7b4f;
  --color-green-300: #5fd49a;

  /* Type scale: 3 body steps + 1 display (reader note title / GUID screen h1) */
  --text-sm: 13px;
  --text-sm--line-height: 18px;
  --text-base: 14px;
  --text-base--line-height: 21px; /* extension body */
  --text-lg: 16px;
  --text-lg--line-height: 22px; /* extension panel titles */
  --text-display: 26px;
  --text-display--line-height: 32px;
  --text-display--letter-spacing: -0.02em;

  /* Radii */
  --radius-sm: 6px; /* icon buttons, inputs inside toolbars, checkboxes */
  --radius-md: 8px; /* inputs, buttons, segmented controls */
  --radius-lg: 14px; /* cards, sheets, popovers */
  --radius-full: 9999px;

  /* Motion */
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
  --duration-fast: 140ms; /* hover, press, tooltip */
  --duration-base: 180ms; /* ring open, popovers */
  --duration-slow: 240ms; /* sheets, edge snap */

  /* Spacing: 4px grid */
  --spacing: 4px;
}

/* Semantic tokens, exposed as utilities: bg-surface, text-muted, border-line ... */
@theme inline {
  --color-canvas: var(--wn-canvas);
  --color-surface: var(--wn-surface);
  --color-surface-2: var(--wn-surface-2);
  --color-surface-hover: var(--wn-surface-hover);
  --color-line: var(--wn-line);
  --color-line-strong: var(--wn-line-strong);
  --color-fg: var(--wn-fg);
  --color-muted: var(--wn-muted);
  --color-faint: var(--wn-faint);
  --color-accent: var(--wn-accent);
  --color-accent-hover: var(--wn-accent-hover);
  --color-accent-pressed: var(--wn-accent-pressed);
  --color-on-accent: var(--wn-on-accent);
  --color-accent-fg: var(--wn-accent-fg);
  --color-accent-soft: var(--wn-accent-soft);
  --color-focus: var(--wn-focus);
  --color-danger: var(--wn-danger);
  --color-success: var(--wn-success);
  --shadow-float: var(--wn-shadow-float);
  --shadow-pop: var(--wn-shadow-pop);
  --shadow-button: var(--wn-shadow-button);
}
```

The reader overrides `--text-base` to 15px / 23px and `--text-lg` to 18px / 24px (more reading comfort, still 3 body steps).

### 2.2 Semantic variables (light / dark)

Selector: `:root` in the reader, `:host` in the extension. `[data-theme="dark"]` is set by the theme setting; `System` means the media query decides.

```css
:root,
:host {
  color-scheme: light;
  --wn-canvas: #f4f5f7; /* reader app background */
  --wn-surface: #ffffff; /* cards, sheets, editor */
  --wn-surface-2: #f4f5f7; /* toolbar strips, input fills, list hover base */
  --wn-surface-hover: #e9ebef;
  --wn-line: #e3e6eb; /* dividers, hairlines */
  --wn-line-strong: #c9ced6; /* input borders */
  --wn-fg: #171a20;
  --wn-muted: #646b78;
  --wn-faint: #8a919e; /* placeholders, disabled text (not for essential copy) */
  --wn-accent: #ffd43b;
  --wn-accent-hover: #f2c200;
  --wn-accent-pressed: #d9a900;
  --wn-on-accent: #2a2100;
  --wn-accent-fg: #7a5600; /* links, active tab text, selected list marker */
  --wn-accent-soft: #fff6cc; /* selected list row, quote background */
  --wn-focus: #171a20; /* focus ring color */
  --wn-danger: #c4321f;
  --wn-success: #1e7b4f;
  --wn-highlight-bg: rgb(255 212 59 / 0.42);
  --wn-highlight-line: #d9a900;
  --wn-shadow-float:
    0 0 0 1px rgb(15 17 21 / 0.08), 0 4px 10px -4px rgb(15 17 21 / 0.18),
    0 18px 40px -12px rgb(15 17 21 / 0.32);
  --wn-shadow-pop: 0 0 0 1px rgb(15 17 21 / 0.08), 0 8px 20px -8px rgb(15 17 21 / 0.28);
  --wn-shadow-button:
    0 0 0 1px rgb(42 33 0 / 0.18), 0 2px 4px rgb(15 17 21 / 0.18),
    0 8px 18px -6px rgb(15 17 21 / 0.35);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]),
  :host(:not([data-theme="light"])) {
    /* dark values below */
  }
}
:root[data-theme="dark"],
:host([data-theme="dark"]) {
  color-scheme: dark;
  --wn-canvas: #0f1115;
  --wn-surface: #171a20;
  --wn-surface-2: #1e2128;
  --wn-surface-hover: #272b33;
  --wn-line: #2a2e37;
  --wn-line-strong: #3a3f4a;
  --wn-fg: #eef0f3;
  --wn-muted: #a2a9b5; /* 7.4:1 on surface */
  --wn-faint: #7a818d;
  --wn-accent: #ffd43b;
  --wn-accent-hover: #ffdf66;
  --wn-accent-pressed: #f2c200;
  --wn-on-accent: #2a2100;
  --wn-accent-fg: #ffd43b;
  --wn-accent-soft: rgb(255 212 59 / 0.12);
  --wn-focus: #ffd43b;
  --wn-danger: #ff8a75;
  --wn-success: #5fd49a;
  --wn-highlight-bg: rgb(255 212 59 / 0.32);
  --wn-highlight-line: #ffd43b;
  --wn-shadow-float:
    0 0 0 1px rgb(255 255 255 / 0.08), 0 4px 10px -4px rgb(0 0 0 / 0.5),
    0 18px 40px -12px rgb(0 0 0 / 0.7);
  --wn-shadow-pop: 0 0 0 1px rgb(255 255 255 / 0.08), 0 8px 20px -8px rgb(0 0 0 / 0.6);
  --wn-shadow-button:
    0 0 0 1px rgb(42 33 0 / 0.35), 0 2px 4px rgb(0 0 0 / 0.4), 0 8px 18px -6px rgb(0 0 0 / 0.6);
}
```

(Write the dark block once and apply it to both selectors; the empty media block above is only a placeholder for where it goes.)

The yellow button and the page highlight are **not** theme-dependent in hue; only the highlight opacity changes.

### 2.3 Typography

| Token          | Size / line              | Use                                                                     |
| -------------- | ------------------------ | ----------------------------------------------------------------------- |
| `text-sm`      | 13 / 18                  | metadata, helper text, tooltips, list excerpts, badge count, timestamps |
| `text-base`    | 14 / 21 (reader 15 / 23) | body, inputs, buttons, list titles, markdown body                       |
| `text-lg`      | 16 / 22 (reader 18 / 24) | panel and section titles (weight 600)                                   |
| `text-display` | 26 / 32, -0.02em         | reader only: note title in reading pane, GUID screen h1                 |

Rules:

- Nothing below 13px anywhere, including the count badge.
- Hierarchy inside a size comes from weight (400 body, 500 controls, 600 titles and list titles) and color (`fg`, `muted`).
- Sentence case everywhere ("All notes", "Test connection"). No all-caps labels, no letter-spaced kickers.
- Counts, dates and times use `font-variant-numeric: tabular-nums`.
- Markdown headings inside a note body render as `text-base`/600 (h1, h2) and `text-base`/600 `muted` (h3+). A note is a small document; it does not get its own type scale.
- Monospace (`font-mono`, `text-sm`) only for: key input, URL lines in lists, GUID, inline code and code blocks.

### 2.4 Extension-specific overrides (Shadow DOM)

```css
/* extension-overrides.css, loaded into the shadow root */
:host {
  all: initial; /* stop host inheritance (font, color, line-height, letter-spacing) */
  position: fixed;
  inset: 0;
  pointer-events: none; /* children opt back in with pointer-events: auto */
  z-index: 2147483647;
  font-family:
    ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial,
    "Noto Sans", sans-serif; /* no Instrument Sans here */
  font-size: 14px;
  line-height: 21px;
  color: var(--wn-fg);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
```

Implementation notes for the coder:

1. Tailwind v4 registers some internal variables with `@property` (shadows, rings, transforms). `@property` is ignored inside shadow roots, so those utilities silently break. Fix: inject the generated `@property` rules once into `document.head` (they are global and harmless), or declare fallback initial values for `--tw-shadow`, `--tw-ring-shadow`, `--tw-inset-shadow`, `--tw-ring-offset-shadow`, `--tw-translate-*`, `--tw-scale-*`, `--tw-rotate-*` on `:host`.
2. Override all rem-based theme values to px (font sizes above are px already; `--spacing: 4px`).
3. The `@theme` font stack lists Instrument Sans first; the extension's `:host` rule replaces it. Never ship the font file in the extension.

### 2.5 Spacing

4px grid. Common values: 4 (icon gap), 8 (control inner gap, list row vertical padding), 12 (control horizontal padding, panel inner gutters on dense rows), 16 (panel padding, section gap), 24 (reader pane padding, section separation), 32 (reader reading pane top padding).

### 2.6 Radii

`sm` 6px icon buttons / checkboxes, `md` 8px inputs / buttons / segmented controls, `lg` 14px cards / sheets / popovers, `full` button, badge, switch, inline anchor icon.

### 2.7 Shadows

`shadow-float` sheets, editor card, ring segments group. `shadow-pop` tooltips, hover preview, menus. `shadow-button` the floating button (deeper while dragging: add `0 16px 32px -8px rgb(15 17 21 / 0.45)`).

### 2.8 Z-index

The shadow host is `position: fixed; inset: 0; z-index: 2147483647` (max int). Inside the shadow root, layers are relative:

| Layer                          | z-index |
| ------------------------------ | ------- |
| Inline anchor icons            | 10      |
| Ring segments                  | 20      |
| Floating button + badge        | 30      |
| Sheets (All notes, Settings)   | 40      |
| Editor card / popover          | 50      |
| Hover preview, tooltips, menus | 60      |
| Toasts                         | 70      |

If a host page also uses max int (rare), our host is appended last to `document.documentElement` (not `body`), which wins ties. Re-append if another element is later appended after it (MutationObserver on `documentElement` children, throttled).

Reader: header 10, mobile filter sheet 40, menus 60, toasts 70.

### 2.9 Motion

| Token                         | Value                                                      | Use                                             |
| ----------------------------- | ---------------------------------------------------------- | ----------------------------------------------- |
| `--duration-fast`             | 140ms                                                      | hover/press color, tooltip fade, icon swaps     |
| `--duration-base`             | 180ms                                                      | ring open, popover/editor open, segmented thumb |
| `--duration-slow`             | 240ms                                                      | sheet slide, edge snap, bottom sheet            |
| `--ease-out`                  | `cubic-bezier(0.22, 1, 0.36, 1)`                           | all enter and settle motion                     |
| close                         | same easing, 0.75x the open duration                       | exits are faster than entrances                 |
| Ring hover-open delay         | 280ms                                                      |                                                 |
| Ring close delay              | 400ms after pointer leaves the hit region                  |                                                 |
| Tooltip delay                 | 500ms (0ms if another tooltip was shown in the last 800ms) |                                                 |
| Highlight hover preview delay | 350ms in, 250ms out                                        |                                                 |
| Drag threshold                | 5px or 1 pointer move after 250ms press                    |                                                 |

Rules: animate only `transform`, `opacity`, `clip-path` (and `background-color`/`color`/`border-color`/`box-shadow` for hover states). Never `transition: all`. No idle loops (the button never pulses). Under `prefers-reduced-motion: reduce`, replace all movement with 100ms opacity fades and snap positions instantly.

### 2.10 Iconography

lucide-react, `size={18}` and `strokeWidth={1.75}` by default; 16 inside dense toolbars and list meta; 22 on the floating button and ring segments (`strokeWidth={2}`). Icons inherit `currentColor`. Every icon-only control has an `aria-label` and a tooltip.

| Purpose                                   | lucide name                                             |
| ----------------------------------------- | ------------------------------------------------------- |
| Floating button, inline anchor, page note | `StickyNote`                                            |
| Ring: all notes                           | `NotebookText`                                          |
| Ring: add domain note                     | `Globe`                                                 |
| Ring: settings                            | `Settings2`                                             |
| Close                                     | `X`                                                     |
| Bold / Italic / Heading                   | `Bold` / `Italic` / `Heading`                           |
| Bullet list / Checklist                   | `List` / `ListChecks`                                   |
| Link / Inline code / Quote                | `Link` / `Code` / `TextQuote`                           |
| To-do                                     | `SquareCheck` (on) / `Square` (off, in lists only)      |
| Reminder                                  | `Bell` (set), `BellRing` (due)                          |
| Expiry                                    | `Hourglass`                                             |
| Delete                                    | `Trash2`                                                |
| Search                                    | `Search`                                                |
| Filters (mobile)                          | `SlidersHorizontal`                                     |
| Copy                                      | `Copy`, then `Check` for 1.5s                           |
| Sync now                                  | `RefreshCw` (rotates only while a request is in flight) |
| Orphaned anchor                           | `Unlink`                                                |
| Warning                                   | `TriangleAlert`                                         |
| Open page                                 | `ExternalLink`                                          |
| Key / GUID                                | `KeyRound`                                              |
| Back (mobile reader)                      | `ChevronLeft`                                           |
| Select chevrons                           | `ChevronDown`                                           |

---

## 3. Shared controls

All controls: 32px tall in the extension, 36px in the reader. Focus: `outline: 2px solid var(--wn-focus); outline-offset: 2px` on `:focus-visible` only. Disabled: `opacity: 0.45; cursor: not-allowed`, no hover change.

| Control           | Spec                                                                                                                                                                                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary button    | `bg-accent text-on-accent`, 500 weight, `radius-md`, px 12. Hover `accent-hover`, active `accent-pressed`. One per surface.                                                                                                                        |
| Secondary button  | `bg-surface-2 text-fg` with 1px `line-strong` border. Hover `surface-hover`.                                                                                                                                                                       |
| Ghost button      | transparent, `text-fg`; hover `surface-2`. Danger variant uses `text-danger`.                                                                                                                                                                      |
| Icon button       | 32x32 (toolbar: 28x28), `radius-sm`, `text-muted`; hover `surface-2` + `text-fg`; pressed/active state (e.g. Bold while caret is in bold) `bg-accent-soft text-accent-fg`.                                                                         |
| Text input        | `bg-surface` 1px `line-strong`, `radius-md`, px 10. Hover border `ink-400`. Focus: border `fg` plus focus outline. Invalid: border `danger`, helper text in `danger` below with `TriangleAlert` 16.                                                |
| Select            | Native `<select>` styled like the input with `ChevronDown` 16 at right 10px. Native is used on purpose (keyboard, a11y, no portal issues in shadow DOM).                                                                                           |
| Segmented control | `role="radiogroup"`; track `bg-surface-2` 1px `line`, `radius-md`, padding 2; segments 28px tall, `text-sm`/500 `muted`; selected segment `bg-surface` + `shadow-pop` + `text-fg`. Thumb slides with `--duration-base`. Arrow keys move selection. |
| Switch            | 32x18 track, `radius-full`; off `ink-300` (dark: `ink-600`), on `accent` with `on-accent` knob border. Label to the left, whole row clickable. `role="switch"`.                                                                                    |
| Checkbox          | 16x16 `radius-sm`, checked fill `accent`, check icon `on-accent`. Used for combinable filters.                                                                                                                                                     |
| Tooltip           | `bg-ink-900 text-ink-0` (dark theme: `bg-ink-100 text-ink-950`), `text-sm`, px 8 py 4, `radius-sm`, `shadow-pop`, max-width 240. Shortcut hints after a 8px gap in `ink-300`.                                                                      |
| Toast             | Bottom-left of viewport (extension: opposite horizontal side of the button), `bg-ink-900 text-ink-0`, `text-sm`, 40px tall, auto-hide 4s, optional single action ("Undo"). `role="status"`.                                                        |

---

## 4. Copy conventions

Plain, short, second person, sentence case, no exclamation marks, no em-dashes. Buttons are verbs ("Save note", "Copy ID"). Errors say what happened and what to do.

---

## 5. Extension components

### 5.1 Floating notes button

**Anatomy**: 52x52 circle, `bg-note-400`, `shadow-button`, `StickyNote` 22 in `note-900`. Count badge at top-right.

**Default position**: bottom-right, 24px from the right and bottom viewport edges.

**States**

| State               | Visual                                                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Default             | as above                                                                                                                     |
| Hover               | `bg-note-500`, `transform: scale(1.04)` (fast)                                                                               |
| Pressed             | `bg-note-600`, `scale(0.97)`                                                                                                 |
| Dragging            | `scale(1.06)`, drag shadow, `cursor: grabbing`, ring closed, tooltip hidden                                                  |
| Focus-visible       | 2px `ink-950` outline + 2px white outer gap (`box-shadow: 0 0 0 2px #fff, 0 0 0 4px #0f1115`), works on light and dark pages |
| Has page note       | no change to the button; the badge carries the information                                                                   |
| Hidden on this site | not rendered at all; still reachable from the toolbar action popup                                                           |
| Sync error          | 8px `danger` dot at bottom-right (in addition to badge), tooltip line "Sync failed. Open settings for details."              |

**Count badge**: min-width 20px, height 20px, `radius-full`, `bg-ink-950 text-ink-0`, `text-sm`/600 tabular-nums, px 6, 2px border `#ffffff` so it separates on dark pages. Position: top -4px, right -4px. Shows the number of notes whose key matches the current URL (any match mode, including domain notes). Hidden at 0. "99+" above 99. `aria-hidden`, the count is part of the button label instead.

**Label**: `aria-label="Website Notes, 3 notes on this page"` (or "no notes on this page"). Tooltip (after hover delay, only when ring is not open): "Notes for this page".

**Primary action (click / Enter / Space)**:

- 0 matching notes: open the editor with a new note keyed to the full URL (match mode Exact URL).
- 1 matching note: open it in the editor.
- 2+ matching notes: open the All notes sheet with scope "This page".

**Drag**

- `pointerdown` captures the pointer. It becomes a drag when the pointer moves more than 5px from the start. Otherwise `pointerup` is a click. A press longer than 450ms without movement on touch opens the ring instead (long-press).
- While dragging, the button center follows the pointer, clamped so the button stays fully inside the viewport with a 12px margin.
- On release: if the button center is within 48px of the left or right viewport edge, it snaps to that edge (12px inset) using `--duration-slow` `--ease-out`. No vertical snap. Edge snap can be disabled in Settings ("Snap to edges", default on).
- Persist `{ edge: "left" | "right" | null, xRatio, yRatio }` where ratios are the button center relative to viewport width/height, in `chrome.storage.local` under `ui.buttonPosition`. Global, not per site. On `resize`, recompute from ratios and re-clamp.
- Keyboard move: with the button focused, `Alt + Arrow` moves it 16px (`Alt + Shift + Arrow` 64px). Announce "Button moved" via the live region once after 600ms of no movement.
- Click suppression: after a drag, swallow the following `click` event.

**Hide when**: page is fullscreen (`document.fullscreenElement`), page is printing (`@media print { :host { display: none } }`), or the site is in the hidden list.

### 5.2 Ring (radial menu)

A 3-segment arc around the button. A fan (144 degrees) rather than a full 360 degree donut: it always fits on screen, even in a corner, and the three targets stay in the same relative order everywhere.

**Geometry** (all relative to the button center):

| Property             | Value                                                                                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| Button radius        | 26px                                                                                                           |
| Inner radius         | 34px (8px gap to the button)                                                                                   |
| Outer radius         | 78px (segment thickness 44px, meets the 44px target minimum)                                                   |
| Segment sweep        | 44 degrees each                                                                                                |
| Gap between segments | 6 degrees                                                                                                      |
| Total sweep          | 144 degrees                                                                                                    |
| Icon position        | on the mid radius (56px), at the segment's center angle                                                        |
| Corner rounding      | 4px (draw path with a same-color 4px round-join stroke, inset the sweep by 1.5 degrees per side to compensate) |
| SVG viewBox          | 172 x 172, centered on the button                                                                              |

**Orientation**: the fan's center angle points from the button center toward the viewport center, rounded to the nearest 15 degrees. Bottom-right button: fan opens up-left (225 degrees in screen coordinates). Right edge, vertically centered: opens left (180). Top-left corner: opens down-right (45). With a 12px edge margin, a 144 degree fan pointed diagonally from a corner stays fully on screen (verified: worst-case overshoot past the edge axis is 18 degrees, i.e. 24px of a 38px margin).

**Segments, in clockwise screen order** (the order is fixed; only the rotation changes):

| #          | Icon           | Label (tooltip + aria-label) | Action                                                                                      |
| ---------- | -------------- | ---------------------------- | ------------------------------------------------------------------------------------------- |
| 1          | `Globe`        | Add note for this domain     | Opens editor with a new note, key = hostname (e.g. `docs.fetchline.dev`), match mode Domain |
| 2 (center) | `NotebookText` | All my notes                 | Opens All notes sheet, scope "This page" if the page has notes, otherwise "All"             |
| 3          | `Settings2`    | Settings                     | Opens Settings sheet                                                                        |

If the domain already has a domain-mode note, segment 1's label is "Open note for this domain" and it opens that note.

**Segment visuals**

| State                  | Fill                                                                                         | Icon       |
| ---------------------- | -------------------------------------------------------------------------------------------- | ---------- |
| Default                | `surface` with 1px `line` stroke; whole group has `shadow-float` (SVG `filter: drop-shadow`) | `muted`    |
| Hover / keyboard focus | `note-400`                                                                                   | `note-900` |
| Pressed                | `note-500`                                                                                   | `note-900` |
| Focus-visible          | as hover, plus 2px `focus` stroke on the segment path                                        |            |

**Tooltip**: placed outside the outer radius along the segment's center angle (8px beyond the outer edge), text `text-sm`, appears immediately on segment hover (the ring hover delay already happened).

**Reveal and dismissal**

- Desktop (`(hover: hover) and (pointer: fine)`): pointer enters the button and rests for 280ms, ring opens. Moving the pointer onto the ring keeps it open. The hit region is the union of the button circle and the annulus (radius 0 to 78). Leaving it for 400ms closes the ring. Starting a drag closes it immediately and cancels the open timer.
- Touch: long-press 450ms opens; tap outside closes.
- Right-click on the button toggles the ring (the native context menu is suppressed only on the button).
- Keyboard: with the button focused, `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight` or `Shift+F10` open the ring and focus segment 2. Arrow keys cycle segments (Right/Down = clockwise). `Enter`/`Space` activates. `Esc` or `Tab` closes and returns focus to the button.
- Clicking a segment closes the ring and opens its target.

**Animation**: open: each segment from `opacity: 0; transform: scale(0.6)` (transform-origin = button center) to 1, `--duration-base` `--ease-out`, staggered 30ms in clockwise order. Close: all segments together, 140ms, to `scale(0.8)` and `opacity: 0`. Reduced motion: 100ms fade only.

**Accessibility**: button has `aria-haspopup="menu"` and `aria-expanded`. Ring container `role="menu"`, segments `role="menuitem"`, roving tabindex.

### 5.3 Note editor

**Placement**

| Context                 | Placement                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page note / domain note | Floating card, 420px wide, anchored to the button: opens on the viewport-interior side of the button with a 12px gap, aligned to the button's vertical edge nearest to the viewport edge, then shifted to keep a 12px viewport margin. Max height `min(680px, 100vh - 24px)`; the body scrolls, header and footer stay.                              |
| Text note (selection)   | Same card, 380px wide, anchored below the selection's last line rect (flip above if not enough room), 8px gap, horizontally aligned to the inline icon. Repositions on scroll (follows the anchor) and closes if the anchor scrolls fully out of view for more than 1s while the editor is clean (dirty editors stay pinned at their last position). |
| Viewport width < 480px  | Bottom sheet: full width, top radius `lg`, max height 88vh, 32x4 drag handle (decorative, `aria-hidden`), slides up `--duration-slow`.                                                                                                                                                                                                               |

Why: a side sheet would cover the content the note is about; a card near the button keeps the page visible and keeps the motion short. Only one editor is open at a time; opening another note replaces the content (prompting if dirty).

**Open/close animation**: from `opacity: 0; transform: translateY(6px) scale(0.98)` (origin = side facing the anchor) to rest, `--duration-base`. Close 140ms.

**Layout, top to bottom** (padding 16, sections separated by 1px `line` dividers, no nested boxes):

1. **Header** (48px): `StickyNote` 18 `accent-fg` + title `text-lg`/600 + spacer + close icon button.
   - Titles: "Note for this page", "Note for this domain", "Note on selected text", "Note for matching pages" (path prefix / wildcard).
   - Dirty indicator: 6px `accent-fg` dot after the title, `aria-label="Unsaved changes"`.

2. **Anchored quote** (text notes only): left 3px `note-400` bar, `bg-accent-soft`, `radius-sm`, px 12 py 8, `text-sm` italic `fg`, clamp 3 lines, full text in `title`. Prefixed with nothing (no "Quote" label).
   - **Orphaned anchor**: same block but bar `ink-300`, background `surface-2`, text `muted` with strikethrough off; above the quote a row: `Unlink` 16 `danger` + "This text is no longer on the page." (`text-sm`, `danger`) and a ghost link button "Keep as page note" (converts it to a page note, removing the anchor).

3. **Toolbar row** (40px): left: segmented control `Write | Preview`; right: icon buttons 28px with 2px gaps: Bold, Italic, Heading, Bullet list, Checklist, Link, Inline code, Quote. Toolbar buttons are disabled in Preview. Under 380px card width (text notes), Link/Code/Quote collapse into a `MoreHorizontal` menu.

   | Button      | Inserts / wraps                                                                           | Shortcut         |
   | ----------- | ----------------------------------------------------------------------------------------- | ---------------- |
   | Bold        | `**sel**`                                                                                 | Ctrl/Cmd+B       |
   | Italic      | `_sel_`                                                                                   | Ctrl/Cmd+I       |
   | Heading     | toggles `## ` at line start                                                               | Ctrl/Cmd+Alt+2   |
   | Bullet list | `- ` per selected line                                                                    | Ctrl/Cmd+Shift+8 |
   | Checklist   | `- [ ] ` per selected line                                                                | Ctrl/Cmd+Shift+9 |
   | Link        | `[sel](url)` with `url` selected; if selection is a URL, `[](sel)` with caret in brackets | Ctrl/Cmd+K       |
   | Inline code | `` `sel` ``                                                                               | Ctrl/Cmd+E       |
   | Quote       | `> ` per selected line                                                                    | Ctrl/Cmd+Shift+. |

   Tooltip shows label + shortcut, e.g. "Bold Ctrl+B" (Mac: "⌘B"). Edits go through `document.execCommand('insertText')` or an equivalent that preserves native undo.

4. **Body**: `<textarea>` (Write) or rendered markdown (Preview). Min height 160px, grows to content until card max height is reached. `text-base`, line-height 1.55, no border (the card is the frame), `bg-surface`, padding 0 (section padding applies). Placeholder: "Write a note. Markdown works." Enter continues lists and checklists; Enter on an empty list item ends the list. In Preview, checklist boxes are clickable and update the markdown. Links open in a new tab with `rel="noopener noreferrer"`. Rendered markdown is sanitized (no raw HTML).
   Preview empty state: "Nothing to preview yet." in `muted`.

5. **Where it shows** (key editor). Row label `text-sm`/500 `muted` "Shows on", then:
   - Match mode `<select>` (full width, first) with options:
     | Value         | Label            | Helper text below the key input                         |
     | ------------- | ---------------- | ------------------------------------------------------- |
     | `exact`       | Exact URL        | "Only this exact address, including everything after ?" |
     | `ignoreQuery` | Ignore query     | "This address with any ? parameters or # fragment."     |
     | `prefix`      | Path prefix      | "Every page whose address starts with this."            |
     | `domain`      | Domain           | "Every page on this domain."                            |
     | `pattern`     | Wildcard pattern | "Use * for any text. Example: _.example.com/docs/_"     |
   - Key input below: `font-mono text-sm`, full width, single line, horizontally scrollable, `spellcheck=false`. Default value: full current URL incl. query and fragment for `exact`. Switching mode rewrites the key: `ignoreQuery` strips `?` and `#`; `prefix` uses origin + path; `domain` uses hostname; `pattern` keeps the current text. Manual edits are kept when switching back only if still valid.
   - Live match indicator to the right of the helper text: `Check` 16 `success` "Matches this page" or `TriangleAlert` 16 `danger` "Does not match this page". Not matching is allowed (saving shows no error), it is only information.
   - Validation errors (block save): empty key "Enter where this note should show."; invalid pattern "This pattern is not valid. Use * as the only wildcard."; domain with path "A domain cannot contain a path."

6. **Details** (2-column grid, label left `text-sm muted` 96px, control right; rows 36px):
   - **Domain**: read-only text `text-sm fg`, derived from the key. Not an input.
   - **To-do**: switch. Label "To-do".
   - **Reminder**: `<input type="datetime-local">` styled as input, `Bell` 16 leading icon, clear icon button (`X`, aria "Clear reminder") when set. Empty placeholder via label "No reminder". Past date shows helper "This time has passed." (`muted`, not an error).
   - **Expires**: `<select>` with `Never` (default), `In 1 day`, `In 1 week`, `In 1 month`, `Custom date`. Choosing `Custom date` reveals a `date` input on the next row. Once set, the select shows a resolved line below: "Expires on 18 Dec 2026" (`text-sm muted`, locale formatted). Expired notes show "Expired on 3 Dec 2026" in `danger`.

7. **Footer** (56px, top divider, `bg-surface`):
   - Left: ghost danger icon+label button `Trash2` "Delete" (hidden for unsaved new notes). Click replaces the footer content inline with: "Delete this note?" + ghost "Cancel" + danger-filled "Delete" (`bg-danger text-white`). No modal. After delete: editor closes, toast "Note deleted" with "Undo" (5s).
   - Middle: `text-sm muted` timestamps: "Created 2 Dec · Edited 5 min ago" (absolute on hover in `title`). For new notes: "Not saved yet".
   - Right: primary "Save" with shortcut hint in tooltip "Save Ctrl+Enter". Disabled when not dirty or invalid. While saving: label "Saving…", disabled. After save: button label "Saved" with `Check` for 1.2s, dirty dot disappears.

**Keyboard**

| Key              | Behaviour                                                                                                                                                                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ctrl/Cmd+Enter   | Save (and keep the editor open)                                                                                                                                                                                                                                                         |
| Esc              | If dirty: inline footer confirm "Discard changes?" with "Keep editing" (default focus) and "Discard". If clean: close. Esc inside an open `<select>` or the confirm only closes that.                                                                                                   |
| Ctrl/Cmd+Shift+P | Toggle Write/Preview                                                                                                                                                                                                                                                                    |
| Tab              | Normal order: close, mode toggle, toolbar, body, match mode, key, details, footer. Focus is trapped in the card while open (`role="dialog"`, `aria-modal="false"` for card mode since the page stays usable; trap only applies to Tab cycling inside the card when focus is inside it). |

On open, focus goes to the textarea (caret at end). On close, focus returns to the element that opened it (button, ring segment, inline icon, list row).

Drafts: unsaved text is kept in `chrome.storage.session` per note id so an accidental navigation does not lose it; reopening shows "Restored unsaved changes." as a `text-sm muted` line above the body with a "Discard" link.

### 5.4 Anchored text

**Highlight**: register `new Highlight(...ranges)` as `CSS.highlights.set('wn-notes', h)` and style in a document-level stylesheet (the only CSS we inject outside the shadow root):

```css
::highlight(wn-notes) {
  background-color: rgb(255 212 59 / 0.42);
  text-decoration: underline 2px #d9a900;
  text-underline-offset: 3px;
}
::highlight(wn-notes-active) {
  background-color: rgb(255 212 59 / 0.7);
}
```

(`::highlight` cannot use the shadow root's variables; use literal values. Dark-page variant is not attempted; yellow at 42% reads on both.) Fallback for browsers without the API: wrap in `<mark data-wn-anchor>` with the same styles inline.

**Inline icon**: rendered in the overlay, positioned at the end of the last client rect of the range: `left = rect.right + 2px`, vertically centered on the rect. 18x18 circle `bg-note-400`, `StickyNote` 12 `note-900` (12px icon is an exception: glyph, not text). `shadow-pop`. Hover: `scale(1.12)`, `bg-note-500`. Focusable button, `aria-label="Open note: <first 40 chars>"`. If icons of several anchors would overlap (within 20px), merge them into one icon that opens a small menu listing the notes.

Positions recompute on scroll (passive, rAF-throttled), resize, and DOM mutations near the anchor. Icons for anchors outside the viewport are not rendered.

**Hover preview**: hovering the highlighted text (hit-tested from `mousemove` against the ranges' client rects, rAF-throttled) or the inline icon for 350ms shows a card: 300px wide, `radius-lg`, `shadow-pop`, padding 12, placed above the line (flip below). Content: first 4 lines of rendered markdown (`text-sm`), then a meta line `text-sm muted` (`SquareCheck` if to-do, `Bell` + time if reminder, "Edited 2 days ago"). Moving into the preview keeps it open; clicking it opens the editor. While hovering, the range also gets `wn-notes-active`. Keyboard: focusing the inline icon shows the preview after the same delay.

**Creating a text note**: after a non-empty text selection (mouseup / keyup with Shift), a 32px pill appears 8px above the selection end: `bg-ink-900 text-ink-0 radius-full`, `StickyNote` 16 + "Add note" `text-sm`/500. Disappears when selection collapses. Clicking it opens the editor in text-note mode with the quote prefilled. Can be disabled in Settings ("Show Add note on text selection").

**Orphans**: if an anchor cannot be re-found on load (after fuzzy matching), no icon is drawn, the note still counts for the page badge, and the editor shows the orphaned state (5.3, item 2).

### 5.5 All notes sheet

**Placement**: right-hand floating sheet, `top: 12px; bottom: 12px; right: 12px; width: 400px`, `radius-lg`, `shadow-float`, `bg-surface`. If the button is on the right edge, the sheet still opens on the right and the button hides while the sheet is open (it would be covered anyway). Under 480px viewport: full-screen sheet. Slides in from `translateX(16px)` + fade, `--duration-slow`. `role="dialog"`, `aria-labelledby` = title.

**Layout**

1. Header (52px, padding 16): title "All notes" `text-lg`/600, total count in `muted` regular weight after it ("All notes 42"), close button.
2. Search input with leading `Search` 16, placeholder "Search notes", full width, `/` focuses it when the sheet is open. Debounce 120ms. Searches note text, key and domain.
3. Scope segmented control (full width, 3 equal segments): `This page` / `This domain` / `All`. Default: This page if it has notes, else All.
4. Filter row: three checkboxes inline, `text-sm`: `To-do`, `Has reminder`, `Expired`. Checked filters combine with AND. Expired notes are hidden unless `Expired` is checked (then only expired ones show). Right side: `text-sm` ghost "Clear" when any filter or search is active.
5. List (scrolls). Divider below the filter row.

**Grouping and sort**

- First group (if any): "Reminders due" (reminder time <= now, not expired), sorted by reminder time.
- Scope This page: no further groups; sort by updated, newest first.
- Scope This domain: group headers by match type: "This page", "Other pages", "Whole domain".
- Scope All: group by domain, groups sorted by most recently updated note; the current domain group always first.
- Group header: sticky, 32px, `text-sm`/600 `muted`, `bg-surface` with bottom hairline, count after the label in regular weight.

**List row** (min 64px, padding 10 16, hover `surface-2`, selected/current note `bg-accent-soft` with 3px left `note-400` bar):

- Line 1: title (first markdown heading or first non-empty line, markdown stripped) `text-base`/600, 1 line, ellipsis. Right: relative updated time `text-sm muted tabular-nums` ("5m", "2h", "Mon", "3 Dec").
- Line 2: excerpt (next text after title) `text-sm muted`, 1 line.
- Line 3: key in `font-mono text-sm faint`, 1 line, middle ellipsis for long URLs; for domain notes the label "Whole domain" in sans; status icons at right, 16px `muted`: `SquareCheck` (to-do), `Bell` (reminder; `BellRing` in `danger` if due), `Hourglass` (expires within 7 days or expired; `danger` if expired), `Unlink` (orphaned anchor).
- Whole row is one button. Icons have `aria-label`s that join into the row label.

**Click behaviour**

- Note matches the current page: the sheet closes and the editor opens. Reopening the sheet within 5 minutes restores scope, search and scroll position.
- Note is for another page: navigate the current tab to the note's URL (for `exact`/`ignoreQuery`/`prefix` notes; `pattern` notes only if the key has no `*`) and open the editor after load (pass the note id via `chrome.storage.session`). Ctrl/Cmd+click or middle-click opens a new tab. Non-navigable notes (`pattern` with wildcards, `domain`) open in the editor on the current page in read/edit mode with the match indicator showing "Does not match this page".
- Keyboard: Up/Down move through rows (roving focus), Enter opens, `Esc` closes the sheet.

**Empty states** (centered in list area, `StickyNote` 22 `faint` above, `text-base` fg line + `text-sm muted` line):

- This page, no notes: "No notes on this page" / "Click the yellow button to add one."
- This domain: "No notes on this domain" / "Notes you add on any page of docs.fetchline.dev show up here."
- All, none at all: "No notes yet" / "Your notes from every site will show up here."
- Search/filter with no result: "Nothing matches" / "Try a different search or clear filters." + ghost "Clear filters".
- Loading (first open, local DB is still initializing, >150ms): 5 skeleton rows (`surface-2` bars, no shimmer animation).

### 5.6 Settings sheet

Same container as All notes (only one sheet open at a time). Title "Settings". Sections separated by 24px and a hairline; each starts with an `h3` `text-base`/600 directly (no kicker). Labels `text-sm`/500, helper `text-sm muted`.

**Sync ID**

- Helper: "This ID links your notes across browsers and the Notes Reader. Keep it private: anyone with it can read your notes."
- Display: read-only field `font-mono text-sm` showing the full GUID, `bg-surface-2`, with trailing icon button `Copy` (aria "Copy ID"; after click becomes `Check` + tooltip "Copied" for 1.5s).
- Disclosure button (ghost, `ChevronDown`): "Use an ID from another browser". Expands:
  - Input `font-mono`, placeholder `00000000-0000-0000-0000-000000000000`, validates GUID format on input (case-insensitive, braces stripped, trimmed).
  - Warning block (no box-in-box: just a row with `TriangleAlert` 16 `danger` and `text-sm fg`): "Notes in this browser that have not been synced will be uploaded to the new ID. The current ID stops syncing here."
  - Secondary button "Link this browser", disabled until valid. On click: inline confirm "Switch to this ID?" with "Cancel" / primary "Switch ID". Then runs a sync; success toast "Linked. Synced 42 notes."; error shows in the Sync status line.
  - Errors: "That is not a valid ID. It looks like 8-4-4-4-12 hexadecimal characters." / "This is already your ID."

**Server**

- Input "Server URL", placeholder `https://notes.example.com`, `type=url`. Saved on blur if valid (`https://` required except `http://localhost` and `http://127.0.0.1`). Error: "Enter a full address starting with https://".
- Secondary button "Test connection" right of the label row. Result line below the input, `text-sm`: in progress `RefreshCw` spinning + "Testing…"; success `Check` `success` "Connected. Server version 1.4.0, 38 ms."; failure `TriangleAlert` `danger` with one of: "Could not reach the server. Check the address and your connection." / "The server answered, but it does not look like a Website Notes server." / "The server rejected this ID." Requesting host permission (Chrome optional permission prompt) happens on Test connection or first sync; denied: "Permission to contact this server was not granted."

**Sync**

- `<select>` "Sync every": Off (manual only), 1 minute, 5 minutes (default), 15 minutes, 1 hour.
- Primary button (only primary in the sheet) "Sync now" with `RefreshCw`; while syncing "Syncing…" and icon rotates (1s linear, the only allowed loop, stops when done; reduced motion: no rotation).
- Status line `text-sm`: success "Last synced 2 min ago · 3 sent, 1 received" (`muted`); never synced "Not synced yet"; error `danger` "Last sync failed 4 min ago: server returned 503." plus ghost "Details" toggling a `font-mono text-sm` pre block (max 6 lines, scroll) with the raw error. Pending local changes: "2 changes waiting to sync".

**Button**

- Switch "Show on docs.fetchline.dev" (current hostname), on by default. Turning off hides the button and inline icons on this site immediately; toast "Hidden on docs.fetchline.dev. Turn it back on from the toolbar icon." with "Undo".
- Switch "Show note count".
- Switch "Snap to edges".
- Switch "Show Add note on text selection".
- Ghost button "Reset button position".
- Link-styled ghost "Manage hidden sites (3)" opens a simple list in the same sheet with remove (`X`) per row; back via `ChevronLeft` in the header.

**Appearance**

- Segmented control "Theme": System / Light / Dark.

**Footer** (`text-sm muted`): "Website Notes 0.2.0" and a link "Open Notes Reader" (`ExternalLink` 16) to `<serverUrl>/reader` or the configured reader URL.

---

## 6. Notes Reader web app

Font: Instrument Sans Variable (self-hosted). Body `text-base` 15/23. Controls 36px tall. Background `canvas`, panels `surface`.

### 6.1 GUID entry screen (first visit)

No hero. Layout: 56px top bar with the wordmark only. Centered column, max-width 440px, top offset 18vh.

- `h1` `text-display`/600: "Open your notes"
- Paragraph `text-base muted` (max 52ch): "Paste the sync ID from the extension. You find it under Settings, Sync ID."
- Label "Sync ID" + input `font-mono`, 44px tall, autofocus, placeholder `00000000-0000-0000-0000-000000000000`, `autocomplete="off"`, `spellcheck=false`. Accepts paste with braces or whitespace.
- Checkbox "Remember on this device" (checked). Unchecked: stored in `sessionStorage` only.
- Primary button full width "Open notes" (44px).
- Below, `text-sm muted`: "Your ID is only stored in this browser."
- Errors under the input: invalid "That is not a valid ID. It looks like 8-4-4-4-12 hexadecimal characters."; unknown/empty on server "No notes found for this ID. Check that the extension has synced at least once." (still allows continuing: ghost "Open anyway"); network "Could not reach the server. Try again in a moment."
- While checking: button "Opening…", disabled.

Wordmark (both screens): `StickyNote` 20 in a 28px `note-400` rounded square (`radius-sm`) + "Website Notes" `text-lg`/700 tracking -0.01em.

### 6.2 Workspace

**Desktop (>= 1100px)**: three columns under a 56px top bar.

| Region         | Width                                                           | Content                                                                                                                                                                                                                                                                                                               |
| -------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top bar        | full, 56px, `surface`, bottom hairline                          | Wordmark (left), full-text search input (center-left, max 480px, `Search` icon, placeholder "Search all notes", shortcut `/`), right: theme segmented (icons `Monitor`/`Sun`/`Moon`, 32px) and ID menu button (`KeyRound` + first 8 chars of GUID in mono, menu: "Copy ID", "Switch ID…", "Forget ID on this device") |
| Filter sidebar | 264px, `canvas`, right hairline, scrolls                        | filters (below)                                                                                                                                                                                                                                                                                                       |
| Results list   | 380px, `surface`, right hairline, scrolls                       | count + sort + grouped list                                                                                                                                                                                                                                                                                           |
| Reading pane   | flex, `surface`, scrolls; content max-width 72ch, padding 32 40 | note                                                                                                                                                                                                                                                                                                                  |

**Tablet (720 to 1099px)**: sidebar collapses into a "Filters" button (`SlidersHorizontal`, shows active filter count as "Filters (2)") that opens a left sheet; list 340px + reading pane.

**Mobile (< 720px)**: single column. List view with top bar (wordmark, search icon button expanding to full-width input, ID menu) and a filter bar (`Filters` button + scope summary). Selecting a note pushes the reading view (back button `ChevronLeft` "Notes"). URL reflects state: `/notes/:id?filters` so back/forward work.

**Filter sidebar** (padding 20 16, sections 20px apart, each with a `text-sm`/600 `fg` label):

- **Domain**: search-in-list input (`text-sm`, placeholder "Filter domains") above a checkbox list of domains with counts (`tabular-nums muted` right-aligned), sorted by count; first 8 shown + "Show all 23". Multiple selection = OR.
- **Address contains**: text input `font-mono text-sm`, placeholder "/docs/retries". Matches the key.
- **Status**: checkboxes `To-do`, `Has reminder`.
- **Expiry**: segmented `Active` / `Expired` / `All` (default Active).
- **Updated**: two `date` inputs "From" / "To" side by side; quick select below as a `<select>`: Any time, Today, Last 7 days, Last 30 days, Custom.
- Bottom: ghost "Reset filters" (visible when any non-default filter is active).
  Filters apply instantly (debounce 150ms for text) and are encoded in the URL query.

**Results list**

- Header row (48px, padding 0 16): "128 notes" `text-sm`/600 + `<select>` sort: "Recently updated", "Recently created", "Domain A to Z", "Reminder soonest".
- Grouping: by updated date for date sorts ("Today", "Yesterday", "This week", "This month", "Earlier"); by domain for domain sort; none for reminder sort. Sticky group headers as in 5.5.
- Rows: same anatomy as the extension list row (5.5), plus the domain shown on line 3 before the path when not grouped by domain. Selected row `bg-accent-soft` + 3px `note-400` left bar. Keyboard: `j`/`k` or Up/Down move selection and update the reading pane; Enter on mobile opens.
- Empty states: no notes for ID "No notes yet" / "Notes you write with the extension appear here after the next sync."; filters "No notes match these filters" + ghost "Reset filters"; error "Could not load notes" / "Check your connection and try again." + secondary "Try again".
- Loading: 8 skeleton rows, static.

**Reading pane**

- Empty (nothing selected, desktop): centered `text-base muted` "Select a note to read it."
- Title `h1` `text-display`/600 (derived title; if note starts with a heading, that heading is not repeated in the body).
- Meta block directly under the title (no box), `text-sm`, two lines:
  1. Domain as a link `accent-fg` with `ExternalLink` 16 ("docs.fetchline.dev") opening the note URL in a new tab when navigable; then `muted` "· Exact URL" (the match mode label).
  2. Key in `font-mono text-sm muted`, wraps (`overflow-wrap: anywhere`), with a `Copy` icon button.
- Facts row (`text-sm`, inline items separated by 16px, icon + text, `muted` unless stated): "Created 2 Dec 2026, 14:05", "Edited 5 min ago", `SquareCheck` "To-do" (`fg`), `Bell` "Reminder 12 Dec, 09:00" (`danger` + `BellRing` if due), `Hourglass` "Expires 18 Dec" / "Expired 3 Dec" (`danger`).
- Anchored quote (if any): same style as the editor quote, with orphan note "This text was not found the last time the page was opened." when flagged.
- Divider (24px margin), then rendered markdown body `text-base` (reader 15/23), max 72ch. Markdown styles: paragraphs 12px apart; h1/h2 `text-lg`/600; h3+ `text-base`/600; lists 20px indent; checklists show read-only checkboxes (16px, `accent` when checked); inline code `font-mono` 0.9em on `surface-2` px 4 `radius-sm`; code blocks `surface-2` padding 12 `radius-md` scroll-x; blockquote 3px `line-strong` left border, `muted`; links `accent-fg` underline offset 2px.
- The reader is read-only in v1. No edit controls.

---

## 7. Accessibility checklist (both apps)

- All interactive targets >= 32x32 (ring segments and floating button >= 44).
- Text contrast >= 4.5:1 (`muted` 5.4:1 light, 7.4:1 dark). `faint` is only used for placeholders, disabled text and the mono key line in lists, where the same information is available in the editor.
- Visible `:focus-visible` outline on every control; focus never lost on open/close (return focus to opener).
- Dialog semantics: editor and sheets `role="dialog"` with labels; ring `role="menu"`.
- A single polite live region in the shadow root announces: "Note saved", "Note deleted", "Copied", "Synced", sync errors.
- Respect `prefers-reduced-motion`, `prefers-color-scheme`, and `forced-colors: active` (use `CanvasText`/`Highlight` system colors for focus and the button border).
- No information by color alone: due reminders and expired notes also change icon and text.

---

## 8. Keyboard shortcuts summary

| Where          | Keys                                             | Action                                                |
| -------------- | ------------------------------------------------ | ----------------------------------------------------- |
| Any page       | Alt+Shift+N (configurable via `chrome.commands`) | Focus the floating button                             |
| Any page       | Alt+Shift+M                                      | Open note for this page (same as clicking the button) |
| Button focused | Arrows / Shift+F10                               | Open ring                                             |
| Button focused | Alt+Arrows                                       | Move button                                           |
| Editor         | Ctrl/Cmd+Enter                                   | Save                                                  |
| Editor         | Esc                                              | Close (confirm if dirty)                              |
| Editor         | Ctrl/Cmd+Shift+P                                 | Write/Preview                                         |
| Sheet          | /                                                | Focus search                                          |
| Reader         | /                                                | Focus search                                          |
| Reader         | j / k                                            | Next / previous note                                  |
