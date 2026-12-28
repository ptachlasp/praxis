import { describe, expect, it } from "vitest";
import { insertLine } from "../src/model/insert";

describe("adding a task line to a note", () => {
  it("appends after the last content line", () => {
    expect(insertLine("# Day\n\n- [ ] a\n", "- [ ] b")).toBe("# Day\n\n- [ ] a\n- [ ] b\n");
    expect(insertLine("# Day\n\n- [ ] a\n\n\n", "- [ ] b")).toBe("# Day\n\n- [ ] a\n- [ ] b\n\n\n");
    expect(insertLine("", "- [ ] b")).toBe("- [ ] b\n");
    expect(insertLine("text", "- [ ] b")).toBe("text\n- [ ] b");
  });

  it("goes at the end of the named section", () => {
    const note = "# P\n\n## Plan\n\n- [ ] one\n- [ ] two\n\n## Notes\n\nstuff\n";
    expect(insertLine(note, "- [ ] three", "Plan")).toBe("# P\n\n## Plan\n\n- [ ] one\n- [ ] two\n- [ ] three\n\n## Notes\n\nstuff\n");
    expect(insertLine("## Plan\n\n## Notes\n", "- [ ] x", "plan")).toBe("## Plan\n- [ ] x\n\n## Notes\n");
    expect(insertLine("## Plan\n### Sub\n- [ ] a\n## Next\n", "- [ ] x", "## Plan")).toBe("## Plan\n### Sub\n- [ ] a\n- [ ] x\n## Next\n");
  });

  it("creates the section when it is missing", () => {
    expect(insertLine("# Day\n\nNotes.\n", "- [ ] x", "Tasks")).toBe("# Day\n\nNotes.\n\n## Tasks\n\n- [ ] x\n");
  });

  it("keeps Windows line endings", () => {
    expect(insertLine("a\r\nb\r\n", "- [ ] x")).toBe("a\r\nb\r\n- [ ] x\r\n");
  });
});
