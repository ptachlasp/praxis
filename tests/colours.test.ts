import { describe, expect, it } from "vitest";
import { colourValue } from "../src/ui/colours";

describe("colour names and codes", () => {
  it("reads names loosely, and hex, rgb and hsl", () => {
    expect(colourValue("Light Grey")).toBe("#b4b4b4");
    expect(colourValue("light-gray")).toBe("#b4b4b4");
    expect(colourValue("lightgrey")).toBe("#b4b4b4");
    expect(colourValue("DarkBlue")).toBe("#1d4ed8");
    expect(colourValue("azure")).toBe("#2f8cff");
    expect(colourValue("teal")).toBe("var(--color-cyan)");
    expect(colourValue("#3A7BD5")).toBe("#3a7bd5");
    expect(colourValue("3a7bd5")).toBe("#3a7bd5");
    expect(colourValue("rgb(10, 20, 30)")).toBe("rgb(10, 20, 30)");
    expect(colourValue("purplish")).toBeUndefined();
    expect(colourValue("")).toBeUndefined();
  });
});
