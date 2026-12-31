# Praxis task and query guide

A Praxis task is one line in a note. You type it in plain words, and Praxis writes out the dates. A query is a few short lines in a note that list the tasks you ask for.

Written for Praxis 0.9. The examples assume today is Friday 6 November 2026, your week starts on Monday and you write the day before the month.

To try things out first, press *Add sample pages* in the Praxis settings. You get a sample project, a note with tasks and a page of queries, in a folder of their own.

## Your first task

Type this in any note:

```text
- [ ] Send the slides mon 2pm
```

![A task line reading Send the slides mon 2pm, with a grey hint after it: Mon 9 Nov, 14:00, Tab](images/typing-hint.png)

As you type, a hint shows how Praxis reads the date. Press Tab to accept it, or just move to another line. The line becomes:

```text
- [ ] Send the slides 2026-11-09 14:00
```

That line is the whole task. It now shows in the calendar, the timeline and your lists, and it stays readable without Praxis. Only the title is needed. Everything after it is optional.

- **Quick Task** takes the same words from anywhere in Obsidian: run the command *Quick Task*. A task with a project goes in that project’s note, and any other in your daily notes. Press the note’s name after *Goes into* to choose another, or change it for good in the settings.
- **To keep your words,** press Escape on the hint and Praxis leaves the line as you typed it.
- **To leave a whole note out,** tag it `no-task`. For a whole folder, use *Folders to leave out* in the settings.

## The whole task line

```text
- [ ] Send the slides +Web 2026-11-09 14:00-15:00 {2026-11-10} every week until 2026-12-14 remind 15m before p1 #admin note: ask for the photos
```

| Syntax | What it means |
| --- | --- |
| `- [ ]` | A task that’s still to do |
| `Send the slides` | The title |
| `+Web` | The project it belongs to. A project’s short name is defined in its YAML: `short: Web` |
| `2026-11-09 14:00-15:00` | When you’ll do it |
| `{2026-11-10}` | The deadline, in braces |
| `every week until 2026-12-14` | How it repeats, and when that ends |
| `remind 15m before` | A reminder |
| `p1` | High priority |
| `#admin` | A tag |
| `note: ask for the photos` | A note, up to the end of the line |

Put the title first and the note last. The parts in between can go in any order.

## Dates and times

A date is the day you plan to do something. Put it after the title.

| You type | Praxis writes |
| --- | --- |
| `today`, `tonight` | `2026-11-06` |
| `tomorrow` | `2026-11-07` |
| `mon`, `next week` | `2026-11-09` |
| `in 2 weeks` | `2026-11-20` |
| `3 dec`, `3/12`, `dec 3` | `2026-12-03` |
| `the 15th` | `2026-11-15` |
| `mon 2pm`, `mon at 2` | `2026-11-09 14:00` |
| `mon 2-3pm` | `2026-11-09 14:00-15:00` |
| `mon 9am for an hour` | `2026-11-09 09:00-10:00` |
| `tonight at 8` | `2026-11-06 20:00` |
| `mon to fri` | `2026-11-09..2026-11-13` |
| `7-9 nov` | `2026-11-07..2026-11-09` |
| `for 3 days` | `2026-11-06..2026-11-08` |
| `this weekend` | `2026-11-07..2026-11-08` |

- **Hours without am or pm:** 8 to 11 are the morning, and 12 to 7 are the afternoon and evening.
- **Several days in a row** are a span, written with two dots. Spans can’t have a time.
- **Past midnight:** `2026-11-06 22:00-01:00` ends the next morning.
- **`3/12`** is 3 December, or 12 March if your system’s language writes the month first. To choose for yourself, change *Typed dates like 11/12* in the settings.

## Deadlines

A deadline is the day something must be finished. It goes in braces, or after `by` or `due`.

| You type | Praxis writes |
| --- | --- |
| `{mon}`, `by mon`, `due mon` | `{2026-11-09}` |
| `by 15 dec 5pm` | `{2026-12-15 17:00}` |
| `today by tue` | `2026-11-06 {2026-11-10}` |

A task can have a date, a deadline or both. The last example is planned for today and must be finished by Tuesday.

## Words that stay as you typed them

`last`, `before`, `after`, `since` and `except` change what a date means, so Praxis leaves these alone:

| Stays as typed |
| --- |
| `Finish the slides before fri` |
| `Type up notes from last mon` |
| `Work mon to fri 9-5` |

If you do want the date, press Tab on the hint in a note. The last one stays because spans can’t have a time.

## Repeating tasks

A repeat starts with `every` and counts from the task’s date. Name a weekday and Praxis starts from the nearest one.

