/**
 * Readable text on tinted surfaces (0.8.16). Pure colour sums, no page needed: a project's colour is
 * moved towards the theme's text colour, only as far as it must go to be read on its tint.
 */
export type Rgb = [number, number, number];

/** The usual accessibility minimum for small text. */
export const READABLE = 4.5;

/** Reads what a browser reports for a colour: rgb(), rgba() or color(srgb …). Anything else: undefined. */
export function parseRgb(css: string): Rgb | undefined {
  const srgb = /^color\(srgb\s+([^)]+)\)$/i.exec(css.trim());
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(css.trim());
  const parts = (srgb ?? rgb)?.[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map(Number);
  if (!parts || parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return undefined;
  const [r, g, b] = parts.map((n) => Math.max(0, Math.min(255, srgb ? n * 255 : n)));
  return [r, g, b];
}

/** `share` of `a` (0 to 1) mixed into `b`, as CSS color-mix(in srgb) does. */
export function mix(a: Rgb, b: Rgb, share: number): Rgb {
  return [0, 1, 2].map((i) => a[i] * share + b[i] * (1 - share)) as Rgb;
}

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The colour itself if it can be read on every background given; otherwise the nearest step towards
 * `text` that can. If the theme's own text isn't readable there, black or white, whichever is better.
 */
export function readableInk(colour: Rgb, backgrounds: Rgb[], text: Rgb, target = READABLE): Rgb {
  const worst = (c: Rgb) => Math.min(...backgrounds.map((b) => contrast(c, b)));
  for (let step = 0; step <= 20; step++) {
    const c = mix(text, colour, step / 20);
    if (worst(c) >= target) return c;
  }
  const ends: Rgb[] = [[0, 0, 0], [255, 255, 255]];
  const end = worst(ends[0]) >= worst(ends[1]) ? ends[0] : ends[1];
  for (let step = 1; step <= 20; step++) {
    const c = mix(end, text, step / 20);
    if (worst(c) >= target) return c;
  }
  return end;
}

export function rgbCss(c: Rgb): string {
  return `rgb(${c.map((n) => Math.round(n)).join(", ")})`;
}
