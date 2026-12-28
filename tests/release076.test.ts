// 0.7.6: a repeat with a length ("every day for 2 weeks at 2-3") or an end date ("until fri").
import { describe, expect, it } from "vitest";
import { lengthEnd, repeatUntil } from "../src/nl/when";
import { suggestAt } from "../src/nl/suggest";

const T = "2026-11-06"; // a Friday

describe("repeatUntil counts lengths exactly", () => {
  it.each([
    ["for 1 day", "2026-11-06"],
    ["for 3 days", "2026-11-08"],
    ["for a week", "2026-11-12"],
    ["for 2 weeks", "2026-11-19"],
    ["for a fortnight", "2026-11-19"],
    ["for a month", "2026-12-05"],
    ["for 3 months", "2027-02-05"],
  ])("%s from Fri 6 Nov", (phrase, end) => expect(repeatUntil(T, phrase)).toBe(end));

  it("spans are unchanged: a week from Friday ends the next Friday", () => {
    expect(lengthEnd(T, "for a week")).toBe("2026-11-13");
    expect(lengthEnd(T, "for 3 days")).toBe("2026-11-08");
  });

  it("not a length", () => expect(repeatUntil(T, "for an hour")).toBeUndefined());
});

describe("the typing hint", () => {
  const accept = (line: string) => {
    const s = suggestAt(line, line.length, T)!;
    return line.slice(0, s.from) + s.insert + line.slice(s.to);
  };

  it("writes the repeat with until, in either order", () => {
    expect(accept("- [ ] Gym every day for 2 weeks at 2-3")).toBe("- [ ] Gym 2026-11-06 14:00-15:00 every day until 2026-11-19");
    expect(accept("- [ ] Gym for 2 weeks every day at 2-3")).toBe("- [ ] Gym 2026-11-06 14:00-15:00 every day until 2026-11-19");
  });

  it("says when it ends", () => {
    const line = "- [ ] Gym every day for 2 weeks at 2-3";
    expect(suggestAt(line, line.length, T)?.label).toBe("Today · 14:00–15:00 · every day until Thu 19 Nov");
  });

  it("after Tab, only confirms: the until date isn't offered as a span", () => {
    for (const typed of ["- [ ] Gym every day for 2 weeks", "- [ ] Gym every monday for a month", "- [ ] Gym every day until fri"]) {
      const line = accept(typed);
      const again = suggestAt(line, line.length, T);
      expect(again?.label.startsWith("✓"), `${line} → ${again?.label}`).toBe(true);
      expect(again?.insert).toBe(line.slice(again!.from, again!.to));
    }
  });

  it("a span still has no time, and a plain length is still a span", () => {
    expect(accept("- [ ] Trip next wed for a week")).toBe("- [ ] Trip 2026-11-11..2026-11-18");
    const line = "- [ ] Trip 2026-11-07..2026-11-09 at 2pm";
    expect(suggestAt(line, line.length, T)?.kind).toBe("notice");
  });
});