| You type | Praxis writes |
| --- | --- |
| `mon every week` | `2026-11-09 every week` |
| `every monday` | `2026-11-09 every monday` |
| `every mon and thu` | `2026-11-09 every monday every thursday` |
| `every 2 weeks from mon` | `2026-11-09 every 2 weeks` |
| `every monday at 9` | `2026-11-09 09:00 every monday` |
| `every monday until 1 march` | `2026-11-09 every monday until 2027-03-01` |
| `every day for 2 weeks` | `2026-11-06 every day until 2026-11-19` |
| `every month on the 15th` | `2026-11-15 every month` |

- **Name a day for the rest.** `every day` and `every week` on their own stay undated, so they won’t show in the calendar. With a time or an end, Praxis picks the first day for you. On a Monday, `every monday` starts today.
- **To leave days out,** add `skip` and the dates once the rest is written out: `2026-11-09 every week skip 2026-11-16, 2026-11-23`.
- **An end needs a full date.** `until 1 march` works, but `until march` doesn’t.
- **`every 3rd monday`** means every three weeks, not the third Monday of the month.

## Reminders

Type `remind`, or `remind me`, after the date. Reminders go off while Obsidian is open. On Android, the Praxis Companion app also shows them when it’s closed.

| You type | Praxis writes |
| --- | --- |
| `mon 2pm remind me 15 minutes before` | `2026-11-09 14:00 remind 15m before` |
| `mon remind me the day before at 9` | `2026-11-09 remind 1d before at 09:00` |
| `{mon} remind me 2 days before the deadline` | `{2026-11-09} remind 2d before deadline` |
| `mon remind me at 8:30` | `2026-11-09 remind at 08:30` |
| `mon 2pm remind me when it starts` | `2026-11-09 14:00 remind at start` |
| `remind me tomorrow 8am` | `remind 2026-11-07 08:00` |
| `remind me tonight` | `remind 2026-11-06 18:00` |

- **Minutes and hours** need a time on the task. On a task with only a date, use days, or a time such as `at 8:30`.
- **For more than one,** put a comma between them: `remind 1d before at 09:00, 15m before`.

## Priority, tags, status and notes

- **Priority:** `p1` is high, `p2` medium and `p3` low. Tasks without one sort between medium and low.
- **Tags:** `#admin`, as anywhere in Obsidian.
- **Notes:** write `note:` and your text at the end of the line. For a longer note, indent it under the task.

```text
- [ ] Read the quote 2026-11-10
	note: Look at the delivery costs.
	Compare it with last year's.
```

The box shows the status:

| Box | Status |
| --- | --- |
| `[ ]` | To do |
| `[/]` | In progress |
| `[?]` | Waiting |
| `[x]` | Done. Praxis adds the day, such as `✓2026-11-06` |
| `[-]` | Cancelled |

## Projects

A project is a note tagged `project`. The command *New project* makes one for you, or you can add the properties to a note yourself:

```yaml
---
tags: project
title: Website relaunch
short: Web
status: In progress
colour: blue
group: Work
deadline: 2026-12-18
---
```

Only the tag is needed (you can pick a different one with *Project tag* in the settings), but `short` gives you a name to use on tasks. Start it with a letter and leave out spaces. A task belongs to the project if:

- it has `+Web` on its line,
- it’s in the project’s own note, or
- it’s a subtask of a task that belongs to the project.

Type `+` on a task line to pick from your projects.

## Subtasks and steps in order

Indent a task under another to make it a subtask. Use bullets when the order doesn’t matter, and numbers when it does.

```text
- [ ] Publish the new price list +Web 2026-11-09 {2026-11-20}
	1. [ ] Check the document
	2. [ ] Post it online 2d after at 09:00
	3. [ ] Email the customers 1d after
	- [ ] Order the printed copies
```

- **Numbered lines are steps.** Only the first open step is live. The others wait, and stay out of Today and Overdue until their turn.
- **Gaps:** `2d after` means two days after the step before is done. You can also use `w` for weeks, `h` for hours and `m` for minutes.
- **Held up:** a step whose day has come while a step from an earlier day is still open.
- **Ticking the last step** ticks the parent too.

## Your first query

A query is a code block that starts with the word `praxis`. Put this in any note:

````text
```praxis
not done
happens this week
sort by happens
```
````

It lists every open task planned for this week or due this week, in date order. You can tick, open and postpone tasks from the list, and it updates itself.

- **One instruction per line.** A task has to pass every filter to be listed.
- **Suggestions** appear as you type, including your own projects and tags.
- **Capitals don’t matter,** apart from `AND`, `OR`, `XOR` and `NOT`.
- **Lines that start with `#`** are comments, and Praxis skips them.

