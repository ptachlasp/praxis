import { describe, expect, it } from "vitest";
import { NEWS } from "../src/model/news";
import { parseQuery } from "../src/query/query";

const items = [...NEWS.added, ...NEWS.fixed];

describe("the update list in the welcome window (0.9.5)", () => {
  it("has something to say in every item", () => {
    expect(NEWS.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const [lead, rest] of items) expect(lead + rest).not.toBe("");
  });

  it("offers only queries Praxis can read", () => {
    const offered = items.flatMap(([, rest]) => [...rest.matchAll(/`([^`]+)`/g)].map((m) => m[1]));
    expect(offered).toHaveLength(3);
    const value: Record<string, string> = { "priority is ...": "high" };
    for (const q of offered) {
      const line = q.replace("...", value[q] ?? "garden");
      expect(parseQuery(line, { today: "2026-12-31", weekStart: 1, projects: [] } as never).errors, line).toEqual([]);
    }
  });
});
