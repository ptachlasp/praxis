import { describe, expect, it } from "vitest";
import { checkImageUrl, isLocalHost, sniffImage } from "../src/model/projectIcon";
import { isNotePath, readRecord } from "../src/migrate/record";
import { convertOnLeave } from "../src/nl/suggest";
import { parseWhenRepeat } from "../src/nl/when";
import { readInboxFile } from "../src/task/phoneInbox";


const TODAY = "2026-12-27";
/** How long something takes, in milliseconds. */
function took(run: () => unknown): number {
  const from = performance.now();
  run();
  return performance.now() - from;
}
const sniff = (text: string) => sniffImage(new TextEncoder().encode(text));

describe("0.9 security: recognising an image", () => {
  it("still knows an SVG by what's inside it", () => {
    expect(sniff('<svg xmlns="http://www.w3.org/2000/svg"/>')).toBe("image/svg+xml");
    expect(sniff('\ufeff<?xml version="1.0"?>\n<!-- Drawn by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://x/svg11.dtd">\n<svg>')).toBe("image/svg+xml");
    expect(sniff('<!DOCTYPE svg [ <!ENTITY a "b"> ]>\n<SVG width="1">')).toBe("image/svg+xml");
    expect(sniff("<!doctype html><html><svg></svg></html>")).toBeNull();
    expect(sniff("<svgfoo>")).toBeNull();
    expect(sniff("<!-- never closed <svg>")).toBeNull();
    expect(sniff("")).toBeNull();
  });
  it("isn't slowed down by a file made to do that", () => {
    // 0.8.22 took twice as long for each extra pair of brackets: this one would never finish.
    for (const text of [`<!DOCTYPE svg ${"[]".repeat(26)}!`, `<!DOCTYPE svg ${"[".repeat(4000)}`, "<!--".repeat(1000), "<?".repeat(2000), " ".repeat(4096)]) {
      expect(took(() => sniff(text))).toBeLessThan(50);
    }
  });
});

describe("0.9 security: icons from a web address", () => {
  it("refuses this computer and the local network, however the address is written", () => {
    for (const host of ["localhost", "127.0.0.1", "0x7f.1", "2130706433", "10.0.0.8", "172.16.4.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "[::1]", "[::ffff:192.168.1.1]", "[fd00::1]", "[fe80::1]", "router", "nas.local", "printer.lan", "app.localhost.", "x.home.arpa"]) {
      expect(checkImageUrl(`https://${host}/logo.png`), host).toHaveProperty("error");
    }
  });
  it("still takes ordinary addresses", () => {
    for (const host of ["example.org", "172.32.0.1", "8.8.8.8", "100.128.0.1", "[2606:4700::1111]", "localhost.example.org", "fd.example.org", "10.example.org"]) {
      expect(checkImageUrl(`https://${host}/logo.png`), host).toHaveProperty("url");
    }
    expect(isLocalHost("example.org")).toBe(false);
  });
});

describe("0.9 security: undo's own record", () => {
  const good = { kind: "short", date: "2026-12-01T10:00:00.000Z", writes: [{ path: "Projects/A.md", before: "a", after: "b" }], moves: [{ from: "ITM/A.md", to: "Archive/A.md" }] };
  it("reads a record as Praxis writes it, finished or not", () => {
    expect(readRecord(JSON.stringify(good))).toEqual(good);
    expect(readRecord(JSON.stringify({ ...good, undone: "2026-12-02T10:00:00.000Z" }))).toBeDefined();
    expect(readRecord(JSON.stringify({ ...good, writes: [{ path: "A.md", before: "a" }] }))).toBeDefined();
  });
  it("turns down paths that lead outside the vault or into a hidden folder", () => {
    for (const path of ["../outside.md", "A/../../b.md", "/etc/x.md", "C:/x.md", "..\\x.md", ".obsidian/plugins/praxis/x.md", "A//b.md", "notes.txt", "", 7, null]) {
      expect(isNotePath(path), String(path)).toBe(false);
      expect(readRecord(JSON.stringify({ ...good, moves: [{ from: path, to: "Archive/A.md" }] })), String(path)).toBeUndefined();
      expect(readRecord(JSON.stringify({ ...good, writes: [{ path, before: "" }] })), String(path)).toBeUndefined();
    }
    expect(isNotePath("Projects/A, (1) and... more.md")).toBe(true);
  });
  it("turns down damaged records instead of failing on them", () => {
    for (const text of ["", "{", "null", "[]", "{}", '"x"', JSON.stringify({ ...good, date: 5 }), JSON.stringify({ ...good, date: "soon" }), JSON.stringify({ ...good, writes: {} }), JSON.stringify({ ...good, writes: [null] }), JSON.stringify({ ...good, moves: undefined })]) {
      expect(readRecord(text), text).toBeUndefined();
    }
  });
});

describe("0.9 security: the phone inbox and long text", () => {
  const task = (added: string) => readInboxFile(`---\npraxis: inbox\ntype: task\nid: pxa-1\nadded: ${added}\n---\n- [ ] Call Tim\n`);
  it("takes only days that exist", () => {
    expect(task("2026-12-27")).toBeDefined();
    expect(task("2028-02-29")).toBeDefined();
    for (const d of ["2026-99-99", "2026-02-30", "2026-00-10"]) expect(task(d), d).toBeUndefined();
    const done = readInboxFile("---\npraxis: inbox\ntype: done\nid: a1\npath: A.md\ntitle: Call\noccurrence: 2026-13-40\n---\n");
    expect(done).toEqual({ type: "done", id: "a1", path: "A.md", title: "Call" });
  });
  it("doesn't stall on a page of text in a date box, or on a very long line", () => {
    expect(took(() => parseWhenRepeat("every day ".repeat(400), TODAY))).toBeLessThan(50);
    expect(parseWhenRepeat("every day ".repeat(400), TODAY)).toBeUndefined();
    expect(parseWhenRepeat("every 2 weeks on monday, wednesday and friday", TODAY)).toBeDefined();
    expect(took(() => convertOnLeave(`- [ ] x ${"note: ".repeat(700)}`, TODAY))).toBeLessThan(700);
  });
});
