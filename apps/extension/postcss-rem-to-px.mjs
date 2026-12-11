/** Converts every rem value to px so the host page's html font-size cannot scale the UI. */
const REM = /(-?\d*\.?\d+)rem\b/g;

/** @param {{ base?: number }} [opts] */
export default function remToPx(opts = {}) {
  const base = opts.base ?? 16;
  const convert = (/** @type {string} */ v) =>
    v.replace(REM, (_, n) => `${Math.round(Number(n) * base * 10000) / 10000}px`);
  return {
    postcssPlugin: "wn-rem-to-px",
    Declaration(decl) {
      if (decl.value.includes("rem")) decl.value = convert(decl.value);
    },
    AtRule(rule) {
      if (rule.params.includes("rem")) rule.params = convert(rule.params);
    },
  };
}
export const postcss = true;
