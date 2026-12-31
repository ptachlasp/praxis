import { App, requestUrl, TFile, TFolder } from "obsidian";
import { checkImageUrl, fitIcon, iconFileName, isImagePath, MAX_DOWNLOAD, MAX_UPLOAD, sniffImage } from "../model/projectIcon";
import { ensureFolder } from "../obsidian/praxisFolder";
import { iconFolder } from "../task/phoneFiles";

/** A problem worth telling the person about, in words for them. */
export class IconError extends Error {}

const MB = 1024 * 1024;
/** Bigger pictures than this could use up a phone's memory when opened. */
const MAX_PIXELS = 50_000_000;
const FETCH_TIMEOUT = 20_000;

/**
 * Redraws an image as a small PNG. Only this redrawn copy is ever saved, so nothing else that was in
 * the file (a script in an SVG, a photo's location) comes with it.
 */
async function toPng(data: ArrayBuffer): Promise<ArrayBuffer> {
  const type = sniffImage(new Uint8Array(data));
  if (!type) throw new IconError("That isn't a PNG, JPG, WebP, GIF or SVG image.");
  const url = URL.createObjectURL(new Blob([data], { type }));
  try {
    const img = new Image();
    await new Promise<void>((done, fail) => {
      img.onload = () => done();
      img.onerror = () => fail(new IconError("That image couldn't be read."));
      img.src = url;
    });
    const [w, h] = [img.naturalWidth, img.naturalHeight];
    if (!w || !h) throw new IconError("That image couldn't be read.");
    if (w * h > MAX_PIXELS) throw new IconError("That image is too large. Try a smaller one.");
    const size = fitIcon(w, h, type === "image/svg+xml");
    const canvas = createEl("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new IconError("That image couldn't be read.");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!blob) throw new IconError("That image couldn't be read.");
    return await blob.arrayBuffer();
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Saves a PNG in the Praxis folder's icons under a free name, and returns its path. */
async function save(app: App, png: ArrayBuffer, name: string): Promise<string> {
  await ensureFolder(app, iconFolder());
  const folder = app.vault.getAbstractFileByPath(iconFolder());
  const taken = folder instanceof TFolder ? folder.children.map((f) => f.name) : [];
  const path = `${iconFolder()}/${iconFileName(name, taken)}`;
  await app.vault.createBinary(path, png);
  return path;
}

/** Copies an image from the device into the vault, made small. `wanted` is asked just before saving. */
export async function importFile(app: App, file: File, wanted: () => boolean): Promise<string | null> {
  if (file.size > MAX_UPLOAD) throw new IconError(`That file is over ${MAX_UPLOAD / MB} MB. Try a smaller one.`);
  const png = await toPng(await file.arrayBuffer());
  return wanted() ? save(app, png, file.name) : null;
}

/**
 * Fetches an image from the web, once, and saves a small copy in the vault. It runs only when
 * someone presses Use on an address they gave. The one other place Praxis uses the network is obsidian/calendars.ts.
 */
export async function importUrl(app: App, text: string, wanted: () => boolean): Promise<string | null> {
  const at = checkImageUrl(text);
  if ("error" in at) throw new IconError(at.error);
  let timer = 0;
  const late = new Promise<never>((_, fail) => {
    timer = window.setTimeout(() => fail(new IconError("The site took too long to answer.")), FETCH_TIMEOUT);
  });
  let data: ArrayBuffer;
  try {
    const res = await Promise.race([requestUrl({ url: at.url, throw: false }), late]);
    if (res.status < 200 || res.status >= 300) throw new IconError(`The site didn't give the image (error ${res.status}).`);
    data = res.arrayBuffer;
  } catch (e) {
    if (e instanceof IconError) throw e;
    throw new IconError("The image couldn't be fetched. Check the address and your connection.");
  } finally {
    window.clearTimeout(timer);
  }
  if (data.byteLength > MAX_DOWNLOAD) throw new IconError(`That image is over ${MAX_DOWNLOAD / MB} MB. Try a smaller one.`);
  if (!wanted()) return null;
  const png = await toPng(data);
  return wanted() ? save(app, png, at.name) : null;
}

/** The images in the vault, newest first; with `folder`, only those directly in it. */
export function vaultImages(app: App, folder?: string): TFile[] {
  return app.vault
    .getFiles()
    .filter((f) => isImagePath(f.path) && (folder === undefined || f.parent?.path === folder))
    .sort((a, b) => b.stat.mtime - a.stat.mtime);
}
