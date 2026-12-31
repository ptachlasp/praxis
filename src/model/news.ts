/**
 * The welcome window's "x.y.z update" list (0.9.5). A new version here shows the window to everyone once more, so
 * leave it alone for a release with nothing to tell. Each item is [words in bold, the rest]. Text between backticks is shown as code, {name} as that icon.
 */
export const NEWS: { version: string; added: [string, string][]; fixed: [string, string][] } = {
  version: "0.9.5",
  added: [
    ["Your other calendars.", "See events from Google, Apple and others beside your tasks. Add them in Settings → Praxis → Calendar."],
    ["Queries in Calendar and Timeline.", "Click the {filter} Filter button and enter any Praxis query: `tag includes ...`, `filename includes ...`, `priority is ...`, etc."],
    ["Project tasks go in the project's note.", "Quick Task used to put them in the daily note. Change it for an individual task (“Goes into”) or for all tasks in Settings → Praxis → General."],
    ["Quick Task grows with your text.", "Long lines wrap, so you can read all of it."],
    ["Quick Task in the bottom bar on phones.", "Add it in Obsidian's Settings → Interface → Navigation."],
    ["An icon for every command.", ""],
  ],
  fixed: [
    ["", "On phones, the keyboard no longer hides Quick Task or the edit window."],
    ["", "“View on timeline” works for tasks with no project."],
    ["", "Week view no longer cuts off a task's time under a long title."],
    ["", "Timeline buttons no longer overlap in medium-width windows."],
    ["", "Quick Task no longer asks for a date when the task has one."],
  ],
};
