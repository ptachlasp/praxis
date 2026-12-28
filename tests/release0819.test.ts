import { describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import { checkImageUrl, describeIcon, fitIcon, iconFileName, iconLink, phoneIcon, readIcon, sniffImage } from "../src/model/projectIcon";
import { projectNoteContent } from "../src/model/projectNote";

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

describe("0.8.19: reading a project's icon", () => {
  it("tells emoji, Obsidian's icons and images apart", () => {
    expect(readIcon("📚")).toEqual({ kind: "emoji", text: "📚" });
    expect(readIcon("book-open")).toEqual({ kind: "name", name: "book-open" });
    expect(readIcon("[[Praxis/icons/survey.png]]")).toEqual({ kind: "image", target: "Praxis/icons/survey.png" });
    expect(readIcon("![[Logo.SVG|24]]")).toEqual({ kind: "image", target: "Logo.SVG" });
    expect(readIcon("Pictures/My logo #2.webp")).toEqual({ kind: "image", target: "Pictures/My logo #2.webp" });
  });
  it("never treats a web address, or a link to a note, as something to show", () => {
    for (const s of ["https://example.com/a.png", "http://example.com/a.png", "file:///c/a.png", "data:image/png;base64,AAAA", "[[https://example.com/a.png]]", "[[Some note]]"]) expect(readIcon(s).kind).toBe("unusable");
  });
  it("writes a link, or the path where a link can't hold it, and reads both back", () => {
    for (const path of ["Praxis/icons/a b.png", "logo #2.png", "a [b].png"]) expect(readIcon(iconLink(path))).toEqual({ kind: "image", target: path });
    expect(iconLink("a.png")).toBe("[[a.png]]");
  });
  it("names an image by its file in messages", () => {
    expect(describeIcon("[[Praxis/icons/survey.png]]")).toBe("survey.png");
    expect(describeIcon("📚")).toBe("📚");
  });
  it("comes through the model, quoted or not, and a new note", () => {
    const icon = (v: unknown) =>
      buildModel([{ path: "P.md", basename: "P", frontmatter: { tags: ["project"], icon: v }, tags: ["#project"], headings: [], tasks: [] }], { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined } as never).projects.get("P.md")?.icon;
    expect(readIcon(icon("[[a.png]]")!)).toEqual({ kind: "image", target: "a.png" });
    // `icon: [[a.png]]` without quotes is a list in a list to YAML.
    expect(readIcon(icon([["a.png"]])!)).toEqual({ kind: "image", target: "a.png" });
    expect(projectNoteContent({ title: "T", short: "T", status: "Doing", icon: "[[a.png]]" }, "Plan")).toContain('icon: "[[a.png]]"');
  });
});

describe("0.8.19: saving an image", () => {
  it("picks a clean, free file name", () => {
    expect(iconFileName("My logo #2.SVG", [])).toBe("My logo 2.png");
    expect(iconFileName("logo.jpg", ["Logo.png", "logo 2.png"])).toBe("logo 3.png");
    expect(iconFileName("../../x/evil.png", [])).toBe("x evil.png");
    expect(iconFileName("....png", [])).toBe("icon.png");
    expect(iconFileName("a".repeat(300), []).length).toBeLessThan(70);
  });
  it("accepts only plain https addresses", () => {
    expect(checkImageUrl(" https://example.com/pics/My%20logo.png?x=1 ")).toEqual({ url: "https://example.com/pics/My%20logo.png?x=1", name: "My logo.png" });
    expect(checkImageUrl("https://example.com/")).toMatchObject({ name: "example.com" });
    expect(checkImageUrl("https://example.com/%E0%A4%A.png")).toMatchObject({ name: "%E0%A4%A.png" });
    for (const s of ["http://example.com/a.png", "file:///etc/passwd", "javascript:alert(1)", "example.com/a.png", "https://me:pw@example.com/a.png", ""]) expect(checkImageUrl(s)).toHaveProperty("error");
  });
  it("goes by what's in the file, not what it's called", () => {
    expect(sniffImage(bytes("\x89PNG\r\n\x1a\n...."))).toBe("image/png");
    expect(sniffImage(bytes("\xff\xd8\xff\xe0"))).toBe("image/jpeg");
    expect(sniffImage(bytes("GIF89a"))).toBe("image/gif");
    expect(sniffImage(bytes("RIFF1234WEBP"))).toBe("image/webp");
    expect(sniffImage(bytes('<?xml version="1.0"?>\n<!-- made by hand -->\n<svg xmlns="x">'))).toBe("image/svg+xml");
    expect(sniffImage(bytes('<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">\n<svg>'))).toBe("image/svg+xml");
    for (const s of ["<!doctype html><html><svg></svg>", "RIFF1234WAVE", "%PDF-1.7", ""]) expect(sniffImage(bytes(s))).toBeNull();
  });
  it("shrinks to 256px without stretching, and only enlarges drawings", () => {
    expect(fitIcon(1024, 512, false)).toEqual({ width: 256, height: 128 });
    expect(fitIcon(40, 20, false)).toEqual({ width: 40, height: 20 });
    expect(fitIcon(24, 24, true)).toEqual({ width: 256, height: 256 });
    expect(fitIcon(10000, 1, false)).toEqual({ width: 256, height: 1 });
  });
});

describe("0.8.19: the phone app's note", () => {
  const resolve = (t: string) => (t === "survey.png" ? "Praxis/icons/survey.png" : undefined);
  it("carries emoji and names as they are, and images as full paths", () => {
    expect(phoneIcon("📚", resolve)).toEqual({ icon: "📚" });
    expect(phoneIcon("book-open", resolve)).toEqual({ icon: "book-open" });
    expect(phoneIcon("[[survey.png]]", resolve)).toEqual({ icon: "Praxis/icons/survey.png" });
  });
  it("leaves out what isn't there or can't be shown", () => {
    for (const v of [undefined, "[[gone.png]]", "https://example.com/a.png"]) expect(phoneIcon(v, resolve)).toEqual({});
  });
});
