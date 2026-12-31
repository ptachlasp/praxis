import { describe, expect, it } from "vitest";
import { CalendarFile } from "../src/calendar/ics";
import { checkCalendarUrl, FEED_COLOURS, nextFeedColour, readFeeds } from "../src/model/calendarFeed";

describe("0.9.5 calendars from elsewhere", () => {
  it("takes https and webcal addresses, and nothing on this computer or network", () => {
    expect(checkCalendarUrl(" webcal://p01-example.icloud.com/published/2/abc ")).toEqual({ url: "https://p01-example.icloud.com/published/2/abc" });
    expect(checkCalendarUrl("https://calendar.example.com/a.ics")).toEqual({ url: "https://calendar.example.com/a.ics" });
    for (const bad of ["", "hello", "http://example.com/a.ics", "file:///etc/passwd", "webcal://localhost/a.ics", "https://10.0.0.2/a.ics", "https://[::1]/a.ics", "https://a:b@example.com/a.ics"]) {
      expect(checkCalendarUrl(bad), bad).toHaveProperty("error");
    }
  });

  it("never repeats the address in what it says is wrong", () => {
    for (const bad of ["http://example.com/s3cr3t", "https://u:s3cr3t@example.com/", "s3cr3t"]) expect(JSON.stringify(checkCalendarUrl(bad))).not.toContain("s3cr3t");
  });

  it("puts saved calendars right, and gives each new one its own colour", () => {
    expect(readFeeds("no")).toEqual([]);
    const feeds = readFeeds([{ id: "a1", name: "Work", colour: "azure", hidden: true }, { id: "A 1" }, { id: "b2" }]);
    expect(feeds.map((f) => [f.id, f.name, f.hidden])).toEqual([["a1", "Work", true], ["b2", "Calendar", false]]);
    expect(nextFeedColour([feeds[0]])).toBe(FEED_COLOURS[1]);
  });

  it("gives the same repeats whether asked in one go or month by month", () => {
    const text = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART;VALUE=DATE:20270104\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,TH\r\nEXDATE;VALUE=DATE:20270201\r\nSUMMARY:Bins\r\nEND:VEVENT\r\nEND:VCALENDAR";
    const whole = new CalendarFile(text).between("f", "2027-01-01", "2027-04-30").map((e) => e.date);
    const file = new CalendarFile(text);
    const bits = [["2027-01-01", "2027-01-31"], ["2027-02-01", "2027-02-28"], ["2027-03-01", "2027-03-31"], ["2027-04-01", "2027-04-30"]].flatMap(([a, b]) => file.between("f", a, b).map((e) => e.date));
    expect(bits).toEqual(whole);
    expect(whole).not.toContain("2027-02-01");
    // Looking back afterwards still finds the early ones.
    expect(file.between("f", "2027-01-01", "2027-01-10").map((e) => e.date)).toEqual(["2027-01-04", "2027-01-07"]);
  });
});
