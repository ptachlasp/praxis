import { describe, expect, it } from "vitest";
import { statusTone, taskStatusTone, thumbBox, toneColour } from "../src/ui/controls";

describe("0.8.15: the segmented control's thumb", () => {
  it("sits over the chosen segment", () => {
    expect(thumbBox([{ left: 3, width: 60, active: false }, { left: 63, width: 70, active: true }])).toEqual({ left: 63, width: 70 });
  });
  it("hides when nothing is chosen", () => {
    expect(thumbBox([{ left: 3, width: 60, active: false }])).toBeNull();
  });
  it("hides while the control has no size (a hidden pane)", () => {
    expect(thumbBox([{ left: 0, width: 0, active: true }])).toBeNull();
  });
  it("takes the first chosen one if two are marked", () => {
    expect(thumbBox([{ left: 3, width: 40, active: true }, { left: 43, width: 40, active: true }])).toEqual({ left: 3, width: 40 });
  });
});

describe("0.8.15: colours", () => {
  it("gives the default project statuses their own colours", () => {
    expect(["doing", "todo", "waiting", "done", "cancelled"].map((s) => statusTone(s))).toEqual(["blue", "purple", "orange", "green", "grey"]);
  });
  it("gives other statuses the accent, or grey when finished", () => {
    expect(statusTone("review")).toBe("accent");
    expect(statusTone("archived", true)).toBe("grey");
  });
  it("colours task statuses", () => {
    expect(["todo", "doing", "waiting", "done", "cancelled", "?"].map(taskStatusTone)).toEqual(["grey", "blue", "orange", "green", "red", "grey"]);
  });
  it("maps tones to theme variables only", () => {
    expect(toneColour("red")).toBe("var(--color-red)");
    expect(toneColour("accent")).toBe("var(--interactive-accent)");
    expect(toneColour("grey")).toBe("var(--text-muted)");
  });
});
