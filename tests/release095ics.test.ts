import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CalendarFile, looksLikeCalendar, plainNotes } from "../src/calendar/ics";

// Invented calendars, written the way Google, Apple and Outlook write theirs.
const LONDON = `BEGIN:VTIMEZONE
TZID:Europe/London
BEGIN:DAYLIGHT
TZOFFSETFROM:+0000
TZOFFSETTO:+0100
TZNAME:BST
DTSTART:19700329T010000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0100
TZOFFSETTO:+0000
TZNAME:GMT
DTSTART:19701025T020000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`;
const OUTLOOK_ZONE = `BEGIN:VTIMEZONE
TZID:Eastern Standard Time
BEGIN:STANDARD
DTSTART:16010101T020000
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE`;
let n = 0;
const ev = (...lines: string[]) => ["BEGIN:VEVENT", ...(lines.some((l) => l.startsWith("UID")) ? [] : [`UID:e${n++}@example.com`]), ...lines, "END:VEVENT"].join("\n");
const cal = (...parts: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Example//EN", ...parts, "END:VCALENDAR"].join("\n").replace(/\n/g, "\r\n");
const show = (text: string, from: string, to: string) =>
  new CalendarFile(text).between("f", from, to).map((e) => `${e.date}${e.endDate > e.date ? `..${e.endDate}` : ""} ${e.kind === "timed" ? `${e.start! / 60}-${e.end! / 60} ` : ""}${e.title}${e.continued ? " (cont)" : ""}`).sort();

const zone = process.env.TZ;
beforeEach(() => { process.env.TZ = "Europe/London"; });
afterEach(() => { process.env.TZ = zone; });

describe("0.9.5 reading calendars", () => {
  it("tells a calendar from a web page", () => {
    expect(looksLikeCalendar("\ufeffBEGIN:VCALENDAR\r\n")).toBe(true);
    expect(looksLikeCalendar("<!doctype html><html>")).toBe(false);
  });

  it("reads UTC times, all-day events and the calendar's name", () => {
    const t = cal("X-WR-CALNAME:Family", ev("DTSTART:20270701T090000Z", "DTEND:20270701T100000Z", "SUMMARY:Dentist"), ev("DTSTART;VALUE=DATE:20270702", "DTEND;VALUE=DATE:20270705", "SUMMARY:Camping"), ev("DTSTART;VALUE=DATE:20270706", "SUMMARY:One day"));
    expect(new CalendarFile(t).name).toBe("Family");
    expect(show(t, "2027-07-01", "2027-07-31")).toEqual(["2027-07-01 10-11 Dentist", "2027-07-02..2027-07-04 Camping", "2027-07-06 One day"]);
  });

  it("keeps a weekly event at the same local time when the clocks change", () => {
    const t = cal(LONDON, ev("DTSTART;TZID=Europe/London:20270317T180000", "DTEND;TZID=Europe/London:20270317T190000", "RRULE:FREQ=WEEKLY;COUNT=3", "SUMMARY:Choir"));
    expect(show(t, "2027-03-01", "2027-04-30")).toEqual(["2027-03-17 18-19 Choir", "2027-03-24 18-19 Choir", "2027-03-31 18-19 Choir"]);
  });

  it("reads Outlook's zone names, shown in the device's time", () => {
    const t = cal(OUTLOOK_ZONE, ev("DTSTART;TZID=Eastern Standard Time:20270316T090000", "DTEND;TZID=Eastern Standard Time:20270316T093000", "RRULE:FREQ=WEEKLY;COUNT=3", "SUMMARY:Call"));
    // America changes its clocks two weeks before Britain.
    expect(show(t, "2027-03-01", "2027-04-30")).toEqual(["2027-03-16 13-13.5 Call", "2027-03-23 13-13.5 Call", "2027-03-30 14-14.5 Call"]);
  });

  it("looks a zone's name up when its rules aren't in the file, and takes no zone as local", () => {
    const t = cal(ev("DTSTART;TZID=America/New_York:20270701T090000", "DURATION:PT1H", "SUMMARY:Abroad"), ev("DTSTART:20270702T090000", "DTEND:20270702T100000", "SUMMARY:Here"), ev("DTSTART;TZID=Made Up Time:20270703T090000", "DTEND;TZID=Made Up Time:20270703T100000", "SUMMARY:Odd"));
    expect(show(t, "2027-07-01", "2027-07-31")).toEqual(["2027-07-01 14-15 Abroad", "2027-07-02 9-10 Here", "2027-07-03 9-10 Odd"]);
  });

  it("follows changed, moved, skipped and called-off repeats", () => {
    const at = (d: string) => `DTSTART;TZID=Europe/London:${d}T100000`;
    const t = cal(
      LONDON,
      ev("UID:s@x", at("20270104"), "DTEND;TZID=Europe/London:20270104T110000", "RRULE:FREQ=WEEKLY;UNTIL=20270301T235959Z", "EXDATE;TZID=Europe/London:20270111T100000", "SUMMARY:Class"),
      // Moved a day later, its old time written in UTC.
      ev("UID:s@x", "RECURRENCE-ID:20270118T100000Z", "DTSTART;TZID=Europe/London:20270119T140000", "DTEND;TZID=Europe/London:20270119T150000", "SUMMARY:Class (moved)"),
      ev("UID:s@x", "RECURRENCE-ID;TZID=Europe/London:20270125T100000", at("20270125"), "STATUS:CANCELLED", "SUMMARY:Class"),
      // From long after the days asked for, into them.
      ev("UID:s@x", "RECURRENCE-ID;TZID=Europe/London:20270222T100000", "DTSTART;TZID=Europe/London:20270106T100000", "DTEND;TZID=Europe/London:20270106T110000", "SUMMARY:Class (early)"),
    );
    expect(show(t, "2027-01-01", "2027-02-02")).toEqual(["2027-01-04 10-11 Class", "2027-01-06 10-11 Class (early)", "2027-01-19 14-15 Class (moved)", "2027-02-01 10-11 Class"]);
    expect(show(t, "2027-02-20", "2027-03-31")).toEqual(["2027-03-01 10-11 Class"]);
  });

  it("repeats all-day events, birthdays included", () => {
    const t = cal(ev("UID:b@x", "DTSTART;VALUE=DATE:19900612", "DTEND;VALUE=DATE:19900613", "RRULE:FREQ=YEARLY", "EXDATE;VALUE=DATE:20280612", "SUMMARY:Birthday"), ev("UID:b@x", "RECURRENCE-ID;VALUE=DATE:20290612", "DTSTART;VALUE=DATE:20290613", "SUMMARY:Party"));
    expect(show(t, "2027-01-01", "2030-12-31")).toEqual(["2027-06-12 Birthday", "2029-06-13 Party", "2030-06-12 Birthday"]);
  });

  it("draws overnight events on both days, and long ones as bars", () => {
    const t = cal(ev("DTSTART:20270108T220000", "DTEND:20270109T013000", "SUMMARY:Night train"), ev("DTSTART:20270110T200000", "DTEND:20270111T000000", "SUMMARY:Late show"), ev("DTSTART:20270115T170000", "DTEND:20270117T150000", "SUMMARY:Weekend away"), ev("DTSTART:20270120T120000", "SUMMARY:Alarm"));
    expect(show(t, "2027-01-01", "2027-01-31")).toEqual(["2027-01-08 22-24 Night train", "2027-01-09 0-1.5 Night train (cont)", "2027-01-10 20-24 Late show", "2027-01-15..2027-01-17 Weekend away", "2027-01-20 12-12.25 Alarm"]);
    expect(show(t, "2027-01-09", "2027-01-09")).toEqual(["2027-01-09 0-1.5 Night train (cont)"]);
    expect(show(t, "2027-01-16", "2027-01-16")).toEqual(["2027-01-15..2027-01-17 Weekend away"]);
    const late = new CalendarFile(t).between("f", "2027-01-09", "2027-01-09")[0];
    expect(late.whole).toEqual({ start: "2027-01-08", end: "2027-01-09", startMinutes: 1320, endMinutes: 90 });
  });

  it("keeps the rest of a file with a broken event in it", () => {
    const t = cal(LONDON, ev("DTSTART:20270108T090000Z", "SUMMARY:Good", "DURATION:PT1H"), ev("DTSTART:rubbish", "this line is broken"), ev("SUMMARY:No date"), ev("DTSTART:20270109T090000Z", "RRULE:FREQ=SOMETIMES", "SUMMARY:Bad rule", "DURATION:PT1H"));
    expect(show(t, "2027-01-01", "2027-01-31")).toContain("2027-01-08 9-10 Good");
    expect(() => new CalendarFile("BEGIN:VCALENDAR\nnonsense")).toThrow();
  });

  it("isn't held up by endless or impossible repeats", () => {
    const t = cal(ev("DTSTART:19700101T000000Z", "RRULE:FREQ=SECONDLY", "SUMMARY:Tick"), ev("DTSTART:20270201T000000Z", "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30", "SUMMARY:Never"), ev("DTSTART:20270102T090000Z", "DURATION:PT1H", "SUMMARY:Real"));
    const began = Date.now();
    expect(show(t, "2027-01-01", "2027-01-31")).toContain("2027-01-02 9-10 Real");
    expect(Date.now() - began).toBeLessThan(2000);
  });

  it("reads folded lines, escapes, and notes with HTML", () => {
    const t = cal(ev("DTSTART:20270108T090000Z", "SUMMARY:Lunch\\, then\n  a walk", "LOCATION:Café\\; upstairs", "DESCRIPTION:<p>Bring <b>boots</b> &amp; a coat</p><a href=\"https://example.com\">Map</a>"));
    expect(new CalendarFile(t).between("f", "2027-01-08", "2027-01-08")[0]).toMatchObject({ title: "Lunch, then a walk", location: "Café; upstairs", notes: "Bring boots & a coat\nMap" });
    expect(plainNotes("a < b")).toBe("a < b");
  });
});
