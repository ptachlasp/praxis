import { describe, expect, it } from "vitest";
import { isInFolder, skippedTemplateFolders } from "../src/model/projectTemplate";

describe("0.8.17: templates left out", () => {
  it("skips the project template's folder and the ones both plugins use, once each", () => {
    expect(skippedTemplateFolders("01 Extras/Templates/Praxis project.md", ["01 Extras/Templates", "/01 Extras/Templates/"])).toEqual(["01 Extras/Templates"]);
    expect(skippedTemplateFolders("Templates/Praxis project.md", ["Snippets", "Tp"])).toEqual(["Templates", "Snippets", "Tp"]);
  });
  it("lists a folder inside another one only by the outer one", () => {
    expect(skippedTemplateFolders("Templates/Projects templates/New.md", ["Templates", undefined])).toEqual(["Templates"]);
  });
  it("never hides a projects folder that happens to hold the template", () => {
    expect(skippedTemplateFolders("Projects/New project.md", [undefined, ""])).toEqual([]);
  });
  it("never skips the whole vault", () => {
    expect(skippedTemplateFolders("Template.md", ["/", "", " "])).toEqual([]);
  });
  it("matches whole folder names only", () => {
    expect(isInFolder("Templates/a/b.md", ["Templates"])).toBe(true);
    expect(isInFolder("Templates old/b.md", ["Templates"])).toBe(false);
    expect(isInFolder("Work/Templates/b.md", ["Templates"])).toBe(false);
  });
});