## Date filters

Start with the kind of date you mean:

| Filter | What it looks at |
| --- | --- |
| `scheduled today` | The day you plan to do it |
| `due today` | The deadline, in braces |
| `happens today` | Either of them |
| `done today` | The day you ticked it |

The word after it can be `on`, `before`, `after`, `on or before` or `on or after`. Without one, Praxis reads `on`.

| Filter | What it finds |
| --- | --- |
| `overdue` | Open tasks with a date or deadline before today |
| `due before next week` | Deadlines up to this Sunday |
| `happens on or after 2026-11-09` | From 9 November on |
| `happens 2026-11-09 to 2026-11-20` | Between two dates |
| `no due date`, `has due date` | Without or with a deadline |
| `no scheduled date`, `no happens date` | Without a planned day, or with no date at all |
| `has time`, `no time` | With or without a time |
| `time before 12:00` | Starting in the morning |
| `spans multiple days` | Spans |

These all work as dates:

| Date | Means |
| --- | --- |
| `today`, `tomorrow`, `yesterday` | That day |
| `friday` | The next Friday, or today if it’s Friday |
| `this friday`, `next friday`, `last friday` | Friday of this, next or last week |
| `this week`, `next week`, `last month`, `this quarter`, `next year` | The whole of it |
| `this weekend`, `next weekend` | Saturday and Sunday |
| `the next 7 days` | Seven days, starting today |
| `3 days ago`, `day after tomorrow`, `in 2 weeks` | That one day |
| `3 nov`, `3/11`, `the 15th` | The nearest one, past or future |
| `2026-11`, `2026-W46`, `2026-Q4`, `2026` | That month, week, quarter or year |

`title date` is the date in the name of the note the query is in. In a daily note, `happens title date` lists that day’s tasks, and `title date + 7` is a week later.

## Other filters

| Filter | What it finds |
| --- | --- |
| `not done`, `done` | Open tasks, or finished and cancelled ones |
| `status is waiting` | Also `to do`, `in progress`, `done` and `cancelled` |
| `priority is high` | Also `medium`, `low` and `none` |
| `priority is above low`, `priority is not high` | Ranges, and leaving one out |
| `project is Web`, `project is not Web` | By short name or note name |
| `project includes relaunch` | Part of a project’s name |
| `project status is Waiting` | Tasks in projects with that status |
| `project group is Work` | Tasks in that group of projects |
| `has project`, `no project` | In a project or not |
| `tags include #admin`, `tags do not include #admin` | By tag. Longer tags that contain it count too |
| `has tags`, `no tags` | Tagged or not |
| `note tags include #meeting` | By the tags of the note the task is in |
| `description includes slides` | Words in the title |
| `path includes Daily`, `filename includes 2026`, `folder includes Work` | Where the task is written |
| `root includes Work` | The top folder the note is in |
| `heading includes Plan` | The heading above the task |
| `is recurring`, `is not recurring` | Repeating or not |
| `recurrence includes week` | Words in the repeat, such as `every week` |
| `has reminder`, `no reminder` | With or without a reminder |
| `is sequence`, `is not sequence` | Tasks that have steps in order, or don’t |
| `is step`, `is not step` | The steps themselves, or everything else |
| `is waiting`, `is held up` | Steps waiting their turn, and steps that should have started. Also `is not waiting` and `is not held up` |
| `exclude sub-items` | Leaves out subtasks and steps |

In the text filters you can use `does not include` instead of `includes`. For patterns, use `regex matches`, as in `description regex matches /^Draft/i`.

## Combining filters

Lines are joined by “and”. For anything else, use `AND`, `OR`, `XOR` and `NOT` in capitals. Brackets make it clear what goes together.

| Filter | What it finds |
| --- | --- |
| `(priority is high) OR (due before next week)` | Either one |
| `happens today OR tomorrow` | The short way, for the same kind of filter |
| `NOT (project is Web)` | Everything else |
| `(project is Web) AND NOT (tags include #admin)` | One without the other |
| `(has project) XOR (has tags)` | One or the other, but not both |

## Sorting, grouping and layout

| Line | What it does |
| --- | --- |
| `sort by due` | Earliest deadline first |
| `sort by priority reverse` | Lowest priority first |
| `group by project` | A heading for each project |
| `limit 10` | Shows the first 10 tasks |
| `limit groups 3` | Shows the first 3 in each group |
| `hide backlink` | Leaves out the link to the task’s note |
| `hide waiting` | Leaves out steps waiting their turn |
| `short mode` | A more compact list |
| `explain` | Shows how Praxis read each line |

With several `sort` or `group` lines, the first one counts most. Without any, open tasks come first, then the order is by date, time and priority.

