import { addDays, weekday } from "../task/datetime";
import { DEFAULT_PROJECT_TAG } from "./projectTemplate";

/** The folder the sample pages go in. */
export const SAMPLE_FOLDER = "Praxis samples";

/**
 * Three pages for someone new to Praxis (0.9): a project, a note with tasks and a page of queries.
 * Their dates are worked out from `today`, so there's always something to see. Pure.
 */
export function samplePages(today: string, projectTag = DEFAULT_PROJECT_TAG): { path: string; text: string }[] {
  const day = (n: number) => addDays(today, n);
  // The Saturday at least two weeks off: time to get ready.
  const party = addDays(day(14), (6 - weekday(day(14)) + 7) % 7);
  const before = (n: number) => addDays(party, -n);
  const page = (name: string, lines: string[]) => ({ path: `${SAMPLE_FOLDER}/${name}.md`, text: `${lines.join("\n")}\n` });
  return [
    page("Garden party", [
      "---",
      "tags:",
      `  - ${projectTag}`,
      "title: Garden party",
      "short: Party",
      "status: In progress",
      "colour: green",
      "icon: 🎉",
      `deadline: ${party}`,
      "---",
      "",
      "# Garden party",
      "",
      `This note is a project, because it has the tag \`${projectTag}\` in its properties. Its short name is Party, so any task with \`+Party\` belongs to it, wherever you write it. Open **Praxis: Open the project list** or the timeline to see it there.`,
      "",
      "## Plan",
      "",
      "Tasks under this heading belong to the project without a `+Party`.",
      "",
      `- [x] Choose a day ✓${day(-1)}`,
      `- [ ] Send the invitations ${day(1)} {${day(3)}} p1`,
      `- [ ] Borrow chairs from next door ${before(5)}..${before(3)}`,
      `- [ ] Cook ${before(1)} {${party}}`,
      `    1. [ ] Write the shopping list ${before(4)}`,
      "    2. [ ] Do the shopping 2d after",
      "    3. [ ] Bake the cake 1d after",
      `- [ ] The party itself ${party} 15:00-19:00`,
      "- [ ] Make a playlist",
      "",
      "The numbered lines under *Cook* are steps: each one waits for the step before it. *Make a playlist* has no date, so you'll find it in the timeline's undated tray.",
    ]),
    page("Things to do", [
      "# Things to do",
      "",
      "Tasks are ordinary tick boxes. Write them in any note, and Praxis finds them.",
      "",
      `- [ ] Water the plants ${today} every 3 days`,
      `- [ ] Ring the dentist ${today} 10:00 remind 15m before p1`,
      `- [ ] Coffee with Robin ${day(1)} 11:00-12:00`,
      `- [ ] Ask the neighbours about parking +Party ${day(2)}`,
      `- [ ] Return the library books {${day(4)}} #errands`,
      `- [ ] Weekend away ${day(5)}..${day(7)}`,
      "- [ ] Fix the squeaky door #home",
      "",
      "## What the parts mean",
      "",
      "| You see | It means |",
      "| --- | --- |",
      `| \`${today}\` | the day you'll do it, with a time if you like |`,
      `| \`{${day(4)}}\` | the deadline |`,
      "| `+Party` | the project |",
      "| `every 3 days` | it repeats: tick it, and the next one appears |",
      "| `remind 15m before` | a reminder |",
      "| `p1` | the most important; p3 is the least |",
      "| `#errands` | a tag |",
      "",
      "## Try it",
      "",
      "You don't have to type dates that way. On a new line, type `- [ ] Buy milk tomorrow 5pm`. A hint shows what Praxis read; press Tab to accept it.",
    ]),
    page("Queries", [
      "# Queries",
      "",
      "A `praxis` code block lists tasks from your whole vault, and keeps itself up to date. You can tick tasks here too.",
      "",
      "## The next seven days",
      "",
      "```praxis",
      "not done",
      "happens the next 7 days",
      "sort by happens",
      "```",
      "",
      "## The garden party",
      "",
      "```praxis",
      "project is Party",
      "not done",
      "group by happens",
      "```",
      "",
      "## Important, or due soon",
      "",
      "```praxis",
      "not done",
      `(priority is high) OR (due before ${day(7)})`,
      "```",
      "",
      "To change a list, put the cursor in its block and edit the lines. Praxis suggests what can go there as you type.",
      "",
      `When you've finished with these pages, delete the folder *${SAMPLE_FOLDER}*.`,
    ]),
  ];
}
