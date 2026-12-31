/** The line a newcomer is shown. release094.test.ts checks that Praxis reads it as the pop-up says. */
export const SAMPLE_LINE = "- [ ] Sample task next monday 9am";

/**
 * Whether Praxis is being turned on for the first time (0.9.4): no settings saved, and no reminder
 * state on this device. The second matters because someone who never changed a setting has no saved
 * settings either, and Obsidian calls onUserEnable after an update too.
 */
export function isNewcomer(savedSettings: unknown, reminderState: unknown): boolean {
  return !savedSettings && !reminderState;
}

/** One thing a task can have, for the short syntax list (0.9.4). */
export interface SyntaxRow {
  name: string;
  /** How it's written in the note. */
  write: string;
  /** What else can be typed. Text between backticks is shown as code; release094.test.ts tries each one. */
  also: string;
}

/** The basics only. The guide has the rest. */
export const SYNTAX: SyntaxRow[] = [
  { name: "Project", write: "+Name", also: "The project's short name. Type `+` to pick from your projects." },
  { name: "Scheduled date", write: "YYYY-MM-DD", also: "Also accepts plain language dates (`3 feb`) and relative dates (`next monday`). Add a time if you like: `tomorrow 9am`, `friday 2-3pm`." },
  { name: "Deadline", write: "{YYYY-MM-DD}", also: "Also accepts `by friday`, `due 3 feb` and `{next monday}`." },
  { name: "Reminder", write: "remind 15m before", also: "Counts from the task's time. Also accepts `remind me an hour before` and `remind me tomorrow 8am`." },
  { name: "Priority", write: "p1", also: "`p1` is high, `p2` medium and `p3` low." },
  { name: "Span", write: "YYYY-MM-DD..YYYY-MM-DD", also: "Several days in a row. Also accepts `monday to friday` and `7-9 feb`." },
  { name: "Repeat", write: "every monday", also: "Also accepts `every 2 weeks from monday` and `every monday until 1 march`." },
  { name: "Note", write: "note: your text", also: "Goes last, up to the end of the line." },
];

/** How to put Quick Task in Obsidian's bottom bar on a phone (Obsidian 1.16). */
export const BAR_STEPS = "Open Settings → Interface → Navigation and add Quick Task.";