- **Sort by:** `priority`, `due`, `scheduled`, `happens`, `done`, `time`, `urgency`, `description`, `status`, `project`, `project order`, `tag`, `path`, `filename`, `heading`, `recurring`.
- **Group by:** `happens`, `due`, `scheduled`, `done`, `priority`, `status`, `status.name`, `project`, `project status`, `project group`, `tags`, `folder`, `root`, `path`, `filename`, `heading`, `recurring`, `recurrence`, `backlink`.
- **Hide:** `scheduled date`, `due date`, `done date`, `time`, `priority`, `recurrence rule`, `reminder`, `tags`, `project`, `steps`, `backlink`, `task count`, `postpone button`, `copy button`.

## When a query shows nothing

- **“No tasks show until this is fixed”** means Praxis couldn’t read a filter. The line is shown with the reason. This is deliberate, so a typo never looks like a full list.
- **“Some lines of this query were ignored”** is milder. A `sort`, `group` or `hide` line couldn’t be read, and the tasks still show.
- **No message?** You may have used `due` for tasks that have a date but no deadline. Try `happens`, which covers both.
- **Still puzzled?** Add `explain`.

## Ready-made queries

**Today, with anything late**

````text
```praxis
not done
(happens today) OR (overdue)
hide waiting
sort by priority
```
````

**This week, day by day**

````text
```praxis
not done
happens this week
group by happens
```
````

**Deadlines in the next two weeks**

````text
```praxis
not done
due the next 14 days
sort by due
```
````

**One project, for its own note**

````text
```praxis
not done
project is Web
sort by happens
hide project
```
````

**Tasks with no date yet**

````text
```praxis
not done
no happens date
exclude sub-items
group by project
```
````

**What’s stuck**

````text
```praxis
not done
(status is waiting) OR (is held up)
group by project
```
````

**What I finished this week**

````text
```praxis
done this week
group by project
```
````

**For a daily note template**

````text
```praxis
not done
happens title date
sort by time
```
````

## Quick reference

| To add | Type | Praxis writes |
| --- | --- | --- |
| A date | `mon` | `2026-11-09` |
| A time | `mon 2pm` | `2026-11-09 14:00` |
| A start and end time | `mon 2-3pm` | `2026-11-09 14:00-15:00` |
| Several days | `mon to fri` | `2026-11-09..2026-11-13` |
| A deadline | `by mon` | `{2026-11-09}` |
| A repeat | `mon every week` | `2026-11-09 every week` |
| A project | `+Web` | `+Web` |
| A priority | `p1` | `p1` |
| A tag | `#admin` | `#admin` |
| A reminder | `mon 2pm remind me 15 minutes before` | `2026-11-09 14:00 remind 15m before` |
| A note | `note: ask for the photos` | `note: ask for the photos` |

## Easy to trip over

- **An unknown word stops the reading.** Praxis reads the parts from the end of the line back. In `Call Sam 2026-11-09 maybe p1`, it reads `p1`, but the date stays in the title because of `maybe`.
- **`next week` is one day on a task and seven in a query.** On a task it’s that Monday. In a query it’s the whole week.
- **`3 nov` looks ahead on a task.** Three days after 3 November, a task takes next year’s. A query takes the nearest one.
- **`is waiting` and `status is waiting` are different.** The first is a step whose turn hasn’t come. The second is a task with `[?]` in its box.
- **`done` includes cancelled tasks.** For finished ones only, use `status is done`.
- **A tag on its own line isn’t a filter.** Lines that start with `#` are comments, so write `tags include #admin`.
- **Pasted text isn’t converted.** Praxis converts what you type. If you paste a list, write the dates as `2026-11-09`.

## Coming from the Tasks plugin

The settings have *Migrate*, which converts your notes and shows you every change first. *Back to Tasks* goes the other way.

| Tasks plugin | Praxis |
| --- | --- |
| `⏳ 2026-11-09` | `2026-11-09` |
| `📅 2026-11-09` | `{2026-11-09}` |
| `🛫 2026-11-09 📅 2026-11-13` | `2026-11-09..2026-11-13 {2026-11-13}` |
| `⏳ 2026-11-09 🔁 every week` | `2026-11-09 every week` |
| `⏫`, `🔺` | `p1` |
| `🔼` | `p2` |
| `🔽`, `⏬` | `p3` |

- **Queries mostly carry over.** Change the word at the top of the block from `tasks` to `praxis`.
- **`due` still means the deadline,** and `scheduled` the day you plan to do it.
- **Left as text:** task ids, dependencies and *on completion* actions. For tasks that depend on each other, use numbered steps.
