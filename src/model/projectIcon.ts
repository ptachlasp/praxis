/**
 * A project's `icon` property: an emoji, the name of an Obsidian (Lucide) icon, or (0.8.19) a link
 * to an image in the vault, such as `[[Praxis/icons/survey.png]]`. Pure.
 */

/** The longest side of a saved icon, in pixels. */
export const ICON_SIZE = 256;
/** The most Praxis keeps from the web, and takes from your device. */
export const MAX_DOWNLOAD = 5 * 1024 * 1024;
export const MAX_UPLOAD = 25 * 1024 * 1024;

const IMAGE_RX = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp)$/i;

export const isImagePath = (path: string): boolean => IMAGE_RX.test(path);

/** A Lucide icon name (as opposed to an emoji). */
export const isIconName = (s: string): boolean => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);

export type ProjectIcon =
  | { kind: "emoji"; text: string }
  | { kind: "name"; name: string }
  /** An image in the vault: a link's target, or a path. */
  | { kind: "image"; target: string }
  /** A web address or a link to something else: never fetched, never shown. */
  | { kind: "unusable"; text: string };

export function readIcon(value: string): ProjectIcon {
  const s = value.trim();
  const link = /^!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/.exec(s);
  const target = (link ? link[1] : s).trim();
  if (/^(?:[a-z][a-z0-9+.-]*:\/\/|data:)/i.test(target)) return { kind: "unusable", text: s };
  if (isImagePath(target)) return { kind: "image", target };
  if (link) return { kind: "unusable", text: s };
  if (isIconName(s)) return { kind: "name", name: s };
  return { kind: "emoji", text: s };
}

/** What to write in the `icon` property for an image: a link, or the bare path if a link can't hold it. */
export const iconLink = (path: string): string => (/[#^|[\]]/.test(path) ? path : `[[${path}]]`);

/** An icon in a few words, for messages: an image by its file name. */
export function describeIcon(value: string): string {
  const icon = readIcon(value);
  return icon.kind === "image" ? icon.target.slice(icon.target.lastIndexOf("/") + 1) : value.trim();
}

/** A name for a saved icon, from the original's: "My logo #2.SVG" → "My logo 2.png", numbered if it's taken. */
export function iconFileName(original: string, taken: Iterable<string>): string {
  const base =
    original
      .replace(/\.[a-z0-9]{1,5}$/i, "")
      .replace(/[\\/:*?"<>|#^[\]%\p{Cc}]/gu, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s.]+|[\s.]+$/g, "")
      .slice(0, 60)
      .trim() || "icon";
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  for (let i = 1; ; i++) {
    const name = i === 1 ? `${base}.png` : `${base} ${i}.png`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/**
 * Whether a web address's host is this computer or the local network, which Praxis never asks for
 * anything (0.9). The URL parser has already turned odd spellings (0x7f.1, 2130706433) into plain ones.
 */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1);
    // Loopback, unspecified, IPv4 written as IPv6, unique local, link-local.
    return v6 === "::1" || v6 === "::" || v6.startsWith("::ffff:") || v6.startsWith("64:ff9b:") || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
  }
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
  }
  // A name with no dot ("router") can only be a local one.
  return !host.includes(".") || /\.(?:localhost|local|lan|internal|intranet|home|corp|home\.arpa)$/.test(host);
}

/** The web address of an image, checked before anything is fetched. */
export function checkImageUrl(text: string): { url: string; name: string } | { error: string } {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return { error: "That isn't a web address." };
  }
  if (url.protocol !== "https:") return { error: "The address has to start with https://." };
  if (url.username || url.password) return { error: "The address can't have a user name or password in it." };
  if (isLocalHost(url.hostname)) return { error: "That address is on your own computer or network. Upload the image instead." };
  let name = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
  try {
    name = decodeURIComponent(name);
  } catch {
    // Left as written.
  }
  return { url: url.href, name: name || url.hostname };
}

/** What kind of image a file is, from its contents; null if it isn't one Praxis can use. */
export function sniffImage(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (/^GIF8[79]a$/.test(ascii(0, 6))) return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  const start = new TextDecoder().decode(bytes.subarray(0, 4096)).replace(/^\ufeff/, "").trimStart();
  return /^<svg[\s>]/i.test(afterProlog(start)) ? "image/svg+xml" : null;
}

/**
 * What follows an XML file's opening lines: the declaration, comments and doctype. Read in one pass
 * from left to right, because a pattern for this can be made to run for ever (0.9).
 */
function afterProlog(text: string): string {
  const lower = text.toLowerCase();
  const past = (mark: string, from: number) => {
    const at = lower.indexOf(mark, from);
    return at < 0 ? text.length : at + mark.length;
  };
  let i = 0;
  for (;;) {
    while (i < text.length && /\s/.test(text[i])) i++;
    if (lower.startsWith("<?", i)) i = past("?>", i);
    else if (lower.startsWith("<!--", i)) i = past("-->", i + 4);
    else if (lower.startsWith("<!doctype", i)) {
      const end = past(">", i);
      const inner = lower.indexOf("[", i);
      i = inner >= 0 && inner < end ? past(">", past("]", inner)) : end;
    } else return text.slice(i);
  }
}

/** The size to draw an image at: no longer than `max`. Only drawings (SVG) are ever enlarged. */
export function fitIcon(width: number, height: number, scalable: boolean, max = ICON_SIZE): { width: number; height: number } {
  const k = max / Math.max(width, height);
  const scale = scalable ? k : Math.min(1, k);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A project's icon as the phone app's note carries it: images as full paths, and nothing it couldn't show. */
export function phoneIcon(value: string | undefined, resolve: (target: string) => string | undefined): { icon?: string } {
  if (!value) return {};
  const icon = readIcon(value);
  if (icon.kind === "unusable") return {};
  const text = icon.kind === "image" ? resolve(icon.target) : icon.kind === "name" ? icon.name : icon.text;
  return text ? { icon: text } : {};
}
