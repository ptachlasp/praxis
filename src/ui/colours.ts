/**
 * Colour names for projects. Where Obsidian has a theme colour it's used, so the colour suits
 * light and dark themes; the rest are fixed shades chosen to read on both.
 */
export const NAMED_COLOURS: Record<string, string> = {
  "light grey": "#b4b4b4",
  grey: "var(--text-muted)",
  "dark grey": "#5f5f5f",
  slate: "#64748b",
  brown: "#a0703c",
  black: "var(--text-normal)",
  "light blue": "#7cb7f0",
  sky: "#38bdf8",
  azure: "#2f8cff",
  blue: "var(--color-blue)",
  "dark blue": "#1d4ed8",
  navy: "#1e3a8a",
  mint: "#34d399",
  "light green": "#86d36b",
  green: "var(--color-green)",
  "dark green": "#15803d",
  olive: "#84862e",
  teal: "var(--color-cyan)",
  cyan: "#06b6d4",
  lavender: "#a78bfa",
  purple: "var(--color-purple)",
  violet: "#7c3aed",
  pink: "var(--color-pink)",
  magenta: "#d946ef",
  coral: "#f87171",
  red: "var(--color-red)",
  "dark red": "#b91c1c",
  orange: "var(--color-orange)",
  amber: "#f59e0b",
  yellow: "var(--color-yellow)",
  gold: "#d4a017",
};

/** "Light-Grey", "lightgray", "light  gray" → "light grey". */
function colourKey(c: string): string {
  const s = c.trim().toLowerCase().replace(/gray/g, "grey").replace(/[\s_-]+/g, " ");
  if (NAMED_COLOURS[s]) return s;
  const joined = /^(light|dark)(\S+)$/.exec(s);
  return joined ? `${joined[1]} ${joined[2]}` : s;
}

export function colourValue(raw?: string): string | undefined {
  const c = raw?.trim().toLowerCase();
  if (!c) return undefined;
  const named = NAMED_COLOURS[colourKey(c)];
  if (named) return named;
  if (/^#[0-9a-f]{3,8}$/.test(c) || /^(rgb|hsl)a?\([^)]*\)$/.test(c)) return c;
  if (/^[0-9a-f]{6}$/.test(c)) return `#${c}`;
  return undefined;
}
