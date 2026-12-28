import { describe, expect, it } from "vitest";
import { besidePlus } from "../src/ui/besidePlus";

describe("0.9.2: \"+ Task\" beside Obsidian's own + on a phone", () => {
  /** The bar's end: a 16px margin, 16px of padding, 48px a button. Obsidian's + starts 72px from the edge. */
  const gaps = (width: number, buttons: number) => {
    const at = besidePlus(width, buttons)!;
    return { width: at.width, bar: width - at.end - at.width - (32 + Math.min(buttons, Math.floor((width - 112) / 48)) * 48), plus: at.end - 72 };
  };
  it("has Obsidian's size, 12px away, where there's room", () => {
    expect(besidePlus(411, 3)).toEqual({ width: 56, end: 84 });
    expect(besidePlus(411, 4)).toEqual({ width: 56, end: 84 });
  });
  it("narrows a little on a small phone, and never touches the bar or the +", () => {
    expect(gaps(360, 4)).toEqual({ width: 48, bar: 8, plus: 8 });
    for (let width = 320; width <= 480; width++) for (let n = 1; n <= 9; n++) {
      if (!besidePlus(width, n)) continue;
      const g = gaps(width, n);
      expect(g.width >= 48 && g.width <= 56 && g.bar >= 8 && g.plus >= 8, `${width}, ${n}`).toBe(true);
    }
  });
  it("gives up the place when the bar is full", () => {
    expect(besidePlus(411, 6)).toBeNull();
    expect(besidePlus(320, 4)).toBeNull();
  });
});
