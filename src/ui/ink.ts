import type { App } from "obsidian";
import { contrast, mix, parseRgb, readableInk, Rgb, rgbCss } from "./contrast";

/**
 * Text in a project's colour (0.8.16). Every element given a project colour also gets --praxis-ink:
 * that colour, darkened or lightened until it reads on the project's own tint and on the page.
 * Worked out from the theme as it is now, and again when the theme changes (refreshInk).
 */
type ColourProp = "--praxis-project-colour" | "--praxis-event-colour";
const PROPS: ColourProp[] = ["--praxis-project-colour", "--praxis-event-colour"];

/** The strongest tint text in a project's colour sits on (see the --praxis-tint-* values in styles.css). */
const STRONGEST_TINT = 0.24;

interface Theme {
  text: Rgb;
  ground: Rgb;
  bright: Rgb;
}

let theme: Theme | null = null;
let inks = new Map<string, string>();

/** What the page makes of a colour (a name, a variable, a mix), or undefined if it can't say. */
function resolve(css: string): Rgb | undefined {
  const probe = document.body.createSpan({ cls: "praxis-probe" });
  probe.style.color = css;
  const rgb = probe.style.color ? parseRgb((document.defaultView ?? window).getComputedStyle(probe).color) : undefined;
  probe.remove();
  return rgb;
}

function currentTheme(): Theme | null {
  if (theme) return theme;
  const text = resolve("var(--text-normal)");
  const ground = resolve("var(--praxis-ground)");
  const bright = resolve("var(--praxis-bright)");
  // Praxis's styles may not have arrived yet: nothing is remembered until they have.
  return (theme = text && ground && bright ? { text, ground, bright } : null);
}

function inkFor(colour: string): string {
  const known = inks.get(colour);
  if (known) return known;
  const t = currentTheme();
  const rgb = t ? resolve(colour) : undefined;
  const tint = (base: Rgb) => mix(rgb!, base, STRONGEST_TINT);
  const ink = t && rgb ? rgbCss(readableInk(rgb, [t.ground, t.bright, tint(t.ground), tint(t.bright)], t.text)) : colour;
  if (t) inks.set(colour, ink);
  return ink;
}

/** Gives an element a project's colour, and the ink to write in on it. */
export function setProjectColour(el: HTMLElement, colour: string, prop: ColourProp = "--praxis-project-colour"): void {
  el.style.setProperty(prop, colour);
  el.style.setProperty("--praxis-ink", inkFor(colour));
}

/** Quiet and overdue text are the theme's own, moved only if they'd be hard to read on Praxis's page. */
const SHARED: [string, string][] = [
  ["--praxis-quiet", "var(--text-muted)"],
  ["--praxis-late", "var(--text-error)"],
];

function documents(app: App): Set<Document> {
  const docs = new Set<Document>([document]);
  app.workspace.iterateAllLeaves?.((leaf) => {
    const doc = leaf.view?.containerEl?.ownerDocument;
    if (doc) docs.add(doc);
  });
  return docs;
}

/** After the theme changes: works everything out again and updates what's on screen, pop-out windows too. */
export function refreshInk(app: App): void {
  theme = null;
  inks = new Map();
  const t = currentTheme();
  for (const doc of documents(app)) {
    for (const [name, from] of SHARED) {
      const rgb = t ? resolve(from) : undefined;
      if (!t || !rgb) continue;
      // Rows and blocks carry a tint of any colour: a grey stands in for the nearest to the text. On a
      // dark page a tint of yellow is a good deal lighter than the page; on a light one all are pale.
      const dark = contrast(t.text, [255, 255, 255]) < contrast(t.text, [0, 0, 0]);
      // Overdue dates only sit on rows, whose tint is fainter, so they can keep more of their red.
      const tinted = mix(t.text, dark ? t.bright : t.ground, dark ? (name === "--praxis-late" ? 0.1 : 0.2) : 0.13);
      doc.body.style.setProperty(name, rgbCss(readableInk(rgb, [t.ground, t.bright, tinted], t.text)));
    }
    doc.querySelectorAll<HTMLElement>('[style*="--praxis-ink"]').forEach((el) => {
      const colour = PROPS.map((p) => el.style.getPropertyValue(p)).find(Boolean);
      if (colour) el.style.setProperty("--praxis-ink", inkFor(colour));
    });
  }
}

/** When the plugin is switched off. */
export function clearInk(app: App): void {
  for (const doc of documents(app)) for (const [name] of SHARED) doc.body.style.removeProperty(name);
}
