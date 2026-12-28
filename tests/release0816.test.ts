import { describe, expect, it } from "vitest";
import { MAX_MARKS, progressMarks } from "../src/model/projectNote";
import { estimateLabelWidth } from "../src/timeline/model";
import { contrast, mix, parseRgb, READABLE, readableInk, Rgb, rgbCss } from "../src/ui/contrast";

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

describe("0.8.16: readable project colours", () => {
  it("reads what a browser says about a colour", () => {
    expect(parseRgb("rgb(12, 34, 56)")).toEqual([12, 34, 56]);
    expect(parseRgb("rgba(12, 34, 56, 0.5)")).toEqual([12, 34, 56]);
    expect(parseRgb("color(srgb 1 0.5 0)")).toEqual([255, 127.5, 0]);
    expect(parseRgb("transparent")).toBeUndefined();
    expect(parseRgb("rgb(a, b, c)")).toBeUndefined();
  });
  it("measures contrast the usual way", () => {
    expect(contrast(BLACK, WHITE)).toBeCloseTo(21);
    expect(contrast(WHITE, WHITE)).toBe(1);
  });
  it("leaves a colour alone when it already reads", () => {
    expect(readableInk([20, 40, 120], [WHITE], [34, 34, 34])).toEqual([20, 40, 120]);
  });
  it("moves any colour until it reads on its own tint, on a light page and a dark one", () => {
    const pages: { text: Rgb; page: Rgb }[] = [{ text: [34, 34, 34], page: WHITE }, { text: [218, 218, 218], page: [30, 30, 30] }];
    const colours: Rgb[] = [[224, 222, 113], [68, 207, 110], [250, 153, 205], [30, 60, 160], [128, 128, 128], WHITE, BLACK];
    for (const { text, page } of pages) for (const colour of colours) {
      const on = [page, mix(colour, page, 0.24)];
      const ink = readableInk(colour, on, text);
      for (const bg of on) expect(contrast(ink, bg)).toBeGreaterThanOrEqual(READABLE);
    }
  });
  it("falls back to black or white when the theme's own text is too faint", () => {
    const ink = readableInk([200, 200, 200], [WHITE], [170, 170, 170]);
    expect(contrast(ink, WHITE)).toBeGreaterThanOrEqual(READABLE);
  });
  it("writes the colour back as CSS", () => {
    expect(rgbCss([1.2, 2.6, 3])).toBe("rgb(1, 3, 3)");
  });
});

describe("0.8.16: progress marks", () => {
  it("has one per task, the done ones first", () => {
    expect(progressMarks(2, 5)).toEqual([true, true, false, false, false]);
  });
  it("gives way to a plain bar with no tasks, or too many to tell apart", () => {
    expect(progressMarks(0, 0)).toBeNull();
    expect(progressMarks(1, MAX_MARKS)).toHaveLength(MAX_MARKS);
    expect(progressMarks(1, MAX_MARKS + 1)).toBeNull();
  });
});

describe("0.8.16: small things", () => {
  it("keeps room beside a timeline bar for a longer title", () => {
    expect(estimateLabelWidth("A much longer title than that")).toBeGreaterThan(estimateLabelWidth("Short"));
  });
});
