/**
 * Tailwind v4 registers theme internals with `@property`, which browsers ignore inside a shadow root.
 * Split those rules out and adopt them on the document (global and inert); the rest goes into the shadow root.
 */
export function splitProperties(css: string): { properties: string; rest: string } {
  const props: string[] = [];
  const rest = css.replace(/@property\s+[^{]+\{[^}]*\}/g, (m) => {
    props.push(m);
    return "";
  });
  return { properties: props.join("\n"), rest };
}

let propertySheet: CSSStyleSheet | null = null;
let propertiesCss = "";

/** (Re-)adopt the @property sheet on the document if a page script dropped it. */
export function ensurePropertySheet(): void {
  if (!propertiesCss) return;
  try {
    if (!propertySheet) {
      propertySheet = new CSSStyleSheet();
      propertySheet.replaceSync(propertiesCss);
    }
    if (!document.adoptedStyleSheets.includes(propertySheet))
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, propertySheet];
  } catch {
    propertySheet = null;
  }
}

/** Test hook. */
export function resetPropertySheetForTest(): void {
  propertySheet = null;
  propertiesCss = "";
}

export function installStyles(shadow: ShadowRoot, css: string): void {
  const { properties, rest } = splitProperties(css);
  if (properties) {
    propertiesCss = properties;
    ensurePropertySheet();
  }
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(rest);
  shadow.adoptedStyleSheets = [sheet];
}
