/** The stamp gallery: the shapes a project's badge can take. Stored as `stamp:` on the project note. */
export type StampStyle = "standard" | "library" | "sticker" | "tag" | "tonal";

export const STAMP_STYLES: { id: StampStyle; name: string; hint: string }[] = [
  { id: "standard", name: "Standard", hint: "Double ring" },
  { id: "library", name: "Library", hint: "Fine ink ring" },
  { id: "sticker", name: "Sticker", hint: "Solid, stitched" },
  { id: "tag", name: "Tag", hint: "Notebook tab" },
  { id: "tonal", name: "Tonal", hint: "Soft disc" },
];

/** A `stamp:` value as a style; anything missing or unknown is the Standard stamp. */
export function stampStyle(value: string | undefined): StampStyle {
  const v = (value ?? "").trim().toLowerCase();
  return STAMP_STYLES.find((s) => s.id === v || s.name.toLowerCase() === v)?.id ?? "standard";
}

/** What to write in the note: nothing for Standard, so notes stay as they are until a style is chosen. */
export function stampProperty(style: StampStyle): string | null {
  return style === "standard" ? null : style;
}
